import { evaluate, parseLine, parseValue, type Env, type Node, type Parsed } from "./expr";

// 함수 그래프 그리기 (v0.80, SPEC 5장 "그래프"): 식들 → SVG 그림. 화면을 쓰지 않는 순수 계산이라 시험할 수 있다.
// 그림 좌표는 가로 720 기준. 끊어지는 곳(점근선·계단)은 잇지 않고, 정의역 끝은 잘게 나눠 끝까지 그린다.

type P = [number, number];

export interface GraphItem {
  /** 쓴 식 그대로 */
  src: string;
  color: string;
  dash?: true;
  /** 식을 그래프 옆에 적기 */
  label?: true;
  /** 그릴 x 범위 (식 문자열) */
  from?: string;
  to?: string;
}

export interface GraphSpec {
  items: GraphItem[];
  view: [number, number, number, number];
  /** 가로·세로 눈금 길이 같게 */
  equal: boolean;
  grid: boolean;
  ticks: boolean;
  /** 가로 눈금을 π 단위로 */
  pi?: true;
  params?: Env;
}

export const MAX_ITEMS = 8;
export const GRAPH_COLORS = ["#1565c0", "#d32f2f", "#2e7d32", "#8e24aa", "#ef6c00", "#00838f", "#1a1a1a", "#ad1457"];
export const DEFAULT_VIEW: GraphSpec["view"] = [-5, 5, -5, 5];

/** 수식 조각 (글자 크기 1 = 1em): 왼쪽 아래 기준 */
export interface TexPiece {
  body: string;
  /** em 단위 */
  w: number;
  h: number;
}

export interface Plot {
  parsed: Parsed;
  /** 그림 좌표의 줄들 */
  lines: P[][];
  /** 부등식의 영역 path */
  area?: string;
  point?: P;
}

export const GRAPH_W = 720;

export function graphSize(spec: GraphSpec): { width: number; height: number } {
  const [x0, x1, y0, y1] = spec.view;
  const k = spec.equal ? (y1 - y0) / (x1 - x0) : 0.82;
  return { width: GRAPH_W, height: Math.round(GRAPH_W * Math.min(2.2, Math.max(0.25, k))) };
}

/** 범위를 다듬는다: 뒤집혔거나 너무 좁으면 처음 값. equal이면 세로를 가로 눈금에 맞춘다 */
export function cleanView(v: number[]): GraphSpec["view"] {
  const ok = v.length === 4 && v.every(Number.isFinite) && v[1] - v[0] > 1e-6 && v[3] - v[2] > 1e-6 && v.every((n) => Math.abs(n) < 1e9);
  return ok ? [v[0], v[1], v[2], v[3]] : DEFAULT_VIEW;
}

// ── 곡선 ──

interface Box {
  view: GraphSpec["view"];
  W: number;
  H: number;
}
const toX = (b: Box, x: number) => ((x - b.view[0]) / (b.view[1] - b.view[0])) * b.W;
const toY = (b: Box, y: number) => ((b.view[3] - y) / (b.view[3] - b.view[2])) * b.H;

/**
 * 한 변수 함수의 줄들. swap이면 x = f(y).
 * 이웃한 두 점이 그림에서 멀면 사이를 반씩 나눠 보고, 아무리 나눠도 벌어져 있으면 끊어진 곳이다.
 */
