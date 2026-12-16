"""Account for every source without turning abstentions into generation jobs."""
from collections import Counter


def coverage(topics, selected, deferred, reasons, posts):
    sources = {p["id"]: p for p in posts}
    rows = {}
    for topic in topics:
        for pid in topic["post_ids"]:
            post = sources[pid]
            rows[pid] = dict(post_id=pid, platform=post["platform"], author=post["author"]["handle"],
                             url=post["url"], topic_id=topic["id"], sentiment=topic["sentiment"],
                             selected=[], deferred=[])
    for status, actions in (("selected", selected), ("deferred", deferred)):
        for action in actions:
            # A reply is addressed only to its target. Other sources are background.
            ids = ([action["target"]["source_id"]] if action["action_type"] == "REPLY"
                   else action["context"]["opportunity"]["post_ids"])
            for pid in dict.fromkeys(ids):
                rows[pid][status].append(dict(action_id=action["id"], action_type=action["action_type"],
                                              reason=action["reason"]))
    counts = {tone: Counter(total=0, selected=0, deferred_only=0, no_action=0, multiple=0)
              for tone in ("positive", "neutral", "negative")}
    for pid, row in rows.items():
        outcome = "selected" if row["selected"] else "deferred_only" if row["deferred"] else "no_action"
        row["outcome"] = outcome
        if outcome == "no_action":
            reason = reasons.get(pid) if isinstance(reasons, dict) else None
            row["reason"] = reason if isinstance(reason, str) and reason.strip() else "No distinct action was proposed or retained after deduplication."
        totals = counts[row["sentiment"]]
        totals["total"] += 1
        totals[outcome] += 1
        totals["multiple"] += int(len(row["selected"]) > 1)
    return {"by_sentiment": counts, "posts": list(rows.values())}
