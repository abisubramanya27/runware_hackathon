# JEFIT decision layer

Positive feedback and neutral questions can both inform campaigns. When a request is only partly supported, use a demand opportunity with relevant claim IDs, unresolved fit and a specific gap. Ads and educational posts can discuss the documented features only. Direct recommendations still require full fit. Concrete requests can become Jira feature briefs without claiming a capability is missing. The default budget allows 21 contexts, including up to 4 ads, 3 posts, 5 replies and 9 Jira briefs. The example below shows how to request a smaller run.

Run `python3 -m jefit --dashboard index.html` to analyze the checked-in Signal Desk snapshot with Runware. This reads the embedded JSON without running dashboard scripts or refreshing Glasser. Each topic is split by its existing tone. The source records are used in memory. Use `--sync` to also store the package in Supabase.

Each run replaces `handoffs/coverage.json`. Read `posts[]` for the author, URL, selected and deferred actions, and reasons. Shared actions have the same action ID within a run. Replay the reviewed GitHub snapshot offline with `python3 -m jefit --dashboard index.html --review fixtures/review-26dce20.json`.

Consumes the **complete JSON output** described in [social_feed_generator_handoff.md](social_feed_generator_handoff.md). Saves the decisions for each post. The existing dashboard, ingestion, creative generation and publishing are outside this service.

Python 3.11+; no dependencies to install.

```sh
cp .env.example .env  # only for a fresh checkout; keep your existing .env
python3 server.py
```

Set `RUNWARE_API_KEY` in the local, Git-ignored `.env`. Set `DASHBOARD_ORIGIN` if the dashboard runs on another origin. Restart the server after changing `.env`. This server binds to loopback for local integration.

## Dashboard integration

`POST http://localhost:8000/api/decisions/generate`:

```json
{
  "feed": {
    "run_id": "dashboard_run_id",
    "brand_name": "JEFIT",
    "config_snapshot": {},
    "summary": {},
    "feeds": []
  },
  "decision_config": {
    "max_actions": 6,
    "action_limits": {"REPLY": 3, "POST": 2, "GENERATE_AD": 2, "CREATE_JIRA": 2},
    "objectives": {"sales": 0.25, "awareness": 0.25, "trust": 0.30, "product": 0.20}
  },
  "previous_actions": []
}
```

You can also POST the raw dashboard output directly. Pass the dashboard's actual `feed` object with **all** original fields and posts. The empty feed above illustrates the envelope only. Topic IDs, discovery intent, awareness hooks, PR assessments, unknown metrics and original source records are preserved. Duplicate `(platform, post_id)` values are rejected; internal references use `platform:post_id`.

The API returns `202` with `job_id` and `status_url`. Poll that URL until `status` is `complete` or `failed`. A completed job contains `result.run_id`.

- `GET /api/runs/{run_id}` — current post decisions.
- `GET /api/runs/{run_id}/context` — downstream JSON package download.
- `POST /api/runs/{run_id}/sync` with `{}` — retry Supabase storage without repeating inference.
- `GET /api/runs` — current local run.
- `GET /api/health` — service status.

JavaScript example for the existing dashboard:

```js
const response = await fetch('http://localhost:8000/api/decisions/generate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ feed: dashboardOutput }),
});
const { status_url } = await response.json();
// Poll `http://localhost:8000${status_url}` until complete or failed.
```

Or consume a dashboard export directly:

```sh
python3 -m jefit --feed dashboard-output.json
```

## Decision pipeline

1. Validate the Part 1 contract and construct an index without ingestion or reclustering.
2. Runware intelligence/research call: cross-topic opportunities and matches to supplied official evidence.
3. Runware decision call: propose reply, post, ad, and Jira contexts.
4. Deterministic reference checks, evidence gates, duplicate suppression, utility ranking and action limits.
5. Persist only the post decisions.

Two Runware calls normally; each has one bounded retry for malformed JSON. No separate critic. Scoring is heuristic. Evidence applicability is a model judgment; source validation does not prove semantic entailment. Final generated content needs human review. This MVP uses supplied/bundled official document excerpts, with **no additional Glasser calls**: Glasser ingestion is already handled upstream. A Glasser adapter is included for future supplemental research, but is not invoked.

Both agents receive the official claim catalog from fixtures/brand.json. It covers logging, history, planning, Strava, exports, Watch limits, library filters, Elite Adaptive Plan and exercise swaps. Matched documents and limitations are used in memory. Refresh the bundled summaries from the [JEFIT FAQ](https://www.jefit.com/support/faq) when features change. Pass `brand_context.documents` to replace it with `{document_id, url, title, excerpt, retrieved_at, version}` records. Claim IDs become `CLAIM-{document_id}` and the exact excerpts become the allowed claims. An explicitly empty list stays empty and defers unsupported promotion. Supplied excerpts are labeled as not independently retrieved. Unresolved reports can support investigation or acknowledgement without diagnosing a defect. Upstream suspected/detected PR indicators block ad amplification pending review.

## Context pickup: Supabase

Apply [the migration](supabase/migrations/20261216030000_generation_contexts.sql) to the chosen Supabase project through its connected tools or your Supabase CLI:

```sh
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

Set `SUPABASE_URL` and server-only `SUPABASE_SECRET_KEY` in `.env`. A legacy service-role key is also supported. Never put the secret key in the dashboard. GitHub sign-in is only the way to access your Supabase account; the backend uses the project's API credentials.

Live API runs save automatically to `public.generation_contexts` when configured. Each row has `run_id`, `status`, `synthetic`, and a JSONB `payload`. Inserts are idempotent by run ID and never reset a consumer's state. Anonymous and browser-authenticated roles have no table access. A server-side consumer can claim a package via:

```http
POST /rest/v1/rpc/claim_generation_context
apikey: <server secret key>
Content-Type: application/json

{"p_worker_id":"generation-worker-1"}
```

Read the returned row's `payload.posts`. The worker leases a package for 15 minutes; retries must be idempotent by `run_id` + `action_id`. Finish within the lease or extend it through an authenticated server-side update. After completion, update the row's `status` to `completed` and set `completed_at`, filtering by `run_id`, `claimed_by`, and the returned `attempts` value so stale workers cannot finish a renewed lease. Synthetic demo packages are excluded by default.

Supabase project provisioning and migration application require a connected account/project and have not been performed locally. The storage code is tested with mocks. Only the most recent post decisions are retained locally. See [the JSON schema](schemas/context-package.schema.json).

## Offline checks — no credits

```sh
python3 -m unittest discover -s tests -v
python3 -m jefit --demo
```

Demo data is explicitly synthetic and makes zero network requests, even when keys are configured. Demo runs do not automatically sync to Supabase. The demo yields five ready contexts and one deferred unsupported offline recommendation.
