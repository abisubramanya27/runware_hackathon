#!/usr/bin/env python3
"""Run with python3 server.py. Uses only the Python standard library."""
import argparse
import json
import os
import re
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent


def load_env():
    path = ROOT / ".env"
    allowed = {"RUNWARE_API_KEY", "GLASSER_API_KEY", "RUNWARE_TEXT_MODEL", "GLASSER_MAX_CHARGE_USD", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "PORT", "DASHBOARD_ORIGIN"}
    if path.exists():
        for line in path.read_text().splitlines():
            key, sep, value = line.partition("=")
            if sep and key.strip() in allowed:
                os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


load_env()
from jefit.engine import execute_run
from jefit.providers import ProviderError
from jefit.storage import LocalStore, SupabaseStore

STORE = LocalStore()
JOBS = {}
LOCK = threading.Lock()


def start_job(work):
    with LOCK:
        if any(j["status"] == "running" for j in JOBS.values()):
            raise ValueError("A run is already in progress. Let it finish before starting another.")
        job_id = uuid.uuid4().hex
        JOBS[job_id] = {"id": job_id, "status": "running", "stage": "Starting", "result": None}
        while len(JOBS) > 30:
            del JOBS[next(iter(JOBS))]

    def update(stage):
        with LOCK:
            JOBS[job_id]["stage"] = stage

    def worker():
        try:
            result = work(update)
            with LOCK:
                JOBS[job_id].update(status="complete", stage="Complete", result=result)
        except (ValueError, ProviderError) as exc:
            with LOCK:
                JOBS[job_id].update(status="failed", error=str(exc))
        except Exception:
            with LOCK:
                JOBS[job_id].update(status="failed", error="The run could not be completed. No context was marked ready. Check the input and configuration.")

    threading.Thread(target=worker, daemon=True).start()
    return {"job_id": job_id}


def generate(body, update):
    run = execute_run(body, update=update)
    update("Saving post decisions")
    payload = STORE.save(run)
    result = {"run_id": run["id"]}
    if run["mode"] == "live" and SupabaseStore().configured:
        try:
            result["supabase"] = SupabaseStore().save(payload)
        except ProviderError as exc:
            result["warning"] = f"{exc} Decisions saved locally. Retry sync without rerunning inference."
    return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass  # No input, credentials or social text in access logs.

    def reply(self, status, value, content_type="application/json", filename=None):
        data = json.dumps(value, ensure_ascii=False).encode() if content_type == "application/json" else value
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        if self.headers.get("Origin") == os.getenv("DASHBOARD_ORIGIN") and os.getenv("DASHBOARD_ORIGIN"):
            self.send_header("Access-Control-Allow-Origin", os.environ["DASHBOARD_ORIGIN"])
            self.send_header("Vary", "Origin")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(data)

    def valid_host(self):
        return self.headers.get("Host") in (f"127.0.0.1:{self.server.server_port}", f"localhost:{self.server.server_port}")

    def do_GET(self):
        if not self.valid_host():
            return self.reply(403, {"error": "Local requests only."})
        path = urlparse(self.path).path
        try:
            if path == "/api/config":
                return self.reply(200, {"runware_configured": bool(os.getenv("RUNWARE_API_KEY")), "glasser_configured": bool(os.getenv("GLASSER_API_KEY")), "supabase_configured": SupabaseStore().configured, "critic_enabled": False, "model": os.getenv("RUNWARE_TEXT_MODEL", "minimax:m3@0"), "max_lookup_charge_usd": os.getenv("GLASSER_MAX_CHARGE_USD", "0.05")})
            if path == "/api/runs":
                return self.reply(200, STORE.list())
            match = re.fullmatch(r"/api/jobs/([a-f0-9]+)", path)
            if match:
                with LOCK:
                    job = dict(JOBS[match[1]]) if match[1] in JOBS else None
                return self.reply(200 if job else 404, job or {"error": "Job not found."})
            match = re.fullmatch(r"/api/runs/(run-[a-zA-Z0-9]+)(/context)?", path)
            if match:
                run = STORE.get(match[1])
                if not run:
                    return self.reply(404, {"error": "Run not found."})
                return self.reply(200, run, filename=f"{match[1]}-decisions.json" if match[2] else None)
            if path in ("/", "/api/health"):
                return self.reply(200, {"service": "JEFIT decision layer", "status": "ok", "generate": "POST /api/decisions/generate", "input_contract": "social_feed_generator_handoff.md", "generation": "external"})
            return self.reply(404, {"error": "Not found."})
        except ValueError as exc:
            return self.reply(400, {"error": str(exc)})

    def do_POST(self):
        if not self.valid_host():
            return self.reply(403, {"error": "Local requests only."})
        origin = self.headers.get("Origin")
        if origin and origin not in (f"http://127.0.0.1:{self.server.server_port}", f"http://localhost:{self.server.server_port}", os.getenv("DASHBOARD_ORIGIN")):
            return self.reply(403, {"error": "Cross-origin requests are disabled."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 2_000_000:
                return self.reply(413, {"error": "JSON payload must be between 1 byte and 2 MB."})
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError("Expected a JSON object.")
            path = urlparse(self.path).path
            if path in ("/api/decisions/generate", "/api/runs"):
                job = start_job(lambda update: generate(body, update))
                job["status_url"] = "/api/jobs/" + job["job_id"]
                return self.reply(202, job)
            match = re.fullmatch(r"/api/runs/(run-[a-zA-Z0-9]+)/sync", path)
            if match:
                run = STORE.get(match[1])
                if not run:
                    return self.reply(404, {"error": "Run not found."})

                def sync(update):
                    update("Saving to Supabase")
                    return {"run_id": run["run_id"], "supabase": SupabaseStore().save(run)}
                return self.reply(202, start_job(sync))
            return self.reply(404, {"error": "Not found."})
        except (ValueError, ProviderError) as exc:
            return self.reply(400, {"error": str(exc)})

    def do_OPTIONS(self):
        if not self.valid_host() or self.headers.get("Origin") != os.getenv("DASHBOARD_ORIGIN") or not os.getenv("DASHBOARD_ORIGIN"):
            return self.reply(403, {"error": "Configure DASHBOARD_ORIGIN for your existing dashboard."})
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", os.environ["DASHBOARD_ORIGIN"])
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Vary", "Origin")
        self.end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="JEFIT Signal Studio (local server)")
    parser.add_argument("--port", type=int, default=int(os.getenv("PORT", "8000")))
    args = parser.parse_args()
    httpd = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"JEFIT Signal Studio → http://localhost:{args.port}", flush=True)
    print("Demo mode makes no network requests. Live runs start only on explicit request.", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        httpd.server_close()
