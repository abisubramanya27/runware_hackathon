# Agent Handoff Spec: Part 1 — Social Media Topic Feed Generator

## 1. Objective & Scope

Build **Part 1** of the **Sentiment-to-Ad Agent** pipeline: an automated social media feed generator that ingests live posts from **X (Twitter), LinkedIn, and Reddit** via **Glasser AI**, clusters them into **discrete topics**, and outputs a strictly grounded feed per topic with engagement rollups, valuable-author counts, sentiment/discovery classification, and paid PR campaign detection.

The output of Part 1 feeds directly into:
- **Part 2 (Fact-Check & Angle):** Consumes each topic feed to pair misconceptions/questions with verified brand truth.
- **Part 3 (Runware Creative Studio):** Generates channel-native ad creatives targeting each topic.

> **Time-Box Constraint:** Designed to ship cleanly inside a 60-minute hackathon sprint. Keep ingestion, clustering, and deterministic math cleanly separated, and include a cached/fixture fallback mode for live-demo reliability.

---

## 2. Inputs & Customizable Configuration

Accept a single request payload (`POST /api/feeds/generate` or CLI invocation) with customizable thresholds:

```json
{
  "brand_name": "Acme Corp",
  "brand_domain": "acme.com",
  "space_keywords": ["real-time API", "enterprise SLA", "low-latency gateway"],
  "competitors": ["CompetitorA", "CompetitorB"],
  "platforms": ["x", "linkedin", "reddit"],
  "time_window_hours": 168,
  "max_posts_per_platform": 40,
  "valuable_author_config": {
    "min_followers": 10000,
    "verified_counts_as_valuable": false,
    "role_keywords": ["Founder", "CEO", "CTO", "VP", "Principal", "Partner"],
    "min_post_views": null
  },
  "engagement_weights": {
    "likes": 1.0,
    "replies": 3.0,
    "reposts": 4.0,
    "bookmarks": 2.0,
    "views": 0.01
  }
}
```

### Why `space_keywords` Is Required
Querying only `brand_name` misses **Neutral (Discovery/Awareness)** opportunities. Run **two parallel query sets** via Glasser:
1. **Brand Mentions:** `brand_name` OR `brand_domain` (captures `positive`, `negative`, and direct brand questions).
2. **Category / Space Exploration:** `space_keywords` + question/intent patterns (e.g., `"looking for"`, `"alternatives to"`, `"anyone tried"`, `"best tool for"`, `"how do you"`) excluding brand-owned handles (captures `neutral` discovery leads who do not know the brand yet).

---

## 3. Core Functional Requirements

### 3.1 Strict Grounding & Post-Level Stats
- Every topic feed **must** reference real, retrieved posts by exact `post_id` and `url`. Never fabricate posts, authors, or engagement numbers.
- Every post in a topic feed must include:
  - Raw metrics: `likes`, `replies`, `reposts`, `views`, `bookmarks` (use `null` if unavailable on a platform; treat `null` as `0` in sums).
  - Computed `post_total_engagement` (raw sum: `likes + replies + reposts + bookmarks`) and `post_weighted_engagement` (using `engagement_weights`).
  - Author metadata: `author_handle`, `author_name`, `author_bio`, `author_followers`, `author_verified`, and boolean `is_valuable_author`.

### 3.2 Topic Classification (3 Classes)
Cluster retrieved posts into discrete, mutually exclusive topics (aim for 3–8 topics per run, dropping pure spam/noise). Classify every topic into exactly one class:

| Class | Definition | Downstream Ad Goal |
| :--- | :--- | :--- |
| `positive` | Organic praise, strong endorsements, customer wins, or favorable comparisons. | Amplify social proof / testimonial ads. |
| `negative` | Complaints, product/pricing FUD, reliability doubts, or factual **misconceptions** about the brand. | Myth-busting & fact-checked counter-narrative ads. |
| `neutral` | **Discovery & awareness opportunity:** Users exploring a similar space, asking questions, comparing alternatives, or expressing a pain point without knowing the brand/product exists (or unsure what it does). | Educational awareness & category-entry ads. |

For `neutral` topics, also emit:
- `discovery_intent`: `"exploring_space" | "asking_questions" | "comparing_alternatives" | "unaware_of_brand"`
- `awareness_hook`: 1-sentence summary of what the audience is trying to figure out and how the brand enters naturally.

### 3.3 Customizable "Valuable Person" Metric
Evaluate `is_valuable_author` deterministically in code (not by the LLM) using `valuable_author_config`:
- **Default rule:** `author_followers >= valuable_author_config.min_followers` (default `10,000`).
- **Optional OR-extensions (when enabled in config):**
  - `verified_counts_as_valuable == true` AND `author_verified == true`
  - Any `role_keywords` match in `author_bio` (case-insensitive)
  - `min_post_views != null` AND `post.views >= min_post_views`
- At the topic feed level, compute:
  - `valuable_authors_count`: Number of **unique** valuable authors posting in that topic.
  - `valuable_authors`: List of `{ handle, platform, followers, role_match, post_id }` sorted by `followers` descending.

