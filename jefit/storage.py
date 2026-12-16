"""Post-by-post decision storage and optional Supabase JSONB persistence."""
import json
import os
from pathlib import Path
from urllib.parse import urlparse, quote

from .providers import request_json, ProviderError

ROOT = Path(__file__).resolve().parent.parent


def post_decisions(run):
    return {
        "schema_version": "2.0", "run_id": run["id"], "created_at": run["created_at"],
        "decision_source": run["decision_source"], "synthetic": run["mode"] == "demo",
        "source_feed_run_id": run["source_feed_run_id"], "posts": run["coverage"]["posts"],
    }


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n")
    temporary.replace(path)


class LocalStore:
    def __init__(self, root=ROOT):
        self.path = Path(root) / "handoffs/coverage.json"

    def save(self, run):
        payload = post_decisions(run)
        write_json(self.path, payload)
        return payload

    def get(self, run_id=None):
        if not self.path.exists():
            return None
        payload = json.loads(self.path.read_text())
        if run_id is None or payload["run_id"] == run_id:
            return payload

    def list(self):
        payload = self.get()
        if payload is None:
            return []
        return [{"id": payload["run_id"], "created_at": payload["created_at"],
                 "mode": "demo" if payload["synthetic"] else "live",
                 "summary": {"post_count": len(payload["posts"])}}]


class SupabaseStore:
    def __init__(self):
        self.url = os.getenv("SUPABASE_URL", "").rstrip("/")
        self.key = os.getenv("SUPABASE_SECRET_KEY", "")

    @property
    def configured(self):
        return bool(self.url and self.key)

    def save(self, payload):
        if not self.configured:
            raise ProviderError("Connect a Supabase project and set SUPABASE_URL and SUPABASE_SECRET_KEY in .env.")
        parsed = urlparse(self.url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.path not in ("", "/") or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise ProviderError("SUPABASE_URL must be your project's HTTPS origin.")
        headers = {"apikey": self.key, "Prefer": "resolution=ignore-duplicates,return=representation"}
        # New sb_secret keys are not JWTs. Legacy service_role JWTs need Bearer too.
        if self.key.startswith("sb_secret_"):
            headers["Authorization"] = ""
        record = {"run_id": payload["run_id"], "schema_version": "2.0", "brand_name": "JEFIT",
                  "synthetic": payload["synthetic"], "payload": payload}
        result = request_json(self.url + "/rest/v1/generation_contexts?on_conflict=run_id", self.key, record, headers)
        # Ignoring duplicates preserves a consumer's processing/completed state.
        if result == []:
            result = request_json(self.url + "/rest/v1/generation_contexts?run_id=eq." + quote(payload["run_id"], safe="") + "&select=run_id,status", self.key, extra_headers=headers)
        if not isinstance(result, list) or not result:
            raise ProviderError("Supabase did not confirm a stored context package.")
        return {"run_id": payload["run_id"], "table": "generation_contexts", "status": result[0].get("status", "ready")}
