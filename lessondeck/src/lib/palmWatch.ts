// 손바닥 지켜보기 (v0.71.2, SPEC 6장 "손바닥 무시 — 처음 닿을 때").
// 손바닥은 처음에 손 옆이 작게 닿았다가 눌리며 커진다. 닿는 순간에는 손가락만 해서 손가락으로 보고 화면을 끌다가,
// 접촉이 커진 뒤에야 손바닥으로 판정해 화면이 한 번 움직인 채 남았다.
// 그래서 손가락 이동·확대는 닿은 뒤 잠깐 화면을 움직이지 않고 지켜본다. 그동안 손바닥이 되면 화면은 그대로,
// 손가락이면 그때까지 끈 만큼 한꺼번에 따라간다. 접촉이 손가락치고 크면 조금 더 지켜본다.

/** 닿은 뒤 이 시간(ms) 동안은 화면을 움직이지 않고 지켜본다 */
export const PALM_WATCH_MS = 100;
/** 접촉이 PALM_SUSPECT_CSS 넘게 크면 이 시간(ms)까지 지켜본다 (커지는 손바닥은 이 안에 손바닥 크기가 된다) */
export const PALM_WATCH_MAX_MS = 300;
/** 손가락치고 큰 접촉 (긴 쪽, CSS px, 갤럭시탭 배율 2에서 약 9mm) — 손바닥(64px)이 되어 가는 중일 수 있다 */
export const PALM_SUSPECT_CSS = 48;

/** go: 화면을 움직인다 · young: 막 닿아 지켜보는 중 · suspect: 접촉이 커서 손바닥일지 몰라 지켜보는 중 */
export type PalmWatch = "go" | "young" | "suspect";

/** 닿은 지 ageMs, 지금까지 가장 큰 접촉 sizeCss(긴 쪽)인 손가락을 지금 따라가도 되는가 */
export function palmWatchOf(ageMs: number, sizeCss: number): PalmWatch {
  if (sizeCss >= PALM_SUSPECT_CSS && ageMs < PALM_WATCH_MAX_MS) return "suspect";
  if (ageMs < PALM_WATCH_MS) return "young";
  return "go";
}

/** 여러 손가락: 하나라도 지켜보는 중이면 지켜본다 (suspect가 young보다 먼저) */
export function worstWatch(watches: Iterable<PalmWatch>): PalmWatch {
  let out: PalmWatch = "go";
  for (const w of watches) {
    if (w === "suspect") return w;
    if (w === "young") out = w;
  }
  return out;
}
