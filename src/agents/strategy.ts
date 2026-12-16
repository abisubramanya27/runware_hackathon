/**
 * Creative Strategy + Art Direction agents.
 *
 * generateConcepts(): given a brand profile and a brief (objective, audience), returns ranked concepts.
 *  - With ANTHROPIC_API_KEY: asks the model for concepts grounded ONLY in profile.claims / brandLines,
 *    then validates every cited claim id (unknown ids → concept rejected).
 *  - Without a key: uses the brand's playbook (data/brands/<slug>/concepts.json) and ranks it.
 */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "../lib/paths";

export type Brief = { objective: "awareness" | "consideration" | "acquisition" | "conversion" | "retention"; audience: string; notes?: string };

const brandFile = (slug: string, f: string) => path.join(DATA_DIR, "brands", slug, f);

export async function generateConcepts(slug: string, brief: Brief) {
  const profile = JSON.parse(fs.readFileSync(brandFile(slug, "profile.json"), "utf8"));
  const claimIds = new Set(profile.claims.map((c: any) => c.id));
  let concepts: any[] = [];
  let source = "playbook";

  if (process.env.ANTHROPIC_API_KEY) {
    try { concepts = await llmConcepts(profile, brief); source = "llm"; } catch (e) { console.warn("LLM concepts failed, using playbook:", e); }
  }
  if (!concepts.length && fs.existsSync(brandFile(slug, "concepts.json"))) concepts = JSON.parse(fs.readFileSync(brandFile(slug, "concepts.json"), "utf8")).concepts;

  // guardrail: drop any concept that cites a claim we cannot source
  const valid = concepts.filter((c) => (c.proof ?? []).every((id: string) => claimIds.has(id)));
  const score = (c: any) => (c.audience === brief.audience ? 2 : 0) + ((c.objective ?? []).includes(brief.objective) ? 1 : 0) + (c.spec ? 0.5 : 0);
  return { source, concepts: valid.sort((a, b) => score(b) - score(a)).map((c) => ({ ...c, fit: score(c) })) };
}

export function artDirections(slug: string) {
  const f = brandFile(slug, "concepts.json");
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).artDirections : {};
}

async function llmConcepts(profile: any, brief: Brief) {
  const prompt = `You are a senior growth marketer. Brand profile (JSON, the ONLY facts you may use):
${JSON.stringify({ claims: profile.claims, brandLines: profile.brandLines, audiences: profile.audiences, personality: profile.personality })}
Brief: ${JSON.stringify(brief)}
Write 5 ad concepts for 15–30s social video. Each starts from a specific lived moment of the audience (not a feature).
Banned: ${profile.personality.avoid.join(", ")}, generic hype. Cite proof only by claim id.
Return JSON array: [{id,name,motivation,audience,insight,hook,emotion,valueProp,proof:[claimIds],cta,storyboard:[beats],artDirection}]`;
  const r = await fetch((process.env.ANTHROPIC_BASE_URL ?? "https://api.anthropic.com") + "/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY!, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: process.env.STRATEGY_MODEL ?? "claude-sonnet-4-5", max_tokens: 4000, messages: [{ role: "user", content: prompt }] }),
  });
  const j: any = await r.json();
  const text = j.content?.[0]?.text ?? "[]";
  return JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
}
