import type { FnKind, Page, Sticker, StickerFn } from "./types";
import { strokesBounds } from "../ink/selection";
import type { Stroke } from "../ink/types";

// 기능 스티커 (v1.4, SPEC 5장 stickers "기능 스티커"·6장 "기능 스티커"·"모아 보기"): 화면·저장소와 무관한 순수 계산만.

export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FnMeta {
  kind: FnKind;
  name: string;
  /** 무엇을 하는지 한 줄 */
  about: string;
  color: string;
  /** 모을 자리를 감싸는 기능 */
  area?: true;
  /** done을 켜고 끄는 말 */
  doneLabel?: string;
  /** 24×24 선 그림 (lucide, ISC) */
  glyph: string;
}

export const FN_KINDS: FnMeta[] = [
  { kind: "star", name: "중요", about: "중요한 내용만 모아 보기에", color: "#f2a900", area: true, glyph: '<path fill="#fff" d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>' },
  { kind: "question", name: "질문", about: "아직 풀지 못한 질문 목록에", color: "#2f7de1", area: true, doneLabel: "해결함", glyph: '<path d="M7.6 8.2a4.6 4.6 0 0 1 8.9 1.5c0 3-4.5 4.2-4.5 4.2v1.6"/><path d="M12 20h.01"/>' },
  { kind: "exam", name: "시험", about: "시험 직전에 볼 것에", color: "#e8590c", area: true, doneLabel: "다 봤음", glyph: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>' },
  { kind: "wrong", name: "오답", about: "감싼 문제를 오답노트에", color: "#d6336c", area: true, doneLabel: "다시 맞힘", glyph: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>' },
  { kind: "review", name: "복습", about: "1·3·7·14일 뒤에 다시 보기", color: "#0ca678", area: true, glyph: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>' },
  { kind: "idea", name: "아이디어", about: "떠오른 생각을 보관함에", color: "#ae3ec9", area: true, glyph: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>' },
  { kind: "done", name: "완료", about: "이 쪽을 마침, 진도율에", color: "#2b8a3e", glyph: '<path d="M20 6 9 17l-5-5"/>' },
  { kind: "clock", name: "알림", about: "정한 시각에 이 쪽을 알림", color: "#c2410c", glyph: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/><path d="M6.38 18.7 4 21"/><path d="M17.64 18.67 20 21"/>' },
  { kind: "link", name: "연결", about: "다른 쪽의 필기로 이동", color: "#1971c2", glyph: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>' },
  { kind: "voice", name: "음성 메모", about: "눌러서 녹음하고 듣기", color: "#c92a2a", glyph: '<path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/>' },
  { kind: "hide", name: "가리기", about: "감싼 곳을 외우기 문제로", color: "#495057", area: true, glyph: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>' },
  { kind: "pin", name: "압정", about: "감싼 곳을 화면에 붙여 두기", color: "#5f3dc4", area: true, glyph: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>' },
];

const META = new Map(FN_KINDS.map((m) => [m.kind, m]));
export const fnMeta = (kind: FnKind): FnMeta => META.get(kind)!;

/** 앱에 든 기능 스티커 그림의 도안 이름 */
export const fnPackId = (kind: FnKind) => `fn/${kind}`;

/** 기능 스티커 그림: 흰 테두리 동그라미 */
export function fnSvg(kind: FnKind): string {
  const m = fnMeta(kind);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96"><circle cx="48" cy="48" r="46" fill="#fff"/><circle cx="48" cy="48" r="45.5" fill="none" stroke="#000" stroke-opacity=".14"/><circle cx="48" cy="48" r="39" fill="${m.color}"/><g transform="translate(22.8 22.8) scale(2.1)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${m.glyph}</g></svg>`;
}

/** 스티커의 기능. 모르는 종류(더 새 앱에서 만든 것)·망가진 값이면 null */
export function fnOf(s: Sticker | undefined | null): StickerFn | null {
  return s?.fn && META.has(s.fn.kind) ? s.fn : null;
}

/** 앱이 그린 기능 스티커인지 (보통 스티커에 기능만 붙인 것이 아니라) */
export const isFnArt = (s: Sticker) => !s.popup && !!s.pack?.id.startsWith("fn/");

/** 모은 조각에는 내용만 보이게: 앱이 그린 기능 스티커를 뺀 페이지 */
export function withoutFnArt(page: Page): Page {
  return page.stickers?.some(isFnArt) ? { ...page, stickers: page.stickers.filter((s) => !isFnArt(s)) } : page;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** 페이지 안으로 (밖으로 다 나갔으면 null) */
export function areaInPage(a: Area | undefined): Area | null {
  if (!a) return null;
  const x = clamp(a.x, 0, 1);
  const y = clamp(a.y, 0, 1);
  const w = clamp(a.x + a.w, 0, 1) - x;
  const h = clamp(a.y + a.h, 0, 1) - y;
  return w > 0.004 && h > 0.004 ? { x: round5(x), y: round5(y), w: round5(w), h: round5(h) } : null;
}

export const WHOLE: Area = { x: 0, y: 0, w: 1, h: 1 };

/** 기능 스티커 크기 (페이지 가로 대비). 가로로 긴 쪽에서는 조금 작게 */
export const fnWidth = (aspect: number) => (aspect > 1 ? 0.045 : 0.062);

/** 모을 자리의 왼쪽 위 귀퉁이에 걸치게. 거기에 이미 스티커가 있으면 위 테두리를 따라 옆으로 비킨다 */
export function fnSpot(area: Area, aspect: number, others: readonly Pick<Sticker, "x" | "y" | "w">[] = []): { x: number; y: number; w: number } {
  const w = fnWidth(aspect);
  const h = w * aspect;
  const y = round5(clamp(area.y - h * 0.62, 0, 1 - h));
  const x0 = round5(clamp(area.x - w * 0.62, 0, 1 - w));
  const free = (x: number) => others.every((o) => Math.abs(o.x + o.w / 2 - x - w / 2) > w * 0.8 || Math.abs(o.y + (o.w * aspect) / 2 - y - h / 2) > h * 0.8);
  for (let x = x0; x <= 1 - w; x += w * 0.2) if (free(x)) return { x: round5(x), y, w };
  return { x: x0, y, w };
}

/** 획들을 가까운 것끼리 이어 (gap: 페이지 가로 대비) 점 p에 가장 가까운 무리의 자리. 없으면 그 줄 (페이지 폭의 띠) */
export function areaAround(p: { x: number; y: number }, strokes: Stroke[], aspect: number, gap = 0.035): Area {
  const size = { width: 1, height: 1 / aspect };
  const band = (): Area => {
    const h = 0.16 * aspect;
    return areaInPage({ x: 0.04, y: clamp(p.y - h / 2, 0, 1 - h), w: 0.92, h })!;
  };
  const boxes = strokes.map((s) => strokesBounds([s], size, 0)).filter((b) => !!b);
  const py = p.y / aspect;
  const far = (b: { x0: number; y0: number; x1: number; y1: number }) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - py, 0, py - b.y1));
  let near = -1;
  boxes.forEach((b, i) => {
    if (far(b) < 0.09 && (near < 0 || far(b) < far(boxes[near]))) near = i;
  });
  if (near < 0) return band();
  const box = { ...boxes[near] };
  const rest = new Set(boxes.keys());
  rest.delete(near);
  for (let grown = true; grown; ) {
    grown = false;
    for (const i of rest) {
      const b = boxes[i];
      if (b.x0 > box.x1 + gap || b.x1 < box.x0 - gap || b.y0 > box.y1 + gap || b.y1 < box.y0 - gap) continue;
      rest.delete(i);
      box.x0 = Math.min(box.x0, b.x0);
      box.y0 = Math.min(box.y0, b.y0);
      box.x1 = Math.max(box.x1, b.x1);
      box.y1 = Math.max(box.y1, b.y1);
      grown = true;
    }
  }
  return padArea({ x: box.x0, y: box.y0 * aspect, w: box.x1 - box.x0, h: (box.y1 - box.y0) * aspect }, aspect) ?? band();
}

/** 글씨가 테두리에 붙지 않게 조금 넉넉히 */
export function padArea(a: Area, aspect: number, pad = 0.012): Area | null {
  return areaInPage({ x: a.x - pad, y: a.y - pad * aspect, w: a.w + 2 * pad, h: a.h + 2 * pad * aspect });
}

// ── 복습 (1·3·7·14일) ──

export const REVIEW_DAYS = [1, 3, 7, 14];

export function dayStart(t: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** 날짜로 더하기 (서머타임이 있는 곳에서도 그날 0시) */
export function addDays(t: number, n: number): number {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
}

/** 다음 복습할 날 (0시). 네 번 다 했으면 null */
export function nextReview(fn: StickerFn): number | null {
  const r = fn.review ?? { start: fn.at, n: 0 };
  if (fn.kind !== "review" || r.n >= REVIEW_DAYS.length) return null;
  const due = addDays(r.start, REVIEW_DAYS[r.n]);
  return r.last ? Math.max(due, addDays(r.last, 1)) : due;
}

export const reviewDue = (fn: StickerFn, now = Date.now()) => {
  const t = nextReview(fn);
  return t !== null && t <= now;
};

export function reviewed(fn: StickerFn, now = Date.now()): StickerFn {
  const r = fn.review ?? { start: fn.at, n: 0 };
  return { ...fn, review: { ...r, n: Math.min(REVIEW_DAYS.length, r.n + 1), last: now } };
}

/** "오늘" · "내일" · "3일 뒤" · "1월 7일" */
export function dayLabel(t: number, now = Date.now()): string {
  const n = Math.round((dayStart(t) - dayStart(now)) / 86_400_000);
  if (n === 0) return "오늘";
  if (n === 1) return "내일";
  if (n === -1) return "어제";
  if (n > 1 && n < 8) return `${n}일 뒤`;
  const d = new Date(t);
  return `${d.getFullYear() === new Date(now).getFullYear() || n > 0 ? "" : `${d.getFullYear()}년 `}${d.getMonth() + 1}월 ${d.getDate()}일`;
}

/** "오늘 오후 3:05" */
export function timeLabel(t: number, now = Date.now()): string {
  const d = new Date(t);
  return `${dayLabel(t, now)} ${d.getHours() < 12 ? "오전" : "오후"} ${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// ── 모아 보기 ──

export interface FnSource {
  id: string;
  title: string;
  pages: Page[];
  hidden?: string[];
}

export interface FnItem {
  docId: string;
  title: string;
  page: Page;
  /** 보이는 쪽 번호 (숨긴 쪽이면 null) */
  pageNo: number | null;
  sticker: Sticker;
  fn: StickerFn;
  area: Area;
}

/** 문서들의 기능 스티커 (문서 순서 → 쪽 순서 → 위에서 아래로). 같은 스티커(문서 복제)는 앞 문서의 것만 */
export function collectFns(sources: FnSource[]): FnItem[] {
  const seen = new Set<string>();
  const out: FnItem[] = [];
  for (const src of sources) {
    const hidden = new Set(src.hidden);
    let no = 0;
    for (const page of src.pages) {
      const pageNo = hidden.has(page.id) ? null : ++no;
      const here: FnItem[] = [];
      for (const sticker of page.stickers ?? []) {
        const fn = fnOf(sticker);
        if (!fn || seen.has(sticker.id)) continue;
        seen.add(sticker.id);
        here.push({ docId: src.id, title: src.title, page, pageNo, sticker, fn, area: areaInPage(fn.area) ?? WHOLE });
      }
      out.push(...here.sort((a, b) => a.sticker.y - b.sticker.y || a.sticker.x - b.sticker.x));
    }
  }
  return out;
}

/** 학습 진도: 완료 스티커가 있는 쪽 ÷ 보이는 쪽. 완료 스티커가 하나도 없으면 null */
export function progressOf(src: Pick<FnSource, "pages" | "hidden">): { done: number; total: number; left: number[] } | null {
  const hidden = new Set(src.hidden);
  const shown = src.pages.filter((p) => !hidden.has(p.id));
  const isDone = (p: Page) => !!p.stickers?.some((s) => fnOf(s)?.kind === "done");
  const left = shown.flatMap((p, i) => (isDone(p) ? [] : [i + 1]));
  const done = shown.length - left.length;
  return done ? { done, total: shown.length, left } : null;
}

/** [3, 5, 6, 7, 9] → "3, 5–7, 9" */
export function pageRanges(list: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (list[j + 1] === list[j] + 1) j++;
    out.push(j - i >= 2 ? `${list[i]}–${list[j]}` : list.slice(i, j + 1).join(", "));
    i = j + 1;
  }
  return out.join(", ");
}

// ── 알림 ──

export interface AlarmPlan {
  /** 기기 알림 번호 (같은 스티커는 늘 같게) */
  id: number;
  at: number;
  title: string;
  body: string;
  docId?: string;
  pageId?: string;
}

/** 글자 → 31비트 양수 */
export function hash31(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 1) | 1;
}

/** 앞으로 울릴 알림: 시각을 정한 알림 스티커와, 복습할 것이 있는 날 아침에 한 번 */
export function planAlarms(items: FnItem[], now = Date.now(), hour = 8, days = 15): AlarmPlan[] {
  const out: AlarmPlan[] = [];
  const due = new Map<number, number>();
  const today = dayStart(now);
  for (const it of items) {
    const { fn } = it;
    if (fn.kind === "clock" && fn.alarm && fn.alarm > now)
      out.push({ id: hash31(it.sticker.id), at: fn.alarm, title: fn.note || "알림 스티커", body: `${it.title}${it.pageNo ? ` · ${it.pageNo}쪽` : ""}`, docId: it.docId, pageId: it.page.id });
    const next = nextReview(fn);
    if (next === null) continue;
    // 밀린 것은 다음 아침에 함께
    let day = Math.max(next, today);
    if (new Date(day).setHours(hour, 0, 0, 0) <= now) day = addDays(day, 1);
    due.set(day, (due.get(day) ?? 0) + 1);
  }
  let waiting = 0;
  for (const [day, n] of [...due].sort((a, b) => a[0] - b[0])) {
    waiting += n;
    if (day > addDays(today, days)) break;
    out.push({ id: hash31(`review:${day}`), at: new Date(day).setHours(hour, 0, 0, 0), title: "오늘 복습할 것이 있습니다", body: `${waiting}곳 · 레슨덱 홈의 ‘오늘 복습’에서 바로 볼 수 있습니다` });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, 60);
}

// ── 가리기 ──

/** 이 자리에 (반 넘게) 들어 있는 베일들 */
export function veilsUnder(page: Page, area: Area | undefined): string[] {
  const a = areaInPage(area) ?? WHOLE;
  return (page.boxes ?? []).flatMap((b) => {
    if (!b.veil) return [];
    const w = b.w ?? 0.16;
    const h = b.h ?? 0.05;
    const ix = Math.min(a.x + a.w, b.x + w) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.h, b.y + h) - Math.max(a.y, b.y);
    return ix > 0 && iy > 0 && ix * iy > 0.5 * w * h ? [b.id] : [];
  });
}

/** 가리기 스티커가 맡은 베일들: 강의 모드가 아니어도 덮여 있다 */
export function studiedVeils(page: Page): string[] {
  const out = new Set<string>();
  for (const s of page.stickers ?? []) {
    const fn = fnOf(s);
    if (fn?.kind === "hide") for (const id of veilsUnder(page, fn.area)) out.add(id);
  }
  return [...out];
}
