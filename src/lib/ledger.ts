/**
 * Learning ledger — append-only, human-readable JSONL per project.
 * Captures the creative process so it can later become an eval / preference dataset.
 * Transparency rules: every event names its actor; assets are referenced by manifest id + source URL;
 * human feedback is only stored when submitted through the UI/API by the user.
 */
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./paths";

export type LedgerEvent = {
  ts: string; projectId: string;
  type: "brief" | "concepts" | "concept_selected" | "concept_rejected" | "spec_version" | "render" | "critique" | "auto_patch" | "human_feedback" | "human_edit" | "scene_regenerated" | "approved" | "rejected" | "export";
  actor: "human" | "agent:discovery" | "agent:strategy" | "agent:art-direction" | "agent:generator" | "agent:critic" | "system";
  payload: Record<string, unknown>;
};

const file = (projectId: string) => path.join(DATA_DIR, "ledger", `${projectId}.jsonl`);

export function log(projectId: string, type: LedgerEvent["type"], actor: LedgerEvent["actor"], payload: Record<string, unknown>) {
  fs.mkdirSync(path.join(DATA_DIR, "ledger"), { recursive: true });
  const e: LedgerEvent = { ts: new Date().toISOString(), projectId, type, actor, payload };
  fs.appendFileSync(file(projectId), JSON.stringify(e) + "\n");
  return e;
}
export function read(projectId: string): LedgerEvent[] {
  if (!fs.existsSync(file(projectId))) return [];
  return fs.readFileSync(file(projectId), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
/** Export bundle: brief, all spec versions (before/after), critiques, human feedback, final approved output. */
export function exportDataset(projectId: string) {
  const events = read(projectId);
  const approved = [...events].reverse().find((e) => e.type === "approved");
  return {
    schema: "promo-studio.creative-process/v1", projectId, exportedAt: new Date().toISOString(),
    consent: "Contains only brand assets referenced by source URL and feedback explicitly submitted by the user.",
    brief: events.find((e) => e.type === "brief")?.payload ?? null,
    concepts: events.filter((e) => e.type === "concepts" || e.type.startsWith("concept_")),
    specVersions: events.filter((e) => e.type === "spec_version").map((e) => e.payload),
    critiques: events.filter((e) => e.type === "critique").map((e) => e.payload),
    humanFeedback: events.filter((e) => e.type === "human_feedback" || e.type === "human_edit"),
    autoPatches: events.filter((e) => e.type === "auto_patch"),
    finalApproved: approved?.payload ?? null,
    events,
  };
}
