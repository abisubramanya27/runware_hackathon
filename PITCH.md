# Let it grow: pitch script (about 3 minutes)

**Demo:** https://jefit-growth-agent.vercel.app (hosted snapshot). For the live run, use http://127.0.0.1:8777 (`npx tsx src/server.ts`).
**Open before you start:** the landing page (`/`). Type jefit.com, let the build run, play the ad, then click **Open dashboard** and select the catchvp post. Have the Vercel link in a second tab as a backup.

---

## 1. The problem (20 s)

> "Every day, people talk about your product on Reddit and X. They ask which app to pick, they complain about bugs, they praise features. Growth teams either miss it, or they answer with generic ads that get ignored or banned.
>
> We built an agent that **listens, decides, and creates**. It makes the right response for each conversation, whether that's a reply, a video ad or a bug ticket, and every claim it makes is checked against the brand's own docs."

## 2. Listen (25 s). *Click **Refresh feed**.*

> "This is live. Glasser pulls fresh JEFIT posts from Reddit and X right now. A Runware model sorts each one into a topic and a tone: friction, discussion or praise."

*While it runs, point at the left column:*

> "Each post shows how much attention it's getting, from comments, upvotes, likes and views. **Top** sorts by it, so the team starts with the loudest conversations. The coloured dots show what the agent decided for each one."

## 3. Decide (30 s). *Click a post with an ad and a post, like catchvp's.*

> "This is the decision agent. For every post it chooses to **act or hold**, and what to make.
>
> The **green** lines are the only facts it's allowed to say. Each one is verified on jefit.com. The **red** line is a guardrail. Here, it's no claims about price or automated coaching.
>
> It's opinionated, too. A crash report never gets an ad: it becomes a Jira ticket. Vague complaints get held, not answered."

*Optional: click sauceshopjames ("What's happened to the app?") to show **HOLD** and its reason, then go back.*

## 4. Create (60 s). The carousel.

**Media card.**

> "Here's the ad it made for this conversation."

*Click the video. It opens in the full-size player.*

> "The script came from the decision. Runware's LLM wrote it inside the guardrails. Runware's TTS gives the voice, with captions timed to the speech. The footage of the lifter is Runware video. Everything on the phone is the real JEFIT app. We never redesign the product."

*Close the player and click **↻ Regenerate**.*

> "Watch the pipeline: script, voice, scenes, critic. Unchanged scenes come from a cache, so editing one line re-renders only that scene."

*While it runs:*

> "Then an **independent critic** checks it. It checks every claim against the profile, plus contrast, reading speed and safe zones. It can block approval, and it never approves its own work."

*Swipe right (→) to **Reply**.*

> "The same decision gives a reply. It discloses that it's from the JEFIT team and only states verified facts."

*Swipe to **Ticket**.*

> "And for product problems, a Jira ticket with the evidence links, what to reproduce, and what *not* to assume."

## 5. Human in the loop (15 s). *Click **Approve & launch**.*

> "Nothing posts without a person. Every approval, edit and rejection goes into a learning ledger, so the agent learns what this brand accepts."

## 6. Close (20 s)

> "So that's listen, decide, create and approve, in one screen. We built it for JEFIT, but nothing is JEFIT-specific: point it at any brand's site and it learns the colours, fonts, real screenshots and verified claims.
>
> Glasser for listening. Runware for reasoning, voice, footage and stills. A critic and a human for trust."

---

## Numbers to mention if asked
- **Feed:** 33 posts from Glasser.
- **Decisions:** 20 (4 ads, 4 replies, 3 posts, 9 tickets), all with drafted content. 3 of the 4 ads pass the critic.
- **Spend:** about $3 of Runware so far for all footage, photos and voice. Glasser costs about $0.002 per search.
- **Time:** about 60–90 s per ad, from decision to finished video. An edited line re-renders in seconds.

## If something breaks
- **Refresh fails:** "Glasser is live; let me show the last pull." Stay on the current feed.
- **Regenerate is slow:** keep talking through the steps; they update live. Or use the Vercel tab, where Regenerate plays a replay of the same pipeline.
- **No Wi-Fi:** everything except Refresh works from the local server.
