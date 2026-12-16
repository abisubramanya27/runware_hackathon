"""Parallel Reddit and X evidence retrieval for the JEFIT room index.

expand_topics takes short topic queries ("Apple Watch", "export data", etc.).
Its posts field is directly consumable by generate/analyze. Jobs retain their
matched IDs, including overlaps, so a later analysis can inspect provenance.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
from email.utils import parsedate_to_datetime
import shutil
import subprocess
import tempfile
import uuid


def expand_topics(topics, *, workers=3, max_jobs=6, task_id=None, fetch=None, platforms=("reddit",), brand="JEFIT"):
    """Run each distinct query once, returning raw posts and per-job outcomes."""
    if not 1 <= workers <= 4 or not 1 <= max_jobs <= 12:
        raise ValueError("Use 1–4 workers and a queue limit of 1–12 topics.")
    if not platforms or any(platform not in ENDPOINTS for platform in platforms):
        raise ValueError("Select Reddit, X, or both.")
    queue = []
    seen = set()
    for topic in topics:
        topic = " ".join(topic.split())
        if topic and topic.casefold() not in seen:
            seen.add(topic.casefold())
            queue.append(topic)
        if len(queue) > max_jobs:
            raise ValueError("The distinct topic count exceeds the job limit.")
    if fetch is None and queue:
        fetch, task_id = glasser_fetcher(task_id, platforms, brand)
    queue = [(platform, topic) for platform in dict.fromkeys(platforms) for topic in queue]

    def execute(job):
        platform, topic = job
        try:
            rows, receipt = fetch(platform, topic)
            if not isinstance(rows, list) or any(not isinstance(p, dict) or not p.get("id") for p in rows):
                raise ValueError("Invalid provider post list.")
            return rows, dict(platform=platform, topic=topic, status="completed", receipt=receipt,
                              post_ids=list(dict.fromkeys(row["id"] for row in rows)))
        except Exception as exc:
            return [], dict(platform=platform, topic=topic, status="failed", error=str(exc), post_ids=[])

    posts = {}
    jobs = []
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="topic-agent") as pool:
        for rows, job in pool.map(execute, queue):
            jobs.append(job)
            for row in rows:
                posts.setdefault(row["id"], row)
    return dict(posts=list(posts.values()), jobs=jobs,
                source=f"https://app.glasser.ai/runs/tasks/{task_id}" if task_id else None)


ENDPOINTS = {
    "reddit": ("scrapecreators", "/v1/reddit/search", "4"),
    "x": ("tikhub", "/api/v1/twitter/web/fetch_search_timeline", "8"),
}


def normalize_x(payload):
    envelope = payload["data"]
    if envelope.get("status") != "ok":
        raise ValueError("X provider did not return a successful timeline.")
    posts = []
    for record in envelope["timeline"]:
        post_id = str(record.get("tweet_id", ""))
        author = record.get("screen_name") or (record.get("author") or {}).get("screen_name")
        body = record.get("text")
        if record.get("type") != "tweet" or not post_id.isdigit() or not author or not body:
            continue
        views = str(record.get("views", ""))
        posts.append(dict(id=f"x:{post_id}", platform="x", title=body.splitlines()[0][:140],
                          selftext=body, author=author, subreddit="",
                          created_utc=parsedate_to_datetime(record["created_at"]).timestamp(),
                          url=f"https://x.com/i/web/status/{post_id}", num_comments=record.get("replies"),
                          likes=record.get("favorites"), reposts=record.get("retweets"),
                          views=int(views) if views.isdigit() else None))
    return posts


def glasser_fetcher(task_id, platforms, brand):
    cli = os.environ.get("GLASSER_BIN") or shutil.which("glasser")
    command = [cli] if cli else ["/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node",
                                 str(Path.home()/".codex/skills/glasser/glasser.js")]

    def call(*args):
        result = subprocess.run([*command, *args], capture_output=True, text=True, timeout=100)
        if result.returncode:
            raise RuntimeError((result.stderr or result.stdout).strip()[-900:])
        return result.stdout

    if not task_id:
        search = call("search","-j", "Reddit and X keyword search", "--use-case",
                      f"Expand {brand} customer feedback topics with grounded social posts")
        task_id = json.loads(search)["task_id"]
    endpoints = {}
    for platform in dict.fromkeys(platforms):
        provider, endpoint, version = ENDPOINTS[platform]
        args = ["-p", provider, "-e", endpoint, "--endpoint-version", version, "--task", task_id]
        print(call("inspect", *args), flush=True)
        endpoints[platform] = args

    def fetch(platform, topic):
        query = (dict(query=f"{brand} AND ({topic})" if topic != brand else brand,
                      filter="posts", sort="relevance", timeframe="year", trim=True)
                 if platform == "reddit" else
                 dict(keyword=f"{brand} ({topic})" if topic != brand else brand, search_type="Top"))
        key = str(uuid.uuid4())
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp)/"response.json"
            try:
                receipt = call("run", *endpoints[platform], "-i", json.dumps(query), "--idempotency-key", key,
                               "--wait", "-o", str(output))
                payload = json.loads(output.read_text())
                rows = normalize_x(payload) if platform == "x" else payload["posts"]
            except Exception as exc:
                raise RuntimeError(f"Glasser job {key}: {exc}") from exc
        return rows, receipt.strip()

    return fetch, task_id


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Expand JEFIT topics with one billable search per topic and platform.")
    parser.add_argument("topics", nargs="+")
    parser.add_argument("--platforms", nargs="+", choices=ENDPOINTS, default=["reddit", "x"])
    parser.add_argument("--workers", type=int, default=3)
    parser.add_argument("--output", type=Path, required=True)
    options = parser.parse_args()
    result = expand_topics(options.topics, workers=options.workers, platforms=options.platforms)
    options.output.write_text(json.dumps(result, indent=2))
    print(f"{len(result['posts'])} unique posts saved to {options.output}")
    raise SystemExit(int(any(job["status"] == "failed" for job in result["jobs"])))