### 3.4 Paid Negative / Positive PR Campaign Detection
Each topic feed must include a `pr_campaign_assessment` object indicating whether the conversation shows signs of an **existing paid or coordinated PR campaign** (either positive promotional push or negative competitive FUD/smear).

#### Detection Criteria & Signal Rubric
Implement these **two tiers of signals** (combining deterministic heuristics + Glasser ad-intelligence + LLM verification):

| Signal Category | Specific Criteria to Check | Direction Hint | Weight |
| :--- | :--- | :--- | :--- |
| **1. Explicit Disclosure** | Post contains `#ad`, `#sponsored`, `#partner`, `#paidpartnership`, `Promoted`, `Sponsored`, or platform paid-partnership metadata. | Positive (if brand-aligned) or Negative (if competitor-funded) | High (`+0.50`) |
| **2. Active Ad Library Match (Glasser)** | Query Glasser's `ad-intelligence` endpoints (LinkedIn, Meta, Google, TikTok) for the brand and `competitors`. Active paid creatives running on the exact same topic/claim confirm an active campaign. | Positive (brand ad) or Negative (competitor attack/comparison ad) | High (`+0.50`) |
| **3. Affiliate / Tracking Footprint** | Multiple posts contain UTM parameters (`utm_campaign=`, `utm_medium=paid`, `utm_source=influencer`), promo/discount codes, or identical shortened referral links. | Positive | High (`+0.40`) |
| **4. Coordinated Burstiness** | ≥3 distinct accounts post on the same topic within a tight time window (e.g., ≤60 minutes) with unusually synchronized timing compared to baseline mention velocity. | Positive or Negative | Medium (`+0.25`) |
| **5. Copy / Talking-Point Cloning** | High semantic or lexical similarity across ≥3 posts (e.g., identical talking points, bullet structure, or >0.80 embedding cosine similarity) suggesting a shared PR brief or paid script. | Positive or Negative | Medium (`+0.30`) |
| **6. Engagement-to-Follower Anomaly** | Low-follower accounts (<1,000 followers) exhibiting extreme repost/like spikes with shallow/generic replies, OR high-follower accounts posting unusually promotional/hit-piece language off-topic from their normal niche. | Positive or Negative | Medium (`+0.20`) |
| **7. Competitor Cross-Promotion Pattern** | Accounts criticizing the target brand simultaneously name-drop or link the same competitor across the topic cluster (classic negative PR / astroturfing signal). | Negative | Medium (`+0.30`) |

#### Verdict Thresholds
- `confidence = min(1.0, sum(triggered_signal_weights))`
- **Verdict mapping:**
  - `confidence >= 0.50` → `detected: true`
  - `0.25 <= confidence < 0.50` → `detected: false`, `status: "suspected"`
  - `confidence < 0.25` → `detected: false`, `status: "organic"`
- **Polarity (`campaign_polarity`):**
  - `"paid_positive_pr"` — Paid/coordinated push promoting the brand (or praising a competitor in a category thread).
  - `"paid_negative_pr"` — Paid/coordinated FUD, astroturfing, or competitor-sponsored attack against the brand.
  - `"mixed"` — Both defensive brand PR and negative/competitor campaigns detected in the same topic.
  - `"none"` — Organic discussion (`status: "organic"`).

---

## 4. Target Output JSON Schema (Data Contract)

```json
{
  "run_id": "run_20261215_180500",
  "generated_at": "2026-12-15T18:05:00-08:00",
  "brand_name": "Acme Corp",
  "config_snapshot": {
    "valuable_author_min_followers": 10000,
    "platforms": ["x", "linkedin", "reddit"],
    "time_window_hours": 168
  },
  "summary": {
    "total_posts_ingested": 84,
    "total_topics": 4,
    "topic_counts_by_sentiment": {
      "positive": 1,
      "negative": 2,
      "neutral": 1
    }
  },
  "feeds": [
    {
      "topic_id": "topic_01",
      "topic_title": "Hidden Renewal Fees & Year-2 Pricing Jumps",
      "topic_summary": "Engineering leaders on LinkedIn and X claim Acme triples renewal pricing after year 1.",
      "sentiment": "negative",
      "discovery_intent": null,
      "awareness_hook": null,
      "metrics": {
        "post_count": 12,
        "total_engagement": 18420,
        "weighted_engagement_score": 41250.5,
        "engagement_breakdown": {
          "likes": 12100,
          "replies": 2150,
          "reposts": 3890,
          "bookmarks": 280,
          "views": 412000
        },
        "valuable_authors_count": 3,
        "valuable_authors": [
          {
            "handle": "@sarah_eng_vp",
            "platform": "linkedin",
            "followers": 24500,
            "matched_rule": "followers>=10000",
            "post_id": "li_99812"
          }
        ]
      },
      "pr_campaign_assessment": {
        "detected": true,
        "status": "detected",
        "campaign_polarity": "paid_negative_pr",
        "confidence": 0.60,
        "triggered_signals": [
          {
            "signal": "copy_cloning",
            "evidence": "4 posts repeat the exact phrase '3x hidden renewal cliff' within 45 minutes.",
            "weight": 0.30
          },
          {
            "signal": "competitor_cross_promotion",
            "evidence": "3 of the 4 negative posts link directly to CompetitorA's pricing calculator.",
            "weight": 0.30
          }
        ],
        "reasoning": "Synchronized phrasing plus coordinated links to CompetitorA indicate likely competitor-driven negative PR."
      },
      "posts": [
        {
          "post_id": "x_18829104",
          "platform": "x",
          "url": "https://x.com/tech_dan_v/status/18829104",
          "timestamp": "2026-12-15T16:42:00Z",
          "author": {
            "handle": "@tech_dan_v",
            "name": "Dan V.",
            "bio": "Staff Infra Eng",
            "followers": 14200,
            "verified": true,
            "is_valuable_author": true,
            "valuable_match_reasons": ["followers>=10000"]
          },
          "text": "Heard Acme hits teams with a 3x hidden renewal cliff in year 2. Anyone else seeing this?",
          "engagement": {
            "likes": 312,
            "replies": 64,
            "reposts": 82,
            "bookmarks": 45,
            "views": 24100,
            "post_total_engagement": 503,
            "post_weighted_engagement": 1163.0
          },
          "post_pr_flags": ["competitor_mention_in_thread"]
        }
      ]
    }
  ]
}
```

