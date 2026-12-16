"""Generate a standalone social listening dashboard from a Glasser Reddit search."""
import argparse
import collections
import datetime
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
TOPICS = [
    ("Device sync & workout tracking", r"apple watch|strava|record the weight"),
    ("Training plans & progression", r"adaptive plan|auto-personali|adjust weights|deload|weights it recommends"),
    ("App performance", r"crashing|unusable|laggy"),
    ("Moving workout history", r"export data|import from|import data"),
    ("Progress insights", r"year in review|wrapped"),
    ("Choosing a workout app", r"alternatives|debating between|thoughts on|best workout apps|tier list|workout tracker app"),
]
NEGATIVE = r"bug after bug|unusable|laggy|crashing|sabotaging|kinda lame|can.t even record|canceling apple watch|issue with the weights"
POSITIVE = r"got me going|love this app|highly recommend"

def generate(raw, brand, captured, source, labels=None):
    posts = {}
    for item in raw["posts"]:
        title = item.get("title") or ""
        body = item.get("selftext") or ""
        content = (title + " " + body).lower()
        if labels is None and brand.lower() not in content and brand.lower() != item.get("subreddit","").lower():
            continue
        if labels is None and re.search(r"\bpatch\b|^we hear you|^what would make|^check out.*community|who went hardest|^jefit now supports", title, re.I):
            continue
        topic = next((name for name, pattern in TOPICS if re.search(pattern, content)), None)
        if labels is not None:
            topic = labels.get(item["id"], {}).get("topic")
        if not topic or not item.get("id"):
            continue
        tone = "Friction" if re.search(NEGATIVE, content) else "Praise" if re.search(POSITIVE, content) else "Discussion"
        if labels is not None:
            tone = labels[item["id"]]["tone"]
        post_id = item["id"]
        posts[post_id] = dict(id=post_id, title=title, body=body, author=item.get("author"), sub=item["subreddit"],
            platform=item.get("platform","reddit"), likes=item.get("likes"), reposts=item.get("reposts"), views=item.get("views"),
            url=item.get("url") if item.get("platform") == "x" else f"https://www.reddit.com/comments/{post_id}/", date=item["created_utc"], topic=topic,
            subtopic=labels[post_id].get("subtopic") if labels else None, tone=tone, replies=item.get("num_comments"), score=item.get("score"))
    data = dict(method="Runware" if labels is not None else "keyword rules", brand=brand, captured=captured, source=source, posts=list(posts.values()), retrieved=len(raw["posts"]),
                failed_sources=[job["platform"] for job in raw.get("jobs", []) if job["status"] == "failed"])
    payload = json.dumps(data,ensure_ascii=False).replace("<",r"\u003c")
    return (ROOT/"template.html").read_text().replace("/*DATA*/",payload)

def retrieve(brand):
    cli = os.environ.get("GLASSER_BIN") or shutil.which("glasser")
    command = [cli] if cli else ["/Applications/ChatGPT.app/Contents/Resources/cua_node/bin/node",
                                 str(Path.home()/".codex/skills/glasser/glasser.js")]
    def call(*args):
        return subprocess.check_output([*command,*args],text=True)
    use = f"Find public feedback on {brand} for a social listening dashboard"
    search = call("search","Reddit search posts by keyword","--use-case",use)
    task = re.search(r"Task:\s+(\S+)",search).group(1)
    args = ["-p","scrapecreators","-e","/v1/reddit/search","--task",task]
    print(call("inspect",*args),flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/"posts.json"
        query = dict(query=brand,filter="posts",sort="relevance",timeframe="year",trim=True)
        print(call("run",*args,"-i",json.dumps(query),"--wait","-o",str(path)),flush=True)
        return json.loads(path.read_text()), f"https://app.glasser.ai/runs/tasks/{task}"
