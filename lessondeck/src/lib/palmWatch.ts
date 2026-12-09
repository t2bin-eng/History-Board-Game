// 손바닥 지켜보기 (v0.71.2, SPEC 6장 "손바닥 무시 — 처음 닿을 때").
// 손바닥은 처음에 손 옆이 작게 닿았다가 눌리며 커진다. 닿는 순간에는 손가락만 해서 손가락으로 보고 화면을 끌다가,
// 접촉이 커진 뒤에야 손바닥으로 판정해 화면이 한 번 움직인 채 남았다.
// 그래서 손가락 이동·확대는 닿은 뒤 잠깐 화면을 움직이지 않고 지켜본다. 그동안 손바닥이 되면 화면은 그대로,
// 손가락이면 그때까지 끈 만큼 한꺼번에 따라간다. 접촉이 손가락치고 크면 조금 더 지켜본다.
// v0.71.3: 손바닥은 아래(손목 쪽)가 먼저 닿고 눌리며 위 부분도 닿는다 — 한 덩어리로 합쳐지면 닿은 자리가 위로 튀고(넓어진 접촉의 가운데),
// 따로 잡히면 두 번째 접촉이 생긴다. 닿은 지 오래돼도 생기므로 시간으로는 못 거른다. 그래서 접촉이 커지는 동안 옮겨진 자리는
// 손가락이 움직인 것이 아니라 손이 넓어진 것으로 보고(growing) 화면을 움직이지 않으며, 그 자리에서 다시 시작한다(옮겨진 만큼 따라가지 않음).
// 커진 만큼보다 훨씬 많이 움직였으면 눌리며 납작해진 손가락으로 끄는 것이라 넓어짐으로 보지 않는다(spreading).

/** 닿은 뒤 이 시간(ms) 동안은 화면을 움직이지 않고 지켜본다 */
export const PALM_WATCH_MS = 100;
/** 접촉이 PALM_SUSPECT_CSS 넘게 크면 이 시간(ms)까지 지켜본다 (커지는 손바닥은 이 안에 손바닥 크기가 된다) */
export const PALM_WATCH_MAX_MS = 300;
/** 손가락치고 큰 접촉 (긴 쪽, CSS px, 갤럭시탭 배율 2에서 약 9mm) — 손바닥(64px)이 되어 가는 중일 수 있다 */
export const PALM_SUSPECT_CSS = 48;
/** 접촉(긴 쪽)이 지난번보다 이만큼(CSS px) 넘게 커지면 커지는 중 (재는 값의 떨림 1~2px는 넘지 않음) */
export const PALM_GROW_STEP_CSS = 4;
/** 마지막으로 커진 뒤 이 시간(ms) 동안은 커지는 중으로 본다 */
export const PALM_GROW_HOLD_MS = 120;
/** 손바닥으로 보는 접촉 (긴 쪽, CSS px — 짧은 쪽은 그 절반 넘게). inputState·frameInput이 쓴다 */
export const PALM_SIZE_CSS = 64;

/**
 * 손바닥 기준 (v0.74, 내 필기에 맞추기 — 기기 필기 프로필 `palm`): 이 사람의 손바닥·손가락 크기와 손바닥이 커지는 시간으로 맞춘 값.
 * size 손바닥 크기, young 막 닿은 손가락을 지켜보는 시간, watch 큰 접촉(size의 75%)을 지켜보는 한도
 */
export interface PalmTuning {
  size: number;
  young: number;
  watch: number;
}
export const DEFAULT_PALM: PalmTuning = { size: PALM_SIZE_CSS, young: PALM_WATCH_MS, watch: PALM_WATCH_MAX_MS };
let tuning: PalmTuning = DEFAULT_PALM;

/** 지금 손바닥 기준 (맞춘 적 없으면 0.73까지 그대로) */
export function palmTuning(): PalmTuning {
  return tuning;
}

/** 손바닥 기준 바꾸기 (필기 프로필을 읽고 저장할 때). null이면 기본 */
export function setPalmTuning(t: PalmTuning | null) {
  tuning = t ?? DEFAULT_PALM;
}

/** 손바닥일지 몰라 더 지켜보는 큰 접촉 (긴 쪽, CSS px): 손바닥 크기의 75% (기본 48) */
export function suspectSize(t: PalmTuning = tuning): number {
  return Math.round(t.size * (PALM_SUSPECT_CSS / PALM_SIZE_CSS));
}

/** 화면을 이만큼(화면 px) 넘게 옮긴 손은 손가락 — 그 뒤로는 커지는 것을 보지 않는다 (스크롤하며 눌린 손가락이 멈칫하지 않게) */
export const PALM_SCROLL_LOCK_PX = 24;

/**
 * go: 화면을 움직인다 · young: 막 닿아 지켜보는 중 · suspect: 접촉이 커서 손바닥일지 몰라 지켜보는 중 ·
 * growing: 접촉이 커지는 중 — 옮겨진 자리는 손이 넓어진 것이니 지금 자리에서 다시 시작 (v0.71.3)
 */
export type PalmWatch = "go" | "young" | "suspect" | "growing";

/** 닿은 지 ageMs, 지금까지 가장 큰 접촉 sizeCss(긴 쪽), 마지막으로 커진 뒤 sinceGrowMs인 손가락을 지금 따라가도 되는가 */
export function palmWatchOf(ageMs: number, sizeCss: number, sinceGrowMs = Infinity, t: PalmTuning = tuning): PalmWatch {
  if (sinceGrowMs < PALM_GROW_HOLD_MS) return "growing";
  if (sizeCss >= suspectSize(t) && ageMs < t.watch) return "suspect";
  if (ageMs < t.young) return "young";
  return "go";
}

const RANK: Record<PalmWatch, number> = { go: 0, young: 1, suspect: 2, growing: 3 };

/** 여러 손가락: 하나라도 지켜보는 중이면 지켜본다 (growing > suspect > young) */
export function worstWatch(watches: Iterable<PalmWatch>): PalmWatch {
  let out: PalmWatch = "go";
  for (const w of watches) if (RANK[w] > RANK[out]) out = w;
  return out;
}

/** 지켜보던 손가락을 뗐을 때 끈 만큼 따라갈지: 막 닿은 빠른 튕기기는 따라가고, 손바닥일지 모를 큰 접촉·커지던 접촉은 아니다 */
export function liftFollows(w: PalmWatch): boolean {
  return w === "go" || w === "young";
}

/** 접촉이 커졌는가: 지난번 잰 기준 base보다 PALM_GROW_STEP_CSS 넘게 */
export function grew(base: number, sizeCss: number): boolean {
  return base > 0 && sizeCss >= base + PALM_GROW_STEP_CSS;
}

/** 커진 만큼보다 이만큼(CSS px) 더 옮겨졌어도 넓어진 것으로 본다 (재는 값의 떨림) */
export const PALM_SPREAD_SLACK_CSS = 4;

/**
 * 커지면서 옮겨진 것이 손이 넓어진 것인가 (v0.71.3): 넓어지는 손바닥은 가운데가 커진 만큼(보통 그 절반) 안에서 옮겨지고,
 * 끌던 손가락은 조금 눌려 커져도 커진 것보다 훨씬 많이 움직인다. movedCss: 지난번 커졌을 때부터 옮겨진 거리, grewCss: 그동안 커진 만큼
 */
export function spreading(movedCss: number, grewCss: number): boolean {
  return movedCss <= grewCss + PALM_SPREAD_SLACK_CSS;
}
