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

# Promo Studio — brand → ad video engine

Turns a company website into brand-consistent promo videos and posters. First brand: JEFIT.
Finished examples are in [`showcase/`](showcase/).

| Piece | Where |
|---|---|
| Brand discovery agent (crawl, colours, fonts, logo, assets with source URLs) | `src/agents/brandDiscovery.ts` → `data/brands/jefit/` |
| Brand profile — every claim has source URL + verbatim quote | `data/brands/jefit/profile.json` |
| Strategy + art direction (5 concepts) | `src/agents/strategy.ts`, `data/brands/jefit/concepts.json` |
| Video spec (editable scenes, timing, text, assets, motion) | `data/projects/<id>/spec.json`, `src/video/types.ts` |
| Remotion scenes (kinetic type ×6 motions, UI camera rig, charts, footage + real UI, phone demo, captions) | `src/remotion/` |
| Render pipeline — per-scene cache, so one scene re-renders alone | `src/video/pipeline.ts` |
| Runware: photos (Krea 3), footage (Veo 3.1 Lite i2v), voiceover (Inworld TTS 2) | `src/agents/footage.ts`, `src/agents/voice.ts`, `src/lib/runware.ts` |
| Original score synthesised to the edit (no licensing) | `src/audio/synth.ts` |
| Independent critic (10-point rubric, auto-fixes pacing, never approves itself) | `src/agents/critic.ts`, `src/agents/iterate.ts` |
| Learning ledger (briefs, versions, critiques, human feedback) | `data/ledger/*.jsonl`, `src/lib/ledger.ts` |

```sh
npm install
echo "RUNWARE_API_KEY=..." > .env              # only needed to generate new footage/voice
npx tsx src/cli-render.ts jefit-ugc 9:16       # render a video (formats: 16:9 1:1 9:16 4:5)
npx tsx src/cli-critic.ts jefit-reels 9:16     # render → critique → auto-fix loop
npx tsx src/cli-posters.ts                     # brand posters
npx remotion studio src/remotion/index.ts      # live preview/editing
```

Rules the engine follows: only claims verified on the brand's site; Elite-only features labelled; illustrative numbers marked DEMO DATA; JEFIT UI is cropped/retouched lightly, never redesigned; AI-generated footage, photos and voice are credited on screen.
