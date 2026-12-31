import { glyphParts, partStrokes, type JamoRole, type P2 } from "./hangul";

// 따라 쓴 문장 맞대기 (v1.7, SPEC 6장 "내 글씨 배우기"): 무슨 글자를 썼는지 아는 문장과 펜 획들을 견줘
// 어느 획의 어디부터 어디까지가 어느 자모인지 찾는다.
//  1) 글자마다 획순대로의 뼈대(hangul.ts)를 놓고, 획 몇 개가 그 글자인지 문장 전체에서 가장 잘 맞는 나눔을 고른다
//  2) 글자 안에서는 쓴 길을 뼈대의 길에 차례대로 맞댄다(동적 시간 맞춤). 이어 쓴 획은 "잇는 곳"을 지나 다음 획으로 넘어가므로
//     한 획으로 쓴 ㄹ·ㅏ, 글자 안에서 이어진 ㅇㅣ도 자모마다 갈라진다
//  3) 맞댄 자모들의 자리에 뼈대를 다시 놓고 한 번 더 맞대어 나뉘는 곳을 다듬는다

/** 획 하나의 일부: strokes[stroke]의 from번째 점부터 to번째 점까지 (둘 다 포함) */
export interface Piece {
  stroke: number;
  from: number;
  to: number;
}

export interface JamoInk {
  /** 문장에서 몇 번째 글자 · 그 글자의 몇 번째 자모 */
  ch: number;
  part: number;
  jamo: string;
  role: JamoRole;
  pieces: Piece[];
}

export interface GlyphInk {
  ch: number;
  char: string;
  /** 이 글자를 이룬 획: first번째부터 count개 */
  first: number;
  count: number;
  /** 뼈대와의 평균 어긋남 (글자 크기를 1로). 작을수록 잘 맞음 */
  cost: number;
  parts: JamoInk[];
}

export interface TextMatch {
  glyphs: GlyphInk[];
  /** 어느 글자에도 넣지 않은 획 (고쳐 그은 것·부호 등) */
  extra: number[];
}

/**
 * 이보다 어긋난 글자는 믿지 않는다. 흉내 낸 손 여섯은 99%가 0.19 안(가운데 0.04~0.11), 손글씨 글꼴 다섯도 99%가 0.19 안이고,
 * 다른 글을 썼을 때는 문장 가운데 값이 대개 0.16을 넘는다
 */
export const GOOD_COST = 0.2;
/** 문장의 가운데 값이 이보다 크면 다른 글을 쓴 것으로 보고 배우지 않는다 */
const SENTENCE_COST = 0.15;

/** 부호·빈칸을 뺀 글자 (세는 것) */
const counted = (c: string) => /[가-힣0-9]/.test(c);

/** 문장을 얼마나 알아보았나: 글자 수 · 믿을 만한 글자 수 · 배워도 되는지 (반 넘게 알아보고 가운데 값이 작을 때) */
export function readText(text: string, match: TextMatch): { total: number; good: number; ok: boolean } {
  const total = [...text].filter(counted).length;
  const costs = match.glyphs.filter((g) => counted(g.char)).map((g) => g.cost);
  const good = costs.filter((c) => c <= GOOD_COST).length;
  // 찾지 못한 글자는 크게 어긋난 것으로
  const all = [...costs, ...Array<number>(Math.max(0, total - costs.length)).fill(1)].sort((a, b) => a - b);
  return { total, good, ok: total > 0 && good * 2 >= total && all[(all.length - 1) >> 1] <= SENTENCE_COST };
}

// ── 쓴 획 ──

/** 고르게 다시 찍은 점들. src: 원래 점 번호 */
interface Ink {
  x: Float64Array;
  y: Float64Array;
  /** 나아가는 방향 (단위 벡터) */
  dx: Float64Array;
  dy: Float64Array;
  src: Int32Array;
  /** 새 획의 첫 점인지 */
  start: Uint8Array;
  stroke: Int32Array;
  n: number;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const boxOf = (pts: readonly P2[]): Box => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const [x, y] of pts) {
    b.x0 = Math.min(b.x0, x);
    b.y0 = Math.min(b.y0, y);
    b.x1 = Math.max(b.x1, x);
    b.y1 = Math.max(b.y1, y);
  }
  return b;
};
const join = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });

