import { yearLabel, type TimeEvent } from "./timeline";

// 연표를 보일 때 (v1.13): 해마다 묶기. 창과 PDF가 함께 쓴다

export interface YearGroup {
  key: string;
  y: number;
  label: string;
  /** 앞 사건과 떨어진 해 */
  gap: number;
  events: TimeEvent[];
}
export function groupYears(events: readonly TimeEvent[]): YearGroup[] {
  const out: YearGroup[] = [];
  for (const e of events) {
    const last = out.at(-1);
    if (last?.y === e.y) last.events.push(e);
    else out.push({ key: String(e.y), y: e.y, label: "", gap: last ? e.y - last.y - (last.y < 0 && e.y > 0 ? 1 : 0) : 0, events: [e] });
  }
  for (const g of out) {
    const same = new Set(g.events.map(yearLabel));
    g.label = same.size === 1 ? [...same][0] : yearLabel({ y: g.y });
  }
  return out;
}
