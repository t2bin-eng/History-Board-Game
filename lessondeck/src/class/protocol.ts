import type { AssetMeta } from "../store/db";
import type { Page } from "../doc/types";
import type { InkPoint, Stroke } from "../ink/types";
import type { Clock } from "../lib/classTools";

// 교실 화면(v1.6, SPEC 6장 "교실 화면")에 보내는 말. 교사 화면이 이미 레이어를 거른 것만 보낸다 —
// 가려 둔 레이어의 필기·글상자는 교실 화면 쪽으로 아예 넘어가지 않는다.

/** 페이지에서 보이는 자리 [x, y, w, h] (페이지 대비 0~1) */
export type ViewRect = [number, number, number, number];

/** 쓰는 중인 획의 모양 (점 빼고) */
export type LiveStyle = Omit<Stroke, "points">;

export type ToClass =
  /**
   * 이 페이지를 보인다. metas: 이 페이지가 쓰는 원본 정보 (파일은 교실 화면이 기기 저장소에서 직접 연다).
   * order·hidden: 쪽 링크 상자가 있을 때만 — 문서의 쪽 차례("3P")
   */
  | { t: "page"; docId: string; page: Page; metas: Record<string, AssetMeta>; at: string; order: string[]; hidden: string[] }
  /** 이 페이지의 획: ids 순서대로, add는 교실 화면이 아직 모르는(또는 바뀐) 획 */
  | { t: "ink"; pageId: string; ids: string[]; add: Stroke[] }
  /** 쓰는 중인 획: from번째 점부터 pts. s가 null이면 끝(지움) */
  | { t: "live"; s: LiveStyle | null; from: number; pts: InkPoint[] }
  /** 레이저 펜: n번째 자국에 점을 잇는다. end면 사라지기 시작 · dot은 띄운 채 가리키는 점 */
  | { t: "laser"; n: number; pts: [number, number][]; end: boolean; dot: [number, number] | null }
  /** 교사가 보고 있는 자리 (null이면 쪽 전체) */
  | { t: "view"; r: ViewRect | null }
  /** 강의 모드 상태: 펼친 쪽지·걷은 베일, 크게 연 그림, 화면 가리기 */
  | { t: "state"; open: string[]; popup: string | null; blank: boolean }
  /** 스포트라이트: 밝은 원의 가운데(페이지 대비)와 반지름(페이지 가로 대비). null이면 끔 */
  | { t: "spot"; at: [number, number, number] | null }
  /** 수업 도구: 재고 있는 시계(up이면 초시계)와 방금 뽑은 번호 */
  | { t: "tools"; clock: { value: Clock; up: boolean } | null; picked: number[] }
  /** 보일 문서가 없다 */
  | { t: "idle" };

/** 교실 화면 → 교사 화면 */
export type FromClass = { t: "hello" } | { t: "bye" };

// ── 획: 바뀐 것만 ──

/** 앞서 보낸 획 목록과 견줘 보낼 것 (같은 객체면 이미 아는 획) */
export function inkUpdate(pageId: string, sent: ReadonlyMap<string, Stroke> | null, now: readonly Stroke[]): Extract<ToClass, { t: "ink" }> {
  return { t: "ink", pageId, ids: now.map((s) => s.id), add: sent ? now.filter((s) => sent.get(s.id) !== s) : [...now] };
}

/** 받은 것을 합친 획 목록 */
export function applyInkUpdate(known: Map<string, Stroke>, m: Extract<ToClass, { t: "ink" }>): Stroke[] {
  for (const s of m.add) known.set(s.id, s);
  const out: Stroke[] = [];
  const keep = new Set(m.ids);
  for (const id of known.keys()) if (!keep.has(id)) known.delete(id);
  for (const id of m.ids) {
    const s = known.get(id);
    if (s) out.push(s);
  }
  return out;
}

// ── 쓰는 중인 획: 새로 생긴 점만 ──

export interface LiveSent {
  id: string;
  /** 보낸 점의 수와 마지막으로 보낸 점 (앞이 바뀌었는지 보려고) */
  n: number;
  last: InkPoint | undefined;
  shape: unknown;
  style: string;
}

/** extra: 아직 획에 들지 않은 마지막 점 (다음에 다시 보낸다) */
export function liveUpdate(sent: LiveSent | null, s: Stroke, extra: readonly InkPoint[]): { msg: Extract<ToClass, { t: "live" }>; sent: LiveSent } {
  const { points, ...style } = s;
  const key = `${s.tool}|${s.color}|${s.width}|${s.nib ?? ""}|${s.opacity ?? ""}`;
  const same = sent && sent.id === s.id && sent.shape === s.shape && sent.style === key && points.length >= sent.n && (sent.n === 0 || points[sent.n - 1] === sent.last);
  const from = same ? sent.n : 0;
  return {
    msg: { t: "live", s: style, from, pts: [...points.slice(from), ...extra] },
    sent: { id: s.id, n: points.length, last: points[points.length - 1], shape: s.shape, style: key },
  };
}

// ── 어디를 얼마나 크게 ──

export interface ClassFit {
  /** 페이지 가로 (px) */
  width: number;
  left: number;
  top: number;
}

/**
 * 교실 화면(W×H)에 교사가 보는 자리 r이 다 들어가게 가장 크게. 페이지가 화면보다 크면 빈 곳이 생기지 않게 밀고, 작으면 가운데.
 * 교사 화면과 교실 화면의 가로세로 비율이 달라 r보다 조금 넓게 보일 수 있다
 */
export function classFit(W: number, H: number, aspect: number, r: ViewRect | null): ClassFit {
  const [x, y, w, h] = r ?? [0, 0, 1, 1];
  const width = Math.max(1, Math.min(W / Math.max(0.02, w), (H * aspect) / Math.max(0.02, h)));
  const height = width / aspect;
  const place = (room: number, len: number, mid: number) => (len <= room ? (room - len) / 2 : Math.min(0, Math.max(room - len, room / 2 - mid * len)));
  return { width, left: place(W, width, x + w / 2), top: place(H, height, y + h / 2) };
}

/** 교사 화면에서 페이지(p)가 보이는 부분(a: 페이지 영역). 거의 다 보이면 null (쪽 전체) */
export function seenRect(p: { left: number; top: number; width: number; height: number }, a: { left: number; top: number; width: number; height: number }): ViewRect | null {
  if (p.width <= 0 || p.height <= 0) return null;
  const x0 = Math.max(0, (a.left - p.left) / p.width);
  const y0 = Math.max(0, (a.top - p.top) / p.height);
  const x1 = Math.min(1, (a.left + a.width - p.left) / p.width);
  const y1 = Math.min(1, (a.top + a.height - p.top) / p.height);
  if (x1 - x0 < 0.02 || y1 - y0 < 0.02) return null;
  if (x1 - x0 > 0.985 && y1 - y0 > 0.985) return null;
  const n = (v: number) => Math.round(v * 1e4) / 1e4;
  return [n(x0), n(y0), n(x1 - x0), n(y1 - y0)];
}