/** 획 하나를 step 간격으로 다시 찍는다 (끝점 포함, 점 하나여도 한 점) */
function resample(pts: readonly P2[], step: number): { p: P2[]; src: number[] } {
  const p: P2[] = [pts[0]];
  const src = [0];
  let need = step;
  for (let i = 1; i < pts.length; i++) {
    let [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    let d = Math.hypot(bx - ax, by - ay);
    while (d >= need) {
      const t = need / d;
      ax += (bx - ax) * t;
      ay += (by - ay) * t;
      p.push([ax, ay]);
      src.push(i);
      d -= need;
      need = step;
    }
    need -= d;
  }
  const last = pts[pts.length - 1];
  const tail = p[p.length - 1];
  if (pts.length > 1 && Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.4) {
    p.push(last);
    src.push(pts.length - 1);
  }
  return { p, src };
}

function inkOf(parts: { p: P2[]; src: number[]; stroke: number }[]): Ink {
  const n = parts.reduce((a, q) => a + q.p.length, 0);
  const out: Ink = { x: new Float64Array(n), y: new Float64Array(n), dx: new Float64Array(n), dy: new Float64Array(n), src: new Int32Array(n), start: new Uint8Array(n), stroke: new Int32Array(n), n };
  let k = 0;
  for (const { p, src, stroke } of parts) {
    for (let i = 0; i < p.length; i++, k++) {
      const a = p[Math.max(0, i - 1)];
      const b = p[Math.min(p.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      out.x[k] = p[i][0];
      out.y[k] = p[i][1];
      out.dx[k] = (b[0] - a[0]) / l;
      out.dy[k] = (b[1] - a[1]) / l;
      out.src[k] = src[i];
      out.start[k] = i === 0 ? 1 : 0;
      out.stroke[k] = stroke;
    }
  }
  return out;
}

// ── 뼈대 ──

/** 뼈대의 마디 하나. link: 앞 획에서 이 획으로 이어 쓴 잉크를 받아 주는 마디 (자리는 이 획의 시작점) */
interface Model {
  x: Float64Array;
  y: Float64Array;
  dx: Float64Array;
  dy: Float64Array;
  link: Uint8Array;
  part: Int32Array;
  /** 이 마디 앞에서 끝나는 획의 마지막 마디 (-1: 앞 자모의 끝들 중 하나, -2: 획 안) */
  after: Int32Array;
  /** 자모마다, 획순마다 마지막 마디 */
  ends: number[][];
  n: number;
  /** 뼈대 길이 (가장 흔한 획순, 마디 수) */
  size: number;
}

/** 뼈대에 점을 찍는 간격 (글자 상자를 1로) */
const MODEL_STEP = 1 / 14;

function buildModel(parts: { box: readonly number[]; ways: P2[][][] }[]): Model {
  const X: number[] = [];
  const Y: number[] = [];
  const DX: number[] = [];
  const DY: number[] = [];
  const link: number[] = [];
  const part: number[] = [];
  const after: number[] = [];
  const ends: number[][] = [];
  let size = 0;
  const put = (x: number, y: number, dx: number, dy: number, l: 0 | 1, p: number, a: number) => {
    X.push(x);
    Y.push(y);
    DX.push(dx);
    DY.push(dy);
    link.push(l);
    part.push(p);
    after.push(a);
  };
  parts.forEach(({ box: [x0, y0, x1, y1], ways }, pi) => {
    const partEnds: number[] = [];
    ways.forEach((way, wi) => {
      let prevEnd = -1;
      for (const path of way) {
        const abs = path.map(([x, y]): P2 => [x0 + (x1 - x0) * x, y0 + (y1 - y0) * y]);
        const { p } = resample(abs, MODEL_STEP);
        put(p[0][0], p[0][1], 0, 0, 1, pi, prevEnd);
        for (let i = 0; i < p.length; i++) {
          const a = p[Math.max(0, i - 1)];
          const b = p[Math.min(p.length - 1, i + 1)];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          put(p[i][0], p[i][1], (b[0] - a[0]) / l, (b[1] - a[1]) / l, 0, pi, i === 0 ? prevEnd : -2);
        }
        prevEnd = X.length - 1;
        if (wi === 0) size += p.length;
      }
      partEnds.push(prevEnd);
    });
    ends.push(partEnds);
  });
  return { x: Float64Array.from(X), y: Float64Array.from(Y), dx: Float64Array.from(DX), dy: Float64Array.from(DY), link: Uint8Array.from(link), part: Int32Array.from(part), after: Int32Array.from(after), ends, n: X.length, size };
}

/** 글자 상자로 맞추기: 가로·세로를 따로 0~1로 (한쪽이 아주 얇으면 그쪽은 덜 늘린다) */
const THIN = 0.45;
function fitOf(b: Box) {
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const sx = Math.max(w, h * THIN, 1e-6);
  const sy = Math.max(h, w * THIN, 1e-6);
  return { cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, sx, sy };
}

// ── 맞대기 ──

/** 방향이 어긋난 값 (반대 방향일 때) */
const DIR_COST = 0.34;
/** 잇는 곳의 점 하나 (다음 획 쪽으로 가면 이 값, 반대로 가면 LINK_BACK을 더함) */
const LINK_COST = 0.17;
const LINK_BACK = 0.14;
/** 뼈대로는 한 획인데 펜을 뗐다 */
const LIFT_COST = 0.55;
/** 뼈대로는 두 획인데 떼지 않고 바로 넘어갔다 */
const JOIN_COST = 0.12;

const enum From {
  Start,
  Stay,
  Diag,
  Up,
  ExitDiag,
  ExitUp,
  Link,
}

interface Run {
  total: number;
  /** 점마다 어느 마디에 맞닿았나 (trace일 때) */
  node: Int32Array | null;
}

let D = new Float64Array(0);
let F = new Uint8Array(0);
let E = new Float64Array(0);
let EA = new Int32Array(0);

function run(ink: Ink, a: number, b: number, fit: ReturnType<typeof fitOf>, m: Model, trace: boolean): Run {
  const N = b - a;
  const M = m.n;
  if (D.length < M * N) {
    D = new Float64Array(M * N * 2);
    F = new Uint8Array(M * N * 2);
  }
  const P = m.ends.length;
  if (E.length < P * N) {
    E = new Float64Array(P * N * 2);
    EA = new Int32Array(P * N * 2);
  }
  const ux = new Float64Array(N);
  const uy = new Float64Array(N);
  const udx = new Float64Array(N);
  const udy = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    ux[i] = (ink.x[a + i] - fit.cx) / fit.sx + 0.5;
    uy[i] = (ink.y[a + i] - fit.cy) / fit.sy + 0.5;
    // 방향도 글자 상자의 비율로
    const dx = ink.dx[a + i] / fit.sx;
    const dy = ink.dy[a + i] / fit.sy;
    const l = Math.hypot(dx, dy) || 1;
    udx[i] = dx / l;
    udy[i] = dy / l;
  }
  let part = -1;
  for (let n = 0; n < M; n++) {
    if (m.part[n] !== part) {
      // 앞 자모가 끝났다: 획순들 가운데 가장 나은 끝
      if (part >= 0) closePart(part);
      part = m.part[n];
    }
    const row = n * N;
    const isLink = m.link[n] === 1;
    const af = m.after[n];
    const X = m.x[n];
    const Y = m.y[n];
    for (let i = 0; i < N; i++) {
      const lift = i > 0 && ink.start[a + i] === 1;
      const px = X - ux[i];
      const py = Y - uy[i];
      let c: number;
      if (isLink) {
        const l = Math.hypot(px, py) || 1;
        c = LINK_COST + (LINK_BACK * (1 - (udx[i] * px + udy[i] * py) / l)) / 2;
      } else c = Math.hypot(px, py) + (DIR_COST * (1 - (udx[i] * m.dx[n] + udy[i] * m.dy[n]))) / 2;
      let best = Infinity;
      let from: From = From.Start;
      if (i > 0) {
        const v = D[row + i - 1] + (lift ? LIFT_COST : 0);
        if (v < best) {
          best = v;
          from = From.Stay;
        }
      }
      if (af === -2) {
        // 획 안
        const pr = row - N;
        if (i > 0) {
          const v = D[pr + i - 1] + (lift ? LIFT_COST : 0);
          if (v < best) {
            best = v;
            from = From.Diag;
          }
        }
        if (D[pr + i] < best) {
          best = D[pr + i];
          from = From.Up;
        }
      } else {
        // 획의 시작: 앞 획(또는 앞 자모)의 끝에서
        const first = af === -1 && part === 0;
        if (first) {
          if (i === 0 && 0 < best) {
            best = 0;
            from = From.Start;
          }
        } else {
          if (i > 0) {
            const v = (af === -1 ? E[(part - 1) * N + i - 1] : D[af * N + i - 1]) + (lift || isLink ? 0 : JOIN_COST);
            if (v < best) {
              best = v;
              from = From.ExitDiag;
            }
          }
          if (!isLink) {
            const v = (af === -1 ? E[(part - 1) * N + i] : D[af * N + i]) + JOIN_COST;
            if (v < best) {
              best = v;
              from = From.ExitUp;
            }
          }
        }
        if (!isLink && i > 0) {
          // 잇는 곳을 지나 (획의 첫 마디 바로 앞이 잇는 마디)
          const v = D[row - N + i - 1];
          if (v < best) {
            best = v;
            from = From.Link;
          }
        }
      }
      D[row + i] = best + c;
      F[row + i] = from;
    }
  }
  closePart(part);
  const total = E[part * N + N - 1];
  if (!trace) return { total, node: null };

  const node = new Int32Array(N).fill(-1);
  let i = N - 1;
  let n = EA[part * N + i];
  for (let guard = 0; guard < M * N + 5; guard++) {
    // 한 점이 여러 마디를 지나면 나중 마디(먼저 적은 것)를 둔다
    if (node[i] < 0) node[i] = n;
    const f = F[n * N + i];
    if (f === From.Start) break;
    const af = m.after[n];
    if (f === From.Stay) i--;
    else if (f === From.Diag) {
      n--;
      i--;
    } else if (f === From.Up) n--;
    else if (f === From.Link) {
      n--;
      i--;
    } else {
      if (f === From.ExitDiag) i--;
      n = af === -1 ? EA[(m.part[n] - 1) * N + i] : af;
    }
  }
  return { total, node };

  function closePart(p: number) {
    for (let i = 0; i < N; i++) {
      let v = Infinity;
      let who = -1;
      for (const e of m.ends[p]) {
        const d = D[e * N + i];
        if (d < v) {
          v = d;
          who = e;
        }
      }
      E[p * N + i] = v;
      EA[p * N + i] = who;
    }
  }
}

// ── 문장 ──

/** 빼먹은 글자·넣지 않는 획의 값 (뼈대·획의 마디 수에 곱함) */
const MISS_COST = 0.42;
const EXTRA_COST = 0.36;
/** 획의 처음·끝에서 이만큼(글자 크기의 1/14짜리 점 수)보다 짧은 다른 자모 부스러기는 붙인다 */
const SCRAP = 4;
/** 획이 보통보다 이만큼까지 더 많아도 본다 (끊어 쓴 획) */
const MORE_STROKES = 2;
/** 글자 하나의 폭은 어림한 글자 크기의 이 배까지 */
const MAX_WIDE = 2.1;

interface Glyph {
  ch: number;
  char: string;
  parts: ReturnType<typeof glyphParts>;
  model: Model | null;
  maxStrokes: number;
  /** 앞에 띄어쓰기가 있다 */
  space: boolean;
}

const DOTS = ",.·'’";

function glyphsOf(text: string): Glyph[] {
  const out: Glyph[] = [];
  let space = false;
  [...text].forEach((char, ch) => {
    if (char === " ") {
      space = true;
      return;
    }
    const parts = glyphParts(char);
    if (parts.length) out.push({ ch, char, parts, model: buildModel(parts), maxStrokes: parts.reduce((a, p) => a + partStrokes(p)[1], 0), space });
    else if (DOTS.includes(char)) out.push({ ch, char, parts, model: null, maxStrokes: 1, space });
    space = false;
  });
  return out;
}

/** 문장을 따라 쓴 획들을 글자·자모로 가른다. strokes: 쓴 차례대로, 화면 px */
export function matchText(text: string, strokes: readonly (readonly P2[])[]): TextMatch {
  const glyphs = glyphsOf(text);
  const S = strokes.length;
  if (!glyphs.length || !S) return { glyphs: [], extra: strokes.map((_, i) => i) };
  const boxes = strokes.map((s) => boxOf(s));
  const all = boxes.reduce(join);
  // 글자 크기 어림: 한 줄이면 높이, 여러 줄이면 넓이로
  const letters = glyphs.filter((g) => g.model).length || 1;
  const size = Math.max(6, Math.min(all.y1 - all.y0, Math.sqrt(((all.x1 - all.x0) * (all.y1 - all.y0)) / letters) * 1.25));
  const step = size / 14;
  const inks = strokes.map((s, i) => ({ ...resample(s, step), stroke: i }));
  const ink = inkOf(inks);
  const at = [0];
  for (const q of inks) at.push(at[at.length - 1] + q.p.length);

  const G = glyphs.length;
  const W = S + 1;
  const cost = new Float64Array((G + 1) * W).fill(Infinity);
  /** 어떻게 왔나: 이 글자가 쓴 획 수 (0 = 빼먹음, -1 = 획 하나를 넣지 않음) */
  const how = new Int32Array((G + 1) * W).fill(-9);
  cost[0] = 0;
  const spans = new Map<number, { total: number; ok: boolean }>();
  const spanCost = (g: number, j: number, k: number): number => {
    const key = (g * W + j) * 32 + k;
    let r = spans.get(key);
    if (!r) {
      let b = boxes[j];
      for (let s = j + 1; s < j + k; s++) b = join(b, boxes[s]);
      const wide = b.x1 - b.x0;
      const tall = b.y1 - b.y0;
      const G0 = glyphs[g];
      if (!G0.model) {
        const big = Math.max(wide, tall) / size;
        r = { total: big > 0.5 ? Infinity : (0.1 + big) * 6, ok: true };
      } else if (wide > size * MAX_WIDE || tall > size * MAX_WIDE) r = { total: Infinity, ok: false };
      else r = { total: run(ink, at[j], at[j + k], fitOf(b), G0.model, false).total, ok: true };
      spans.set(key, r);
    }
    return r.total;
  };
  /** 앞 획들과의 사이: 띄어쓰기가 아닌데 멀거나, 앞 글자 위에 겹쳐 쓴 것 */
  const gapCost = (g: number, j: number, k: number): number => {
    if (!j) return 0;
    const near = boxes[j - 1];
    let prev = near;
    // 앞 획 몇 개 — 줄이 바뀌기 전의 획은 빼고
    for (let s = Math.max(0, j - 3); s < j - 1; s++) {
      const q = boxes[s];
      if (q.x0 < near.x1 + size && q.x1 > near.x0 - size * 1.5 && q.y0 < near.y1 + size && q.y1 > near.y0 - size) prev = join(prev, q);
    }
    let b = boxes[j];
    for (let s = j + 1; s < j + k; s++) b = join(b, boxes[s]);
    const gap = (b.x0 - prev.x1) / size;
    // 줄이 바뀌었다
    if (b.y0 > prev.y1 - size * 0.2 && b.x1 < prev.x0 + size) return 0;
    let c = 0;
    if (gap < -0.35) c += (-0.35 - gap) * 4;
    if (!glyphs[g].space && gap > 0.6) c += Math.min(3, (gap - 0.6) * 3);
    if (glyphs[g].space && gap < 0.1) c += 0.6;
    return c;
  };
  for (let g = 0; g <= G; g++) {
    const row = g * W;
    let best = Infinity;
    for (let j = 0; j <= S; j++) {
      const c = cost[row + j];
      if (c < best) best = c;
      // 획 하나를 넣지 않는다
      if (j < S && c < Infinity) {
        const v = c + 0.8 + (at[j + 1] - at[j]) * EXTRA_COST;
        if (v < cost[row + j + 1]) {
          cost[row + j + 1] = v;
          how[row + j + 1] = -1;
        }
      }
    }
    if (g === G) break;
    const gl = glyphs[g];
    const miss = gl.model ? 1.5 + gl.model.size * MISS_COST : 0.7;
    const kMax = gl.maxStrokes + (gl.model ? MORE_STROKES : 0);
    for (let j = 0; j <= S; j++) {
      const c = cost[row + j];
      if (!(c < Infinity) || c > best + 26) continue;
      if (c + miss < cost[row + W + j]) {
        cost[row + W + j] = c + miss;
        how[row + W + j] = 0;
      }
      for (let k = 1; k <= kMax && j + k <= S; k++) {
        const v = c + spanCost(g, j, k) + gapCost(g, j, k);
        if (v < cost[row + W + j + k]) {
          cost[row + W + j + k] = v;
          how[row + W + j + k] = k;
        }
      }
    }
  }

  const out: GlyphInk[] = [];
  const extra: number[] = [];
  let g = G;
  let j = S;
  while (g > 0 || j > 0) {
    const k = how[g * W + j];
    if (k === -1) extra.push(--j);
    else if (k === 0) g--;
    else if (k > 0) {
      g--;
      j -= k;
      const gl = glyphs[g];
      if (gl.model) out.push(cutGlyph(gl, j, k));
    } else break;
  }
  return { glyphs: out.reverse(), extra: extra.reverse() };

  /** 글자 하나를 자모로: 맞댄 자리에 뼈대를 다시 놓고 두 번 더 */
  function cutGlyph(gl: Glyph, first: number, count: number): GlyphInk {
    const a = at[first];
    const b = at[first + count];
    let box = boxes[first];
    for (let s = first + 1; s < first + count; s++) box = join(box, boxes[s]);
    const fit = fitOf(box);
    let model = gl.model!;
    let r = run(ink, a, b, fit, model, true);
    for (let round = 0; round < 2; round++) {
      const placed = gl.parts.map((p, pi) => ({ ways: p.ways, box: placeOf(p, pi, r.node!, model) }));
      const next = buildModel(placed);
      const again = run(ink, a, b, fit, next, true);
      if (again.total > r.total) break;
      model = next;
      r = again;
    }
    const node = r.node!;
    const parts = gl.parts.map((p, pi): JamoInk => ({ ch: gl.ch, part: pi, jamo: p.jamo, role: p.role, pieces: [] }));
    // 잇는 곳은 반으로 나눠 앞뒤 자모에 준다
    const owner = Array.from(node, (n) => model.part[n]);
    for (let i = 0; i < owner.length; ) {
      if (model.link[node[i]] !== 1) {
        i++;
        continue;
      }
      let e = i;
      while (e < owner.length && node[e] === node[i]) e++;
      if (i > 0 && !ink.start[a + i] && owner[i - 1] !== owner[i]) for (let q = i; q < i + Math.floor((e - i) / 2); q++) owner[q] = owner[i - 1];
      i = e;
    }
    snapToLifts(owner, a);
    for (let i = 0; i < owner.length; ) {
      const s = ink.stroke[a + i];
      let e = i;
      while (e + 1 < owner.length && owner[e + 1] === owner[i] && ink.stroke[a + e + 1] === s) e++;
      const from = i > 0 && ink.stroke[a + i - 1] === s ? ink.src[a + i] : 0;
      const to = e + 1 < owner.length && ink.stroke[a + e + 1] === s ? ink.src[a + e + 1] : strokes[s].length - 1;
      parts[owner[i]].pieces.push({ stroke: s, from, to: Math.max(from, to) });
      i = e + 1;
    }
    return { ch: gl.ch, char: gl.char, first, count, cost: r.total / Math.max(b - a, model.size), parts };

    /** 자모가 바뀌는 곳이 획의 시작·끝 바로 옆이면 펜을 뗀 곳으로 옮긴다 (짧은 부스러기는 그 획의 나머지에 붙인다) */
    function snapToLifts(own: number[], from: number) {
      for (let i = 0; i < own.length; ) {
        let e = i + 1;
        while (e < own.length && !ink.start[from + e]) e++;
        const runs: [number, number][] = [];
        for (let q = i; q < e; q++) if (q === i || own[q] !== own[q - 1]) runs.push([q, 0]);
        runs.forEach((r, k) => (r[1] = k + 1 < runs.length ? runs[k + 1][0] : e));
        if (runs.length > 1) {
          const [h0, h1] = runs[0];
          const [t0, t1] = runs[runs.length - 1];
          // 그 자모가 이 부스러기뿐이면(다른 획이 없으면) 정말 이어 쓴 것이라 그대로 둔다
          const only = (p: number, x0: number, x1: number) => !own.some((o, q) => o === p && (q < x0 || q >= x1));
          if (h1 - h0 <= SCRAP && !only(own[h0], h0, h1)) own.fill(own[h1], h0, h1);
          if (t1 - t0 <= SCRAP && !only(own[t0], t0, t1)) own.fill(own[t0 - 1], t0, t1);
        }
        i = e;
      }
    }

    /** 맞댄 점들이 놓인 자리로 자모 상자를 옮긴다 (얇은 쪽은 본 비율을 남긴다) */
    function placeOf(p: Glyph["parts"][number], pi: number, nodes: Int32Array, m: Model): number[] {
      const b0 = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      let cnt = 0;
      for (let i = 0; i < nodes.length; i++) {
        if (m.part[nodes[i]] !== pi || m.link[nodes[i]] === 1) continue;
        const x = (ink.x[a + i] - fit.cx) / fit.sx + 0.5;
        const y = (ink.y[a + i] - fit.cy) / fit.sy + 0.5;
        b0.x0 = Math.min(b0.x0, x);
        b0.x1 = Math.max(b0.x1, x);
        b0.y0 = Math.min(b0.y0, y);
        b0.y1 = Math.max(b0.y1, y);
        cnt++;
      }
      if (cnt < 2) return p.box;
      // 뼈대가 상자를 다 채우지 않는 자모(ㅡ·ㅣ·ㅏ)는 채우는 만큼으로 되돌려 놓는다
      let u0 = 1;
      let u1 = 0;
      let w0 = 1;
      let w1 = 0;
      for (const path of p.ways[0])
        for (const [x, y] of path) {
          u0 = Math.min(u0, x);
          u1 = Math.max(u1, x);
          w0 = Math.min(w0, y);
          w1 = Math.max(w1, y);
        }
      const span = (lo: number, hi: number, f0: number, f1: number): [number, number] => {
        if (f1 - f0 < 0.2) {
          const mid = (lo + hi) / 2;
          return [mid - f0 * 0.2, mid + (1 - f0) * 0.2];
        }
        const k = (hi - lo) / (f1 - f0);
        return [lo - f0 * k, hi + (1 - f1) * k];
      };
      const [x0, x1] = span(b0.x0, b0.x1, u0, u1);
      const [y0, y1] = span(b0.y0, b0.y1, w0, w1);
      return [x0, y0, x1, y1];
    }
  }
}
