import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { NO_REGION, regionInfo, type Region, type Spot, type TimeEvent, type TimeLink } from "../doc/timeline";
import type { Snippets } from "../view/snippets";

// 연표 창(v1.13)이 함께 쓰는 조각들

/** 하나씩 눌러 확인하는 가림 */
export type Hide = "" | "y" | "t";

export function RegionDots({ r }: { r: readonly Region[] }) {
  return (
    <span className="tl-dots">
      {r.map((id) => (
        <i key={id} style={{ background: regionInfo(id)?.color ?? NO_REGION }} title={regionInfo(id)?.name} />
      ))}
    </span>
  );
}

/** 이 사건을 고칠 문서들 */
export const docsOf = (e: TimeEvent): string[] => (e.own ? [e.own.docId] : [...new Set(e.spots.map((s) => s.docId))]);
export const linkedTo = (links: readonly TimeLink[], key: string) => links.filter((l) => l.from === key || l.to === key);

/** 쪽의 그 자리 그림 (보일 때 그린다) */
export function SpotArt({ spot, snippets, width, onClick, label }: { spot: Pick<Spot, "docId" | "pageId" | "area">; snippets: Snippets | null; width: number; onClick?: () => void; label: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const { docId, pageId, area } = spot;
  useEffect(() => {
    const el = ref.current;
    if (!el || !snippets || !area) return;
    let on = true;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      void snippets.image({ docId, page: { id: pageId }, area }, width).then((u) => on && setUrl(u));
    });
    io.observe(el);
    return () => {
      on = false;
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snippets, docId, pageId, area?.x, area?.y, area?.w, area?.h, width]);
  return (
    <button ref={ref} type="button" className="tl-art" onClick={onClick} aria-label={label}>
      {url && <img src={url} alt="" draggable={false} />}
    </button>
  );
}

interface Line {
  key: string;
  d: string;
  /** 화살촉 자리와 방향 (라디안) */
  tip: [number, number, number];
  on: boolean;
}

const LANE = 13;
/** 옆으로 나란히 달릴 수 있는 줄 수 */
export const LANES_MAX = 6;

/** 겹치지 않게 줄을 나눈다: 짧은 것이 안쪽 */
export function lanesOf(spans: readonly { key: string; a: number; b: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  const used: [number, number][][] = [];
  for (const s of [...spans].sort((x, y) => Math.abs(x.a - x.b) - Math.abs(y.a - y.b))) {
    const [lo, hi] = [Math.min(s.a, s.b), Math.max(s.a, s.b)];
    let lane = used.findIndex((l) => l.every(([a, b]) => hi <= a || lo >= b));
    if (lane < 0) lane = used.push([]) - 1;
    used[lane].push([lo, hi]);
    out.set(s.key, lane % LANES_MAX);
  }
  return out;
}

/** 인과 화살표: 안의 [data-key] 자리를 재어 잇는다. side "right"면 카드 오른쪽 여백으로, 없으면 칸 사이로 */
export function LinkLines({ host, links, gutter, focus, sign }: { host: RefObject<HTMLElement | null>; links: readonly TimeLink[]; gutter?: boolean; focus?: string; sign: unknown }) {
  const [lines, setLines] = useState<Line[]>([]);
  const measure = () => {
    const el = host.current;
    if (!el) return;
    const base = el.getBoundingClientRect();
    const spots = new Map([...el.querySelectorAll<HTMLElement>("[data-key]")].map((n) => [n.dataset.key!, n]));
    const box = (key: string) => {
      const n = spots.get(key);
      if (!n) return null;
      const r = n.getBoundingClientRect();
      return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height };
    };
    const ends = links.flatMap((l) => {
      const [a, b] = [box(l.from), box(l.to)];
      return a && b ? [{ key: `${l.from}>${l.to}`, l, a, b }] : [];
    });
    if (gutter) {
      const mid = (r: { y: number }) => r.y + 23;
      const lanes = lanesOf(ends.map((e) => ({ key: e.key, a: mid(e.a), b: mid(e.b) })));
      setLines(
        ends.map(({ key, l, a, b }) => {
          const down = b.y >= a.y;
          const [y0, y1] = [mid(a) + (down ? 5 : -5), mid(b) + (down ? -5 : 5)];
          const x0 = a.x + a.w + 3;
          const x1 = b.x + b.w + 5;
          const x = Math.max(a.x + a.w, b.x + b.w) + 14 + (lanes.get(key) ?? 0) * LANE;
          const r = Math.min(8, Math.abs(y1 - y0) / 2);
          const s = down ? 1 : -1;
          return { key, d: `M${x0} ${y0}H${x - r}Q${x} ${y0} ${x} ${y0 + s * r}V${y1 - s * r}Q${x} ${y1} ${x - r} ${y1}H${x1}`, tip: [x1, y1, Math.PI], on: l.from === focus || l.to === focus };
        }),
      );
      return;
    }
    setLines(
      ends.map(({ key, l, a, b }) => {
        const on = l.from === focus || l.to === focus;
        if (b.y >= a.y + a.h - 2) {
          const [x0, y0, x1, y1] = [a.x + a.w / 2, a.y + a.h + 1, b.x + b.w / 2, b.y - 4];
          const c = Math.max(12, Math.min(60, (y1 - y0) / 2));
          return { key, d: `M${x0} ${y0}C${x0} ${y0 + c} ${x1} ${y1 - c} ${x1} ${y1}`, tip: [x1, y1, Math.PI / 2], on };
        }
        const right = b.x > a.x;
        const [x0, y0, x1, y1] = [right ? a.x + a.w + 1 : a.x - 1, a.y + a.h / 2, right ? b.x - 4 : b.x + b.w + 4, b.y + b.h / 2];
        const c = Math.max(14, Math.abs(x1 - x0) / 2) * (right ? 1 : -1);
        return { key, d: `M${x0} ${y0}C${x0 + c} ${y0} ${x1 - c} ${y1} ${x1} ${y1}`, tip: [x1, y1, right ? 0 : Math.PI], on };
      }),
    );
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;
  useLayoutEffect(() => measureRef.current(), [links, sign, focus, gutter]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measureRef.current());
    ro.observe(el);
    return () => ro.disconnect();
  }, [host]);
  if (!lines.length) return null;
  return (
    <svg className="tl-links" aria-hidden="true">
      {lines.map(({ key, d, tip: [x, y, a], on }) => (
        <g key={key} className={on ? "on" : undefined}>
          <path d={d} />
          <path className="tip" d={`M${x - 7 * Math.cos(a - 0.5)} ${y - 7 * Math.sin(a - 0.5)}L${x} ${y}L${x - 7 * Math.cos(a + 0.5)} ${y - 7 * Math.sin(a + 0.5)}`} />
        </g>
      ))}
    </svg>
  );
}
