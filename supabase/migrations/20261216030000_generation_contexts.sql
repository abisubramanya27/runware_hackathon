-- Server-to-server outbox. No browser/public access to social context packages.
create table public.generation_contexts (
  run_id text primary key,
  schema_version text not null default '2.0',
  brand_name text not null default 'JEFIT',
  synthetic boolean not null default false,
  status text not null default 'ready' check (status in ('ready', 'processing', 'completed', 'failed')),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  claimed_by text,
  lease_until timestamptz,
  attempts integer not null default 0,
  completed_at timestamptz,
  error_message text,
  constraint payload_run_matches check (payload->>'run_id' = run_id),
  constraint payload_has_posts check (payload ? 'posts' and jsonb_typeof(payload->'posts') = 'array' and not (payload ? 'action_contexts')),
  constraint payload_provenance_matches check ((payload->>'synthetic')::boolean = synthetic)
);

create index generation_contexts_pickup_idx on public.generation_contexts (status, created_at);
alter table public.generation_contexts enable row level security;
revoke all on public.generation_contexts from anon, authenticated;
grant select, insert, update on public.generation_contexts to service_role;

-- Concurrent workers atomically lease one package. Synthetic data is excluded by default.
-- Workers must be idempotent by run_id/action_id: a crashed worker can be retried.
create function public.claim_generation_context(p_worker_id text, p_include_synthetic boolean default false)
returns setof public.generation_contexts
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_worker_id is null or length(p_worker_id) < 1 or length(p_worker_id) > 200 then
    raise exception 'worker ID must be between 1 and 200 characters';
  end if;
  return query
  update public.generation_contexts as target
  set status = 'processing', claimed_by = p_worker_id,
      lease_until = now() + interval '15 minutes', attempts = target.attempts + 1
  where target.run_id = (
    select candidate.run_id from public.generation_contexts as candidate
    where (candidate.status = 'ready' or (candidate.status = 'processing' and candidate.lease_until < now()))
      and (p_include_synthetic or not candidate.synthetic)
    order by candidate.created_at
    for update skip locked
    limit 1
  )
  returning target.*;
end;
$$;
revoke all on function public.claim_generation_context(text, boolean) from public, anon, authenticated;
grant execute on function public.claim_generation_context(text, boolean) to service_role;
