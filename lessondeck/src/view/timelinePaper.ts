import { dayText, NO_REGION, regionColor, regionInfo, REGIONS, spotLabel, yearLabel, type Region, type TimeEvent, type TimeLink } from "../doc/timeline";
import { groupYears } from "../doc/timelineView";
import { newPaper, PAPER_FONT, PAPER_H, PAPER_M, PAPER_W } from "./paper";

// 연표를 A4로 (v1.13): 흐름 또는 나라별. 가리기를 켰으면 가린 곳을 빈칸으로 (학습지)

export interface TimelinePaper {
  title: string;
  sub: string;
  tab: "flow" | "side";
  hide: "" | "y" | "t";
  events: readonly TimeEvent[];
  /** 함께 볼 참고 사건 (나라별) */
  extra: readonly TimeEvent[];
  links: readonly TimeLink[];
  showDoc: boolean;
}

type Ctx = CanvasRenderingContext2D;
const INK = "#1d1a17";
const SOFT = "#6d645c";
const LINE = "#d9d2ca";
const LINKS = "#c8602c";
const font = (ctx: Ctx, size: number, weight = 400) => (ctx.font = `${weight} ${size}px ${PAPER_FONT}`);

function wrap(ctx: Ctx, text: string, width: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    line = "";
    // 칸보다 긴 낱말은 글자에서 자른다
    for (const ch of word) {
      if (ctx.measureText(line + ch).width > width && line) {
        out.push(line);
        line = "";
      }
      line += ch;
    }
  }
  if (line) out.push(line);
  return out;
}
const round = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};
/** 채워 넣을 빈칸 */
function blank(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.strokeStyle = "#a79d93";
  ctx.lineWidth = 2;
  ctx.setLineDash([]);
  round(ctx, x, y, w, h, 10);
  ctx.stroke();
}
function tip(ctx: Ctx, x: number, y: number, a: number) {
  ctx.beginPath();
  ctx.moveTo(x - 14 * Math.cos(a - 0.5), y - 14 * Math.sin(a - 0.5));
  ctx.lineTo(x, y);
  ctx.lineTo(x - 14 * Math.cos(a + 0.5), y - 14 * Math.sin(a + 0.5));
  ctx.stroke();
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export async function buildTimelinePaper(p: TimelinePaper): Promise<{ bytes: Uint8Array; sheets: number }> {
  const paper = await newPaper(p.title);
  let ctx = await paper.sheet();
  let y = PAPER_M;
  const bottom = PAPER_H - PAPER_M;
  const right = PAPER_W - PAPER_M;
  font(ctx, 52, 700);
  ctx.fillText(wrap(ctx, p.title, right - PAPER_M)[0] ?? "", PAPER_M, y + 48);
  font(ctx, 28);
  ctx.fillStyle = SOFT;
  ctx.fillText(p.sub, PAPER_M, y + 96);
  y += 140;
  /** 이 장에 그린 사건의 자리 */
  let at = new Map<string, Box>();

  if (p.tab === "flow") {
    const X = PAPER_M + 250;
    const gutter = p.links.length ? 120 : 0;
    const W = right - X - 40 - gutter;
    const drawLinks = () => {
      ctx.strokeStyle = LINKS;
      ctx.lineWidth = 3;
      let lane = 0;
      for (const l of p.links) {
        const [a, b] = [at.get(l.from), at.get(l.to)];
        if (!a || !b) continue;
        const s = b.y >= a.y ? 1 : -1;
        const [x, y0, y1] = [right - 90 + (lane++ % 5) * 20, a.y + 28 + 8 * s, b.y + 28 - 8 * s];
        const r = Math.min(14, Math.abs(y1 - y0) / 2);
        ctx.beginPath();
        ctx.moveTo(a.x + a.w, y0);
        ctx.lineTo(x - r, y0);
        ctx.quadraticCurveTo(x, y0, x, y0 + r * s);
        ctx.lineTo(x, y1 - r * s);
        ctx.quadraticCurveTo(x, y1, x - r, y1);
        ctx.lineTo(b.x + b.w + 4, y1);
        ctx.stroke();
        tip(ctx, b.x + b.w + 4, y1, Math.PI);
      }
    };
    const groups = groupYears(p.events);
    let spine: number | null = null;
    const drawSpine = (to: number) => {
      if (spine === null || to <= spine) return;
      ctx.globalCompositeOperation = "destination-over";
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(X, spine);
      ctx.lineTo(X, to);
      ctx.stroke();
      ctx.globalCompositeOperation = "source-over";
    };
    let last = y;
    for (const g of groups) {
      for (const [i, e] of g.events.entries()) {
        font(ctx, 33, 700);
        const lines = p.hide === "t" ? [""] : wrap(ctx, e.t, W);
        const own = yearLabel(e);
        const small = [p.hide === "y" ? "" : own !== g.label ? own : "", p.hide === "y" ? "" : dayText(e), e.r.map((r) => regionInfo(r)?.name).join(" · "), e.p ?? "", e.spots[0] ? spotLabel(e.spots[0], p.showDoc) : ""].filter(Boolean).join("   ");
        const h = lines.length * 42 + (small ? 36 : 0) + 26;
        if (y + h > bottom) {
          drawSpine(last);
          drawLinks();
          ctx = await paper.sheet();
          at = new Map();
          y = PAPER_M;
          spine = null;
        }
        spine ??= y + 26;
        if (i === 0 || y === PAPER_M) {
          if (p.hide === "y") blank(ctx, PAPER_M, y, 190, 50);
          else {
            ctx.fillStyle = INK;
            font(ctx, g.label.length > 9 ? 28 : 36, 700);
            ctx.textAlign = "right";
            ctx.fillText(g.label, X - 32, y + 38);
            ctx.textAlign = "left";
          }
        }
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(X, y + 26, 15, 0, 7);
        ctx.fill();
        ctx.fillStyle = regionColor(e.r);
        ctx.beginPath();
        ctx.arc(X, y + 26, 10, 0, 7);
        ctx.fill();
        let width = 0;
        if (p.hide === "t") {
          width = Math.min(W, 620);
          blank(ctx, X + 36, y, width, 50);
        } else {
          ctx.fillStyle = INK;
          font(ctx, 33, 700);
          lines.forEach((t, n) => {
            ctx.fillText(t, X + 36, y + 38 + n * 42);
            width = Math.max(width, ctx.measureText(t).width);
          });
        }
        if (small) {
          ctx.fillStyle = SOFT;
          font(ctx, 24);
          ctx.fillText(small, X + 36, y + lines.length * 42 + 30 + (p.hide === "t" ? 8 : 0));
        }
        at.set(e.key, { x: X + 36, y, w: width + 14, h });
        last = y + 26;
        y += h + (p.hide === "t" ? 8 : 0);
      }
      y += 16;
    }
    drawSpine(last);
    drawLinks();
    return paper.save();
  }

  // 나라별
  const all = [...p.events, ...p.extra].sort((a, b) => a.y - b.y || (a.m ?? 0) - (b.m ?? 0));
  const cols: { id: Region | null; name: string; color: string }[] = [...REGIONS.filter((r) => all.some((e) => e.r.includes(r.id))), ...(all.some((e) => !e.r.length) ? [{ id: null, name: "그 밖", color: NO_REGION }] : [])];
  const X = PAPER_M + 170;
  const W = (right - X) / cols.length;
  const size = cols.length > 5 ? 21 : cols.length > 3 ? 24 : 28;
  const step = Math.round(size * 1.32);
  const head = () => {
    font(ctx, 27, 700);
    cols.forEach((c, i) => {
      ctx.fillStyle = c.color;
      ctx.fillRect(X + i * W + 6, y, W - 12, 8);
      ctx.fillStyle = INK;
      ctx.textAlign = "center";
      ctx.fillText(c.name, X + (i + 0.5) * W, y + 46);
      ctx.textAlign = "left";
    });
    y += 70;
  };
  const drawLinks = () => {
    ctx.strokeStyle = LINKS;
    ctx.lineWidth = 3;
    for (const l of p.links) {
      const [a, b] = [at.get(l.from), at.get(l.to)];
      if (!a || !b) continue;
      ctx.beginPath();
      if (b.y >= a.y + a.h) {
        const [x0, y0, x1, y1] = [a.x + a.w / 2, a.y + a.h, b.x + b.w / 2, b.y - 3];
        const c = Math.min(70, (y1 - y0) / 2);
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x0, y0 + c, x1, y1 - c, x1, y1);
        ctx.stroke();
        tip(ctx, x1, y1, Math.PI / 2);
      } else {
        const go = b.x > a.x;
        const [x0, y0, x1, y1] = [go ? a.x + a.w : a.x, a.y + a.h / 2, go ? b.x - 3 : b.x + b.w + 3, b.y + b.h / 2];
        const c = (x1 - x0) / 2;
        ctx.moveTo(x0, y0);
        ctx.bezierCurveTo(x0 + c, y0, x1 - c, y1, x1, y1);
        ctx.stroke();
        tip(ctx, x1, y1, go ? 0 : Math.PI);
      }
    }
  };
  head();
  for (const g of groupYears(all)) {
    font(ctx, size, 700);
    const cells = cols.map((c) =>
      g.events
        .filter((e) => (c.id ? e.r.includes(c.id) : !e.r.length))
        .map((e) => ({ e, first: (e.r[0] ?? null) === c.id, lines: p.hide === "t" && !e.ghost ? [""] : wrap(ctx, e.t, W - 44) })),
    );
    const h = Math.max(58, ...cells.map((c) => c.reduce((n, x) => n + x.lines.length * step + 26, 0))) + 14;
    if (y + h > bottom) {
      drawLinks();
      ctx = await paper.sheet();
      at = new Map();
      y = PAPER_M;
      head();
    }
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PAPER_M, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    if (p.hide === "y") blank(ctx, PAPER_M, y + 12, 140, 44);
    else {
      ctx.fillStyle = INK;
      font(ctx, g.y < 0 ? 24 : 32, 700);
      ctx.fillText(yearLabel({ y: g.y }), PAPER_M, y + 46);
    }
    cells.forEach((list, i) => {
      let cy = y + 10;
      for (const { e, first, lines } of list) {
        const b: Box = { x: X + i * W + 8, y: cy, w: W - 16, h: lines.length * step + 18 };
        const color = regionColor(cols[i].id ? [cols[i].id!] : []);
        ctx.strokeStyle = e.ghost ? LINE : color;
        ctx.lineWidth = e.ghost ? 2 : 2.5;
        ctx.setLineDash(e.ghost || !first ? [8, 6] : []);
        round(ctx, b.x, b.y, b.w, b.h, 10);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = e.ghost ? "#8d847b" : INK;
        font(ctx, size, e.ghost ? 400 : 700);
        lines.forEach((t, n) => ctx.fillText(t, b.x + 14, b.y + 9 + step * (n + 0.78)));
        if (first && !e.ghost) at.set(e.key, b);
        cy += b.h + 8;
      }
    });
    y += h;
  }
  drawLinks();
  return paper.save();
}