export function sampleCurve(f: (t: number) => number, from: number, to: number, box: Box, swap = false): P[][] {
  const len = swap ? box.H : box.W;
  const side = swap ? box.W : box.H;
  const span = swap ? box.view[3] - box.view[2] : box.view[1] - box.view[0];
  const pos = (t: number): number => (swap ? toY(box, t) : toX(box, t));
  // 화면에서 멀리 벗어난 값은 바로 바깥으로 모은다
  const val = (v: number): number => Math.max(-side, Math.min(2 * side, swap ? toX(box, v) : toY(box, v)));
  const out: P[][] = [];
  let line: P[] = [];
  const cut = () => {
    if (line.length > 1) out.push(line);
    line = [];
  };
  const add = (t: number, v: number) => line.push(swap ? [v, pos(t)] : [pos(t), v]);
  const eps = (span / len) * 1e-4;
  const at = (t: number) => {
    const v = f(t);
    return Number.isFinite(v) ? val(v) : NaN;
  };
  const outside = (a: number, b: number) => (a <= 0 && b <= 0) || (a >= side && b >= side);
  const join = (t1: number, v1: number, t2: number, v2: number) => {
    // t1은 이미 넣었다
    if (Math.abs(v2 - v1) <= 2 || outside(v1, v2)) {
      add(t2, v2);
      return;
    }
    if (t2 - t1 < eps) {
      cut();
      add(t2, v2);
      return;
    }
    const m = (t1 + t2) / 2;
    const vm = at(m);
    if (Number.isNaN(vm)) {
      cut();
      add(t2, v2);
      return;
    }
    join(t1, v1, m, vm);
    join(m, vm, t2, v2);
  };
  /** 정의된 쪽(good)과 정의되지 않은 쪽 사이의 끝 */
  const edge = (good: number, bad: number): number => {
    let [g, b] = [good, bad];
    for (let i = 0; i < 44; i++) {
      const m = (g + b) / 2;
      if (Number.isNaN(at(m))) b = m;
      else g = m;
    }
    return g;
  };
  const n = Math.max(2, Math.round(((to - from) / span) * len * 0.8));
  let t0 = from;
  let v0 = at(t0);
  if (!Number.isNaN(v0)) add(t0, v0);
  for (let i = 1; i <= n; i++) {
    const t = from + ((to - from) * i) / n;
    const v = at(t);
    if (!Number.isNaN(v0) && !Number.isNaN(v)) join(t0, v0, t, v);
    else if (!Number.isNaN(v0)) {
      const e = edge(t0, t);
      join(t0, v0, e, at(e));
      cut();
    } else if (!Number.isNaN(v)) {
      const e = edge(t, t0);
      const ve = at(e);
      add(e, ve);
      join(e, ve, t, v);
    }
    t0 = t;
    v0 = v;
  }
  cut();
  return out;
}

