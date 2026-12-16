# Signal Desk

A local JEFIT social listening dashboard. Run `python3 app.py` and open http://127.0.0.1:8766 to view the checked-in snapshot. It includes Reddit and X evidence, feed filters, and local sample decision approvals.

## Refresh and expansion

Install and authenticate the Glasser CLI. Set `GLASSER_BIN` if it is outside your PATH. Set `RUNWARE_API_KEY` in your environment for classification. `RUNWARE_MODEL` can select a compatible Runware chat model and defaults to `minimax:m3@0`.

```sh
python3 expansion.py --workers 2 --output /tmp/jefit-expansion.json "Apple Watch" "export data" --platforms reddit x
```

Each platform and topic pair can incur one Glasser charge. The JSON output includes deduplicated posts, per-job results, and Glasser receipts.

```sh
curl -fsS http://127.0.0.1:8766/api/feeds/generate \
  -H 'Origin: http://127.0.0.1:8766' \
  -H 'Content-Type: application/json' \
  -d '{"company":"JEFIT"}' -o refreshed-dashboard.html
```

This endpoint runs one search per platform, then sends the combined evidence in one Runware chat request so related posts can share a feed across platforms. The response is a standalone HTML page. The checked-in snapshot and local browser approvals live separately.
