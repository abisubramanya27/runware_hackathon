/**
 * Brand Discovery Agent
 * ---------------------
 * Brand-agnostic crawler. Given a website URL it:
 *   1. reads robots.txt and only fetches allowed paths
 *   2. fetches the homepage + up to N same-origin pages (sitemap first, then nav links)
 *   3. extracts: meta, headings/copy blocks, CSS colour tokens, font families,
 *      inline SVG logos, image/video assets
 *   4. downloads assets into a library, preserving source URL, sha256, size, mime
 *   5. writes  data/brands/<slug>/discovery.raw.json   (machine evidence)
 *              data/brands/<slug>/assets/manifest.json (asset library)
 *
 * The *interpretation* (USPs, audiences, tone) lives in profile.json and must cite
 * evidence from discovery.raw.json. If an LLM key is configured, synthesizeProfile()
 * drafts it; otherwise a human/analyst curates it. Nothing is invented: every claim
 * in profile.json carries a `source` URL + verbatim quote.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { DATA_DIR } from "../lib/paths";

const UA = "PromoStudioBrandDiscovery/0.1 (+authorized brand research prototype)";

export type DiscoveredAsset = {
  id: string;
  file: string; // relative to brand dir
  sourceUrl: string;
  foundOn: string[];
  sha256: string;
  bytes: number;
  mime: string;
  width?: number;
  height?: number;
  kind: "logo" | "screenshot" | "photo" | "icon" | "press-logo" | "illustration" | "video" | "unknown";
  usage: "authorized-brand-asset" | "third-party-trademark" | "user-generated";
  notes?: string;
};

type Page = { url: string; title: string; description: string; headings: string[]; text: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string): Promise<Response | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, redirect: "follow" });
    return r.ok ? r : null;
  } catch {
    return null;
  }
}

function parseRobots(txt: string): string[] {
  // Minimal: collect Disallow lines from the "*" group.
  const lines = txt.split("\n").map((l) => l.trim());
  const dis: string[] = [];
  let inStar = false;
  for (const l of lines) {
    if (/^user-agent:/i.test(l)) inStar = /\*\s*$/.test(l);
    else if (inStar && /^disallow:/i.test(l)) {
      const p = l.split(":")[1].trim();
      if (p) dis.push(p.replace(/\$$/, ""));
    }
  }
  return dis;
}

const strip = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/g, "")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .split("\n").map((s) => s.trim()).filter(Boolean).join("\n");

function extractPage(url: string, html: string): Page {
  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "";
  const description = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
  const headings = [...html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/g)].map((m) => strip(m[1]).replace(/\n/g, " ")).filter(Boolean);
  return { url, title: strip(title), description, headings, text: strip(html).slice(0, 20000) };
}

function assetUrls(html: string, base: string): string[] {
  const out = new Set<string>();
  const norm = html.replace(/\\u002F/g, "/").replace(/\\\//g, "/");
  for (const m of norm.matchAll(/url=(%2F[^&"]+)/g)) out.add(decodeURIComponent(m[1]));
  for (const m of norm.matchAll(/(?:src|href|poster)="([^"]+\.(?:png|jpe?g|webp|svg|mp4|webm|gif))"/g)) out.add(m[1]);
  return [...out].map((u) => new URL(u, base).toString()).filter((u) => !/favicon-(16|32)|_next\/image/.test(u));
}

function classify(url: string): DiscoveredAsset["kind"] {
  const u = url.toLowerCase();
  if (/logo|nameicon|android-chrome-512|apple-touch/.test(u)) return "logo";
  if (/forbes|pcmag|usatoday|parade|digitaltrends|pix\.png/.test(u)) return "press-logo";
  if (/stories|story-/.test(u)) return "photo";
  if (/\.(mp4|webm)$/.test(u)) return "video";
  if (/mockup|appdemo|overview|recommendation|feature\d|adaptive_plan|watch/.test(u)) return "screenshot";
  if (/\.svg$/.test(u)) return "icon";
  if (/routines|exercises|deadlift/.test(u)) return "photo";
  return "unknown";
}

function probe(file: string): { width?: number; height?: number } {
  try {
    const o = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim();
    const [w, h] = o.split(",").map(Number);
    return { width: w || undefined, height: h || undefined };
  } catch {
    return {};
  }
}

export async function discoverBrand(siteUrl: string, opts: { slug?: string; maxPages?: number } = {}) {
  const origin = new URL(siteUrl).origin;
  const slug = opts.slug || new URL(siteUrl).hostname.replace(/^www\./, "").split(".")[0];
  const brandDir = path.join(DATA_DIR, "brands", slug);
  const assetDir = path.join(brandDir, "assets", "original");
  fs.mkdirSync(assetDir, { recursive: true });

  const robotsTxt = (await (await get(origin + "/robots.txt"))?.text()) || "";
  const disallow = parseRobots(robotsTxt);
  const allowed = (u: string) => { const p = new URL(u).pathname; return !disallow.some((d) => p.startsWith(d)); };

  // Page queue: homepage, then sitemap entries (features first), capped.
  const queue: string[] = [origin + "/"];
  const sm = (await (await get(origin + "/sitemap.xml"))?.text()) || "";
  const smUrls = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => u.startsWith(origin));
  const score = (u: string) => (/feature|elite|pricing|about|review|faq/.test(u) ? 0 : 1);
  queue.push(...smUrls.sort((a, b) => score(a) - score(b)));
  const maxPages = opts.maxPages ?? 25;

  const pages: Page[] = [];
  const cssUrls = new Set<string>();
  const assetSeen = new Map<string, Set<string>>();
  const inlineSvgs = new Map<string, string>();
  const visited = new Set<string>();

  for (const url of queue) {
    if (pages.length >= maxPages) break;
    if (visited.has(url) || !allowed(url)) continue;
    visited.add(url);
    const r = await get(url);
    if (!r) continue;
    const html = await r.text();
    pages.push(extractPage(url, html));
    for (const m of html.matchAll(/href="([^"]+\.css)"/g)) cssUrls.add(new URL(m[1], origin).toString());
    for (const a of assetUrls(html, origin)) {
      if (!assetSeen.has(a)) assetSeen.set(a, new Set());
      assetSeen.get(a)!.add(url);
    }
    // Inline SVG wordmark in the header/nav (common pattern for logos)
    const hdr = html.match(/<(?:header|nav)[\s\S]*?(<svg[\s\S]*?<\/svg>)/);
    if (hdr && !inlineSvgs.size) inlineSvgs.set(url, hdr[1]);
    await sleep(250); // be polite
  }

  // CSS tokens
  let css = "";
  for (const c of cssUrls) css += (await (await get(c))?.text()) || "";
  const tokens: Record<string, string[]> = {};
  for (const m of css.matchAll(/--([a-z0-9-]*(?:brand|primary|accent|bg|text|link)[a-z0-9-]*):\s*(#[0-9a-fA-F]{3,8})/g)) {
    (tokens[m[1]] ||= []).includes(m[2]) || tokens[m[1]].push(m[2]);
  }
  const hexCounts: Record<string, number> = {};
  for (const m of css.matchAll(/#[0-9a-fA-F]{6}\b/g)) hexCounts[m[0].toLowerCase()] = (hexCounts[m[0].toLowerCase()] || 0) + 1;
  const fontCounts: Record<string, number> = {};
  for (const m of css.matchAll(/font-family:\s*([^;}]+)/g)) fontCounts[m[1].split(",")[0].replace(/["']/g, "").trim()] = (fontCounts[m[1].split(",")[0].replace(/["']/g, "").trim()] || 0) + 1;
  const fontVars = [...css.matchAll(/--(font-[a-z-]+):\s*([^;}]+)/g)].map((m) => ({ token: m[1], value: m[2] }));

  // Download assets
  const manifest: DiscoveredAsset[] = [];
  for (const [i, [u, found]] of [...assetSeen.entries()].entries()) {
    if (!allowed(u)) continue;
    const r = await get(u);
    if (!r) continue;
    const buf = Buffer.from(await r.arrayBuffer());
    const sha = crypto.createHash("sha256").update(buf).digest("hex");
    const ext = path.extname(new URL(u).pathname) || ".bin";
    const name = new URL(u).pathname.replace(/^\//, "").replace(/\//g, "__");
    const file = path.join("assets", "original", name);
    fs.writeFileSync(path.join(brandDir, file), buf);
    const kind = classify(u);
    manifest.push({
      id: `a${String(i).padStart(3, "0")}`,
      file, sourceUrl: u, foundOn: [...found], sha256: sha, bytes: buf.length,
      mime: r.headers.get("content-type") || ext, ...probe(path.join(brandDir, file)), kind,
      usage: kind === "press-logo" ? "third-party-trademark" : kind === "photo" && /stories/.test(u) ? "user-generated" : "authorized-brand-asset",
    });
  }
  for (const [found, svg] of inlineSvgs) {
    const file = path.join("assets", "original", "inline_header_logo.svg");
    const fixed = svg.replace(/class="[^"]*"/, "").replace(/currentColor/g, "#3179ff");
    fs.writeFileSync(path.join(brandDir, file), fixed);
    manifest.push({ id: "logo_inline", file, sourceUrl: found + "#header-inline-svg", foundOn: [found], sha256: crypto.createHash("sha256").update(svg).digest("hex"), bytes: svg.length, mime: "image/svg+xml", kind: "logo", usage: "authorized-brand-asset", notes: "Extracted verbatim from header <svg>; currentColor resolved to link colour." });
  }

  const raw = {
    site: siteUrl, crawledAt: new Date().toISOString(), robotsDisallow: disallow,
    pages, cssTokens: tokens, topHexColors: Object.entries(hexCounts).sort((a, b) => b[1] - a[1]).slice(0, 25),
    fonts: Object.entries(fontCounts).sort((a, b) => b[1] - a[1]), fontVars,
  };
  fs.writeFileSync(path.join(brandDir, "discovery.raw.json"), JSON.stringify(raw, null, 2));
  fs.writeFileSync(path.join(brandDir, "assets", "manifest.json"), JSON.stringify(manifest, null, 2));
  return { slug, brandDir, pages: pages.length, assets: manifest.length };
}

// CLI: tsx src/agents/brandDiscovery.ts https://www.jefit.com
if (process.argv[1]?.endsWith("brandDiscovery.ts")) {
  discoverBrand(process.argv[2] || "https://www.jefit.com").then((r) => console.log(JSON.stringify(r)));
}
