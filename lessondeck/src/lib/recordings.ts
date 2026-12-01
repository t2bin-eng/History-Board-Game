import type { Recording } from "../doc/types";

// 필기와 함께 녹음 (v0.63, SPEC 5장 "녹음"): 녹음 구간(parts)으로 시각 ↔ 녹음 안 자리를 바꾼다.
// 녹음 파일은 구간(일시정지로 나뉨)을 이어 붙인 것이라, 시각 T의 자리 = T가 든 구간까지의 길이 합 + (T − 그 구간 시작).

/** 녹음 길이 (ms) */
export const durationOf = (r: Recording) => r.parts.reduce((s, [, len]) => s + len, 0);

/** 녹음한 시각 범위 [처음 시작, 마지막 끝] (에포크 ms) */
export function spanOf(r: Recording): [number, number] {
  if (!r.parts.length) return [0, 0];
  const [s0] = r.parts[0];
  const [sn, ln] = r.parts[r.parts.length - 1];
  return [s0, sn + ln];
}

/** 시각 t(에포크 ms)의 녹음 안 자리 (ms). 구간 사이면 다음 구간 시작, 처음 앞이면 0, 끝 뒤면 끝 */
export function offsetOf(r: Recording, t: number): number {
  let acc = 0;
  for (const [s, len] of r.parts) {
    if (t < s) return acc;
    if (t <= s + len) return acc + (t - s);
    acc += len;
  }
  return acc;
}

/** 녹음 안 자리(ms)의 시각 (에포크 ms) */
export function epochAt(r: Recording, offset: number): number {
  let acc = 0;
  for (const [s, len] of r.parts) {
    if (offset <= acc + len) return s + Math.max(0, offset - acc);
    acc += len;
  }
  const last = r.parts[r.parts.length - 1];
  return last ? last[0] + last[1] : 0;
}

/** 시각 t에 녹음하고 있던 녹음 (앞뒤 여유 slack ms). 여럿이면 가장 늦게 시작한 것 */
export function recordingAt(list: Recording[], t: number, slack = 2000): Recording | null {
  let best: Recording | null = null;
  for (const r of list) {
    const [a, b] = spanOf(r);
    if (t >= a - slack && t <= b + slack && (!best || a > spanOf(best)[0])) best = r;
  }
  return best;
}

/** 3:07 · 1:02:45 */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** 녹음 이름 기본값: "녹음 12월 1일 오후 2:10" */
export function recordingTitle(at: number): string {
  const d = new Date(at);
  const h = d.getHours();
  const ampm = h < 12 ? "오전" : "오후";
  const h12 = h % 12 || 12;
  return `녹음 ${d.getMonth() + 1}월 ${d.getDate()}일 ${ampm} ${h12}:${String(d.getMinutes()).padStart(2, "0")}`;
}