---

## 5. Recommended Pipeline Architecture

Build this as a clean **4-stage deterministic + LLM pipeline** (Python/FastAPI or Node/TypeScript):

1. **Stage 1 — Glasser Ingestion (`ingest.py` / `ingest.ts`)**
   - Connect via Glasser AI HTTP API (`Authorization: Bearer $GLASSER_API_KEY`) or Glasser MCP (`https://api.glasser.ai/mcp`).
   - Run parallel searches across X, LinkedIn, and Reddit for:
     - `brand_name` mentions
     - `space_keywords` + discovery/question queries
   - Optionally call Glasser's `ad-intelligence` endpoint for `brand_name` and `competitors` to feed Signal #2 of PR detection.
   - Deduplicate posts by canonical `(platform, post_id)` or `url`.

2. **Stage 2 — Normalization & Post-Level Scoring (`enrich.py`)**
   - Normalize platform-specific fields (e.g., Reddit `score` → `likes`, `num_comments` → `replies`; X `retweet_count` → `reposts`).
   - Compute `post_total_engagement`, `post_weighted_engagement`, and `is_valuable_author` **deterministically in code**.
   - Run fast regex/metadata checks per post for `#ad`, `#sponsored`, UTM parameters, and competitor mentions.

3. **Stage 3 — Topic Clustering & Classification (`cluster.py`)**
   - Send compact post representations (`post_id`, `platform`, `author_followers`, `post_total_engagement`, `text`, `timestamp`, `post_pr_flags`) to an LLM with **strict JSON structured output**.
   - Instruct the LLM to:
     - Group posts into discrete topics by referencing **only existing `post_id`s**.
     - Classify each topic as `positive`, `negative`, or `neutral` (explicitly tagging `neutral` discovery/awareness opportunities).
     - Identify any semantic copy-cloning or competitor-push patterns across posts in the same cluster.
   - **Validation Guardrail:** Strip any hallucinated `post_id` not present in Stage 2 output before proceeding.

4. **Stage 4 — Deterministic Rollups & PR Campaign Scoring (`aggregate.py`)**
   - Never ask the LLM to sum engagement or count valuable authors.
   - For each topic cluster, compute in code:
     - `total_engagement`, `weighted_engagement_score`, `engagement_breakdown`
     - `valuable_authors_count` (deduplicated by `(platform, handle)`)
     - Burstiness check (e.g., max posts within any sliding 60-minute window)
     - Combine deterministic PR signals + Glasser ad-library match + LLM copy-cloning/competitor signals into `pr_campaign_assessment`.
   - Sort `feeds` by priority: high-reach `negative` topics first, then high-engagement `neutral` discovery topics, then `positive` topics (or expose a `sort_by` query param).

---

## 6. Hackathon Execution Checklist (Fast-Track)

- [ ] **Scaffold Backend + Schema:** Implement the JSON contract above as Pydantic/Zod models first so frontend/Part 2 teammates can mock against it immediately.
- [ ] **Wire Glasser AI:** Start with X + Reddit + LinkedIn search endpoints; log Glasser spend/call count per run so you don't burn prepaid credits in a loop.
- [ ] **Deterministic Math:** Keep all engagement sums, valuable-author filtering (`10k+` default, configurable via request), and PR confidence scoring in pure code.
- [ ] **Cache One Live Run:** Save one real Glasser JSON response to `fixtures/sample_run.json` with a `?use_cache=true` flag so the 1-minute live demo cannot fail on venue Wi-Fi or API latency.
- [ ] **UI Hook for Column 1:** Render each topic feed as a selectable card showing: Sentiment/Discovery badge (`Negative` / `Neutral: Discovery` / `Positive`), Total Engagement, Valuable Authors (`3 authors ≥10k`), PR Campaign badge (`Paid Negative PR` / `Paid Positive PR` / `Organic`), and expandable grounded source posts with links.
