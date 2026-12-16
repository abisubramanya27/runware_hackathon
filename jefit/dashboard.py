"""Read Signal Desk's embedded JSON without running JavaScript."""
import hashlib
import json
import re
from datetime import datetime, timezone
from urllib.parse import urlparse


def read_snapshot(path):
    html = path.read_text(encoding="utf-8")
    match = re.search(r"\bconst\s+data\s*=\s*", html)
    if not match:
        raise ValueError("Missing Signal Desk data in HTML")
    data, _ = json.JSONDecoder().raw_decode(html, match.end())
    digest = hashlib.sha256(json.dumps(data, sort_keys=True).encode()).hexdigest()[:16]
    groups = {}
    for item in data["posts"]:
        platform = item.get("platform") or ("x" if urlparse(item["url"]).hostname == "x.com" else "reddit")
        sentiment = {"Friction": "negative", "Discussion": "neutral", "Praise": "positive"}[item["tone"]]
        title, body = item["title"].strip(), item["body"].strip()
        text = body if body.startswith(title) else (title + "\n" + body).strip()
        topic = groups.setdefault((item["topic"], sentiment), [])
        topic.append(dict(post_id=str(item["id"]).removeprefix(platform + ":"), platform=platform,
                          url=item["url"], text=text, subtopic=item.get("subtopic"),
                          timestamp=datetime.fromtimestamp(item["date"], timezone.utc).isoformat(),
                          author={"handle": item.get("author")}, dashboard_record=item,
                          engagement={"likes": item.get("score"), "replies": item.get("replies"),
                                      "views": None, "reposts": None, "bookmarks": None}))
    feeds = []
    for (name, sentiment), posts in groups.items():
        feeds.append(dict(topic_id=f"T{len(feeds)+1}", topic_title=name, sentiment=sentiment,
                          topic_summary=" | ".join(dict.fromkeys(p["subtopic"] or name for p in posts)),
                          posts=posts, metrics={"post_count": len(posts)},
                          pr_campaign_assessment={"status": "not_assessed"}))
    return dict(run_id="desk-" + digest, brand_name=data["brand"], generated_at=data.get("captured"),
                config_snapshot={k: v for k, v in data.items() if k != "posts"}, feeds=feeds,
                summary={"total_posts_ingested": len(data["posts"]), "total_topics": len(feeds)})