/** 값이 0인 곳의 줄 (원·쌍곡선)과 0보다 큰 곳의 넓이: 칸마다 네 귀퉁이 값으로 */
export function contour(f: (x: number, y: number) => number, box: Box, area: boolean): { lines: P[][]; area: string } {
  const nx = 180;
  const ny = Math.max(20, Math.round((nx * box.H) / box.W));
  const sx = box.W / nx;
  const sy = box.H / ny;
  const [x0, x1, y0, y1] = box.view;
  const xAt = (px: number) => x0 + (px / box.W) * (x1 - x0);
  const yAt = (py: number) => y1 - (py / box.H) * (y1 - y0);
  const g = Array.from({ length: ny + 1 }, (_, j) => Float64Array.from({ length: nx + 1 }, (_, i) => f(xAt(i * sx), yAt(j * sy)) || 0));
  const bad = (v: number) => !Number.isFinite(v);
  const points = new Map<number, P>();
  /** 칸 변 위의 0인 자리. 변 번호가 같으면 이웃 칸과 같은 점이라 줄이 이어진다 */
  const cross = (i: number, j: number, down: boolean): number | null => {
    const a = g[j][i];
    const b = down ? g[j + 1][i] : g[j][i + 1];
    if (bad(a) || bad(b) || a > 0 === b > 0) return null;
    const id = (j * (nx + 1) + i) * 2 + (down ? 1 : 0);
    if (!points.has(id)) {
      const t = a / (a - b);
      const p: P = down ? [i * sx, (j + t) * sy] : [(i + t) * sx, j * sy];
      // 무한대를 건너며 부호가 바뀐 곳은 0이 아니다
      const v = f(xAt(p[0]), yAt(p[1]));
      if (!(Math.abs(v) <= Math.max(Math.abs(a), Math.abs(b)))) return null;
      points.set(id, p);
    }
    return id;
  };
  const links = new Map<number, number[]>();
  const link = (a: number | null, b: number | null) => {
    if (a === null || b === null || a === b) return;
    links.set(a, [...(links.get(a) ?? []), b]);
    links.set(b, [...(links.get(b) ?? []), a]);
  };
  let d = "";
  for (let j = 0; j < ny; j++) {
    let run = -1;
    const flush = (i: number) => {
      if (run >= 0) d += `M${r1(run * sx)} ${r1(j * sy)}H${r1(i * sx)}V${r1((j + 1) * sy)}H${r1(run * sx)}Z`;
      run = -1;
    };
    for (let i = 0; i < nx; i++) {
      const v = [g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]];
      const plus = v.map((x) => x > 0 && !bad(x));
      const count = plus.filter(Boolean).length;
      if (area && count === 4) {
        if (run < 0) run = i;
        continue;
      }
      flush(i);
      if (!count || count === 4 || v.some(bad)) continue;
      const [top, right, bottom, left] = [cross(i, j, false), cross(i + 1, j, true), cross(i, j + 1, false), cross(i, j, true)];
      const sides = [top, right, bottom, left];
      const hit = sides.filter((s) => s !== null);
      if (hit.length === 2) link(hit[0], hit[1]);
      else if (hit.length === 4) {
        // 안장 칸: 가운데 값으로 잇는 쪽을 정한다
        const mid = v[0] + v[1] + v[2] + v[3] > 0;
        if (mid === plus[0]) {
          link(top, right);
          link(bottom, left);
        } else {
          link(top, left);
          link(right, bottom);
        }
      }
      if (area) {
        const corners: P[] = [[i * sx, j * sy], [(i + 1) * sx, j * sy], [(i + 1) * sx, (j + 1) * sy], [i * sx, (j + 1) * sy]];
        const poly: P[] = [];
        corners.forEach((c, k) => {
          if (plus[k]) poly.push(c);
          const id = sides[k];
          if (id !== null) poly.push(points.get(id)!);
        });
        if (poly.length > 2) d += `M${poly.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}Z`;
      }
    }
    flush(nx);
  }
  // 이어진 점들을 한 줄로 (열린 줄은 끝에서부터)
  const lines: P[][] = [];
  const follow = (first: number) => {
    const line: P[] = [points.get(first)!];
    let at = first;
    for (;;) {
      const next = links.get(at)?.pop();
      if (next === undefined) break;
      const back = links.get(next)!;
      back.splice(back.indexOf(at), 1);
      line.push(points.get(next)!);
      at = next;
    }
    if (line.length > 1) lines.push(line);
  };
  for (const [id, to] of links) if (to.length === 1) follow(id);
  for (const [id, to] of links) if (to.length) follow(id);
  return { lines, area: d };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** 식 하나를 그림 좌표로. 읽을 수 없으면 ExprError */
export function plotItem(item: GraphItem, spec: GraphSpec): Plot {
  const parsed = parseLine(item.src);
  const { width: W, height: H } = graphSize(spec);
  const box: Box = { view: spec.view, W, H };
  const env = { ...spec.params };
  const fn1 = (n: Node, name: "x" | "y") => (t: number) => {
    env[name] = t;
    return evaluate(n, env);
  };
  const [x0, x1, y0, y1] = spec.view;
  const lo = item.from?.trim() ? parseValue(item.from, env) : -Infinity;
  const hi = item.to?.trim() ? parseValue(item.to, env) : Infinity;
  if (parsed.kind === "point") return { parsed, lines: [], point: [toX(box, evaluate(parsed.x, env)), toY(box, evaluate(parsed.y, env))] };
  if (parsed.kind === "y") {
    const [a, b] = [Math.max(x0, lo), Math.min(x1, hi)];
    return { parsed, lines: a < b ? sampleCurve(fn1(parsed.f, "x"), a, b, box) : [] };
  }
  if (parsed.kind === "x") return { parsed, lines: sampleCurve(fn1(parsed.f, "y"), y0, y1, box, true) };
  const f = (x: number, y: number) => {
    if (x < lo || x > hi) return NaN;
    env.x = x;
    env.y = y;
    return evaluate(parsed.f, env);
  };
  const c = contour(f, box, parsed.kind === "region");
  return { parsed, lines: c.lines, ...(parsed.kind === "region" ? { area: c.area } : {}) };
}

