"""CLI for the existing dashboard's JSON output."""
import argparse
import json
from pathlib import Path

from server import load_env
from .engine import execute_run
from .dashboard import read_snapshot
from .storage import LocalStore, SupabaseStore
from .providers import ProviderError


def main():
    parser = argparse.ArgumentParser(description="JEFIT dashboard feed → decision contexts")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--demo", action="store_true", help="Bundled synthetic feed; zero API calls")
    source.add_argument("--dashboard", type=Path, help="Signal Desk HTML snapshot; invokes Runware")
    source.add_argument("--feed", type=Path, help="Complete dashboard Part 1 JSON; invokes Runware")
    parser.add_argument("--review", type=Path, help="Replay a matching reviewed snapshot without inference")
    parser.add_argument("--request", action="store_true", help="The file is an envelope containing feed, brand_context and decision_config")
    parser.add_argument("--sync", action="store_true", help="Save the resulting package to configured Supabase")
    parser.add_argument("--output-dir", type=Path, default=Path.cwd(), help="Root containing handoffs/")
    args = parser.parse_args()
    load_env()
    try:
        if args.demo:
            body = {"mode": "demo"}
        elif args.dashboard:
            body = {"feed": read_snapshot(args.dashboard)}
        else:
            body = json.loads(args.feed.read_text())
        if args.feed and not args.request:
            body = {"feed": body}
        run = execute_run(body, review=json.loads(args.review.read_text()) if args.review else None)
        store = LocalStore(args.output_dir)
        payload = store.save(run)
        if args.sync:
            run["supabase"] = SupabaseStore().save(payload)
        print(json.dumps({"run_id": run["id"], "ads": sum(a["action_type"] == "GENERATE_AD" for a in run["selected_actions"]), "selected": len(run["selected_actions"]), "deferred": len(run["deferred_actions"]), "decisions_file": str(store.path), "llm_calls": run["execution_stats"]["llm_calls"], "supabase": run.get("supabase")}, indent=2))
    except (ValueError, ProviderError, OSError) as exc:
        parser.exit(1, str(exc) + "\n")


if __name__ == "__main__":
    main()
