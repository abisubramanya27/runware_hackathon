/** Thin Runware REST client: https://api.runware.ai/v1 (array of tasks, Bearer auth, async + getResponse polling). */
import "./env";
import crypto from "node:crypto";

const API = "https://api.runware.ai/v1";
export const hasRunware = () => !!process.env.RUNWARE_API_KEY;

export async function runwareCall(tasks: Record<string, unknown>[]) {
  if (!process.env.RUNWARE_API_KEY) throw new Error("RUNWARE_API_KEY not set in .env");
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.RUNWARE_API_KEY}` }, body: JSON.stringify(tasks) });
  const j: any = await r.json().catch(() => ({}));
  if (j.errors?.length) throw new Error("Runware: " + JSON.stringify(j.errors).slice(0, 600));
  if (!r.ok) throw new Error(`Runware HTTP ${r.status}`);
  return j.data as any[];
}

export const uuid = () => crypto.randomUUID();

/** Submit an async task and poll getResponse with backoff until success/error. */
export async function runAsync(task: Record<string, unknown>, opts: { timeoutMs?: number; onPoll?: (s: string) => void } = {}) {
  const taskUUID = (task.taskUUID as string) ?? uuid();
  await runwareCall([{ ...task, taskUUID, deliveryMethod: "async" }]);
  const t0 = Date.now(); let wait = 4000;
  while (Date.now() - t0 < (opts.timeoutMs ?? 10 * 60_000)) {
    await new Promise((r) => setTimeout(r, wait)); wait = Math.min(wait * 1.4, 15000);
    const d = await runwareCall([{ taskType: "getResponse", taskUUID }]);
    const row = d.find((x) => x.taskUUID === taskUUID) ?? d[0];
    opts.onPoll?.(row?.status ?? "?");
    if (row?.status === "success" || row?.videoURL || row?.imageURL) return row;
    if (row?.status === "error") throw new Error("Runware task failed: " + JSON.stringify(row).slice(0, 400));
  }
  throw new Error(`Runware task ${taskUUID} timed out — poll it later with getResponse (do NOT resubmit; it is billed)`);
}