// ── 눈금 ──

/** 눈금 간격: 1·2·5 × 10ⁿ 가운데 화면에서 min px 넘게 벌어지는 것 */
export function niceStep(range: number, px: number, min: number): number {
  const raw = (range * min) / px;
  const p = 10 ** Math.floor(Math.log10(raw));
  return p * ([1, 2, 5, 10].find((k) => k * p >= raw * (1 - 1e-9)) ?? 10);
}

const PI_STEPS = [1 / 6, 1 / 4, 1 / 2, 1, 2, 4, 8, 16, 32].map((k) => k * Math.PI);

/** π의 배수를 [분자, 분모]로 */
export function piFraction(v: number): [number, number] {
  for (const den of [1, 2, 3, 4, 6]) {
    const n = (v / Math.PI) * den;
    if (Math.abs(n - Math.round(n)) < 1e-6) return [Math.round(n), den];
  }
  return [Math.round((v / Math.PI) * 100) / 100, 1];
}

const plain = (v: number) => String(Number(v.toPrecision(10))).replace("-", "−");

function piText(v: number, x: number, y: number, size: number): string {
  const [n, d] = piFraction(v);
  const abs = Math.abs(n);
  const top = `${abs === 1 ? "" : abs}π`;
  const sign = n < 0 ? "−" : "";
  if (d === 1) return text(x, y, size, sign + top);
  const w = Math.max(top.length, 1) * size * 0.56 + 4;
  return (
    (sign ? text(x - w / 2 - size * 0.32, y + size * 0.42, size, sign) : "") +
    text(x, y - size * 0.06, size * 0.9, top) +
    `<path d="M${r1(x - w / 2)} ${r1(y + size * 0.16)}H${r1(x + w / 2)}" stroke="#444" stroke-width="1.1"/>` +
    text(x, y + size * 0.98, size * 0.9, String(d))
  );
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const text = (x: number, y: number, size: number, s: string, attr = 'text-anchor="middle"') => `<text x="${r1(x)}" y="${r1(y)}" font-size="${r1(size)}" ${attr}>${esc(s)}</text>`;

const TICK = 17;
const LINE_W = 2.6;

/** 이름표 자리: 곡선·축·다른 이름표를 가장 덜 가리는 곳 */
function placeLabel(line: P[], w: number, h: number, W: number, H: number, others: P[], taken: [number, number, number, number][]): P | null {
  let best: { at: P; bad: number } | null = null;
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const [x, y] = line[i];
    walked += Math.hypot(x - line[i - 1][0], y - line[i - 1][1]);
    if (walked < 22 || x < 0 || y < 0 || x > W || y > H) continue;
    walked = 0;
    for (const [sx, sy] of [[1, -1], [-1, -1], [1, 1], [-1, 1]]) {
      const left = sx > 0 ? x + 10 : x - 10 - w;
      const top = sy > 0 ? y + 8 : y - 8 - h;
      if (left < 8 || top < 8 || left + w > W - 8 || top + h > H - 8) continue;
      const hit = (px: number, py: number, m: number) => px > left - m && px < left + w + m && py > top - m && py < top + h + m;
      let bad = 0;
      for (const [px, py] of others) if (hit(px, py, 4)) bad += 1;
      for (const [a, b, c, d] of taken) if (left < c && left + w > a && top < d && top + h > b) bad += 60;
      // 가장자리 쪽이 조금 더 좋다
      bad -= (Math.abs(x - W / 2) / W + Math.abs(y - H / 2) / H) * 3;
      if (!best || bad < best.bad) best = { at: [left, top], bad };
    }
  }
  return best?.at ?? null;
}

