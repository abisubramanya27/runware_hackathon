/** Layout constants shared by renderer AND critic, so the critic measures what is actually drawn. */
export const SAFE = {
  /** 9:16 bottom-anchored UI (disclosures, badges) sit at least this fraction above the bottom edge (Reels/TikTok UI ≈ bottom 20%). */
  verticalBottom: 0.22,
  /** non-vertical bottom inset in px at 1080 */
  otherBottomPx: 44,
};
/** px at 1080 short side; display type below this uses the 4.5:1 contrast rule */
export const LARGE_TEXT_PX = 48;
export const DISCLAIMER_PX = 22;