/** 그림 만들기. 읽을 수 없는 식은 빼고 errors에 까닭을 */
export function graphSvg(spec: GraphSpec, tex?: (src: string) => TexPiece | null): { svg: string; width: number; height: number; errors: (string | null)[] } {
  const { width: W, height: H } = graphSize(spec);
  const [x0, x1, y0, y1] = spec.view;
  const box: Box = { view: spec.view, W, H };
  const errors: (string | null)[] = [];
  const plots = spec.items.map((item) => {
    if (!item.src.trim()) {
      errors.push(null);
      return null;
    }
    try {
      const p = plotItem(item, spec);
      errors.push(null);
      return p;
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "읽을 수 없는 식입니다");
      return null;
    }
  });
  const ox = toX(box, 0);
  const oy = toY(box, 0);
  const hasX = oy >= 0 && oy <= H;
  const hasY = ox >= 0 && ox <= W;
  const stepX = spec.pi ? (PI_STEPS.find((s) => (s / (x1 - x0)) * W >= 46) ?? PI_STEPS.at(-1)!) : niceStep(x1 - x0, W, 52);
  const stepY = spec.equal && !spec.pi ? stepX : niceStep(y1 - y0, H, 46);
  const marks = (a: number, b: number, step: number) => Array.from({ length: Math.max(0, Math.floor(b / step + 1e-9) - Math.ceil(a / step - 1e-9) + 1) }, (_, i) => (Math.ceil(a / step - 1e-9) + i) * step);
  const xs = marks(x0, x1, stepX);
  const ys = marks(y0, y1, stepY);

  let grid = "";
  if (spec.grid) for (const x of xs) grid += `M${r1(toX(box, x))} 0V${H}`;
  if (spec.grid) for (const y of ys) grid += `M0 ${r1(toY(box, y))}H${W}`;

  const ax = hasY ? ox : 0;
  const ay = hasX ? oy : H;
  let axes = "";
  if (hasX) axes += `<path d="M0 ${r1(oy)}H${W - 3}" stroke="#222" stroke-width="1.8"/><path d="M${W} ${r1(oy)}l-13 -5.5v11z" fill="#222"/>`;
  if (hasY) axes += `<path d="M${r1(ox)} ${H}V3" stroke="#222" stroke-width="1.8"/><path d="M${r1(ox)} 0l-5.5 13h11z" fill="#222"/>`;
  let nums = "";
  const taken: [number, number, number, number][] = [];
  // 숫자는 축 아래·왼쪽, 자리가 없으면 반대쪽
  const below = ay + TICK * (spec.pi ? 2.1 : 1.25) < H;
  const leftSide = ax > 34;
  if (spec.ticks) {
    for (const x of xs) {
      const px = toX(box, x);
      if (Math.abs(x) < stepX / 2 || px < 14 || px > W - 26) continue;
      const py = below ? ay + TICK + 3 : ay - 8 - (spec.pi && piFraction(x)[1] > 1 ? TICK : 0);
      axes += `<path d="M${r1(px)} ${r1(ay - 4)}v8" stroke="#222" stroke-width="1.4"/>`;
      nums += spec.pi ? piText(x, px, py, TICK) : text(px, py, TICK, plain(x));
      taken.push([px - 14, py - TICK, px + 14, py + (spec.pi ? TICK : 4)]);
    }
    for (const y of ys) {
      const py = toY(box, y);
      if (Math.abs(y) < stepY / 2 || py < 24 || py > H - 10) continue;
      axes += `<path d="M${r1(ax - 4)} ${r1(py)}h8" stroke="#222" stroke-width="1.4"/>`;
      nums += text(leftSide ? ax - 8 : ax + 8, py + TICK * 0.35, TICK, plain(y), `text-anchor="${leftSide ? "end" : "start"}"`);
      taken.push(leftSide ? [ax - 34, py - 9, ax, py + 9] : [ax, py - 9, ax + 34, py + 9]);
    }
  }
  const name = (x: number, y: number, s: string, anchor: string) => text(x, y, 23, s, `text-anchor="${anchor}" font-style="italic"`);
  if (hasX) nums += name(W - 6, below ? oy + 22 : oy - 10, "x", "end");
  if (hasY) nums += name(leftSide ? ox - 10 : ox + 12, 19, "y", leftSide ? "end" : "start");
  if (hasX && hasY) nums += text(leftSide ? ox - 7 : ox + 14, below ? oy + TICK + 3 : oy - 7, TICK, "O", `text-anchor="${leftSide ? "end" : "start"}"`);

  let areas = "";
  let curves = "";
  let dots = "";
  let labels = "";
  const all: P[] = plots.flatMap((p) => p?.lines.flatMap((l) => l.filter((_, i) => i % 2 === 0)) ?? []);
  if (hasX) for (let x = 0; x < W; x += 12) all.push([x, oy]);
  if (hasY) for (let y = 0; y < H; y += 12) all.push([ox, y]);
  plots.forEach((p, i) => {
    const item = spec.items[i];
    if (!p) return;
    const color = esc(item.color).replace(/"/g, "");
    if (p.area) areas += `<path d="${p.area}" fill="${color}" fill-opacity="0.16"/>`;
    const dash = item.dash || (p.parsed.kind === "region" && p.parsed.open) ? ' stroke-dasharray="9 7"' : "";
    if (p.lines.length) curves += `<path d="${p.lines.map((l) => `M${l.map(([x, y]) => `${r1(x)} ${r1(y)}`).join("L")}`).join("")}" stroke="${color}" stroke-width="${LINE_W}"${dash}/>`;
    const piece = item.label && tex ? tex(p.parsed.tex) : null;
    const size = 25;
    const put = (at: P, t: TexPiece) => {
      labels += `<g transform="translate(${r1(at[0])} ${r1(at[1] + t.h * size)}) scale(${size})" color="${color}">${t.body}</g>`;
      taken.push([at[0] - 4, at[1] - 4, at[0] + t.w * size + 4, at[1] + t.h * size + 4]);
    };
    if (p.point) {
      const [x, y] = p.point;
      if (x < -6 || y < -6 || x > W + 6 || y > H + 6) return;
      dots += `<circle cx="${r1(x)}" cy="${r1(y)}" r="5.2" fill="${color}"/>`;
      if (piece) put([Math.min(x + 9, W - piece.w * size - 4), Math.max(4, y - 9 - piece.h * size)], piece);
      else if (p.parsed.kind === "point" && p.parsed.name) labels += `<text x="${r1(x + 9)}" y="${r1(y - 9)}" font-size="21" fill="${color}">${esc(p.parsed.name)}</text>`;
      return;
    }
    const at = piece && placeLabel(p.lines.flat(), piece.w * size, piece.h * size, W, H, all, taken);
    if (piece && at) put(at, piece);
  });

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2}" height="${H * 2}" viewBox="0 0 ${W} ${H}">` +
    `<clipPath id="c"><rect width="${W}" height="${H}"/></clipPath>` +
    `<g clip-path="url(#c)" fill="none" stroke-linejoin="round" stroke-linecap="round">` +
    (grid ? `<path d="${grid}" stroke="#d5dbe1" stroke-width="1"/>` : "") +
    areas +
    axes +
    curves +
    dots +
    `</g><g font-family="'Times New Roman','Noto Serif',serif" fill="#333" stroke="#fff" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke">${nums}</g>` +
    `<g font-family="'Times New Roman','Noto Serif',serif">${labels}</g></svg>`;
  return { svg, width: W * 2, height: H * 2, errors };
}
