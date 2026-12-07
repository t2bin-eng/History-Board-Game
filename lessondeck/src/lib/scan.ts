// 문서 스캔 (v0.70, SPEC 6장 "문서 스캔"): 카메라로 찍은 종이를 찾아(네 모서리) 반듯하게 펴고, 그림자를 걷어 문서처럼.
// 화면·캔버스와 무관한 계산만 둔다 (픽셀은 RGBA 배열) — 단위 시험에서 그대로 쓴다.

export interface Pt {
  x: number;
  y: number;
}

/** 네 모서리: 왼쪽 위 · 오른쪽 위 · 오른쪽 아래 · 왼쪽 아래 */
export type Quad = [Pt, Pt, Pt, Pt];

/** RGBA 픽셀 (ImageData와 같은 모양) */
export interface Raster {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** 스캔 보정: 원본 색 · 문서(그림자를 걷고 종이를 하얗게, 색은 남김) · 흑백 문서 */
export type ScanMode = "color" | "doc" | "gray";

/** 찾지 못했을 때·처음부터 고를 때의 모서리 (가장자리 5% 안쪽) */
export function defaultQuad(inset = 0.05): Quad {
  return [
    { x: inset, y: inset },
    { x: 1 - inset, y: inset },
    { x: 1 - inset, y: 1 - inset },
    { x: inset, y: 1 - inset },
  ];
}

export function fullQuad(): Quad {
  return defaultQuad(0);
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** 넓이 (꼭짓점 순서대로, 부호 없이) */
export function quadArea(q: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i];
    const b = q[(i + 1) % q.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** 볼록한 사각형인가 (꼬이거나 오목하면 펼 수 없다) */
export function quadValid(q: Quad, minArea = 0.01): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
    if (Math.abs(c) < 1e-9) return false;
    const s = Math.sign(c);
    if (sign && s !== sign) return false;
    sign = s;
  }
  return quadArea(q) >= minArea;
}

/** 네 점을 왼쪽 위부터 시계 방향으로 (화면 좌표: y가 아래로) */
export function orderQuad(pts: readonly Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const byAngle = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  // 각이 커지는 순서 = 화면에서 시계 방향. 왼쪽 위(x+y가 가장 작은 것)부터
  let start = 0;
  for (let i = 1; i < 4; i++) if (byAngle[i].x + byAngle[i].y < byAngle[start].x + byAngle[start].y) start = i;
  return [0, 1, 2, 3].map((k) => byAngle[(start + k) % 4]) as Quad;
}

function grayOf(r: Raster): Float32Array {
  const n = r.width * r.height;
  const g = new Float32Array(n);
  const d = r.data;
  for (let i = 0; i < n; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return g;
}

/** 3×3 평균 (가장자리는 있는 것만) */
function blur3(src: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          s += src[yy * w + xx];
          n++;
        }
      }
      out[y * w + x] = s / n;
    }
  return out;
}

/** 오츠 문턱값: 밝은 것(종이)과 어두운 것(바탕)을 가장 잘 나누는 밝기 */
export function otsu(values: ArrayLike<number>): number {
  const hist = new Array<number>(256).fill(0);
  for (let i = 0; i < values.length; i++) hist[Math.max(0, Math.min(255, Math.round(values[i])))]++;
  const total = values.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let bestT = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      bestT = t;
    }
  }
  return bestT;
}

/** 볼록 껍질 (앤드루 단조 사슬) */
function hull(pts: Pt[]): Pt[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** 껍질에 가장 잘 맞는 네 모서리: 가장 먼 두 점(대각선) + 그 선에서 양쪽으로 가장 먼 점 — 어느 방향으로 돌아가 있어도 */
function cornersOf(h: Pt[]): Pt[] | null {
  if (h.length < 4) return null;
  let a = 0;
  let c = 0;
  let far = -1;
  for (let i = 0; i < h.length; i++)
    for (let j = i + 1; j < h.length; j++) {
      const d = dist(h[i], h[j]);
      if (d > far) {
        far = d;
        a = i;
        c = j;
      }
    }
  let b = -1;
  let d = -1;
  let maxL = 0;
  let maxR = 0;
  for (let i = 0; i < h.length; i++) {
    const s = cross(h[a], h[c], h[i]);
    if (s > maxL) {
      maxL = s;
      b = i;
    } else if (-s > maxR) {
      maxR = -s;
      d = i;
    }
  }
  if (b < 0 || d < 0) return null;
  return [h[a], h[b], h[c], h[d]];
}

/**
 * 사진에서 종이 찾기: 밝기를 오츠 문턱값으로 나눠 가장 큰 밝은 덩어리를 종이로 보고, 그 볼록 껍질의 네 모서리.
 * 작은 그림(긴 변 200~400px)에 쓴다. 돌려주는 좌표는 그림 크기 대비 0~1. 종이가 너무 작거나(15% 미만) 그림을 거의 다 채우면(97% 넘음) null
 */
export function detectDocument(r: Raster): Quad | null {
  const { width: w, height: h } = r;
  if (w < 8 || h < 8) return null;
  const g = blur3(grayOf(r), w, h);
  const t = otsu(g);
  const bright = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) bright[i] = g[i] > t ? 1 : 0;
  // 가장 큰 밝은 덩어리 (4방향 이웃)
  const label = new Int32Array(w * h).fill(-1);
  const stack: number[] = [];
  let bestId = -1;
  let bestSize = 0;
  let id = 0;
  for (let start = 0; start < bright.length; start++) {
    if (!bright[start] || label[start] >= 0) continue;
    let size = 0;
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const k = stack.pop()!;
      size++;
      const x = k % w;
      const y = (k - x) / w;
      const near = [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, y > 0 ? k - w : -1, y < h - 1 ? k + w : -1];
      for (const n of near)
        if (n >= 0 && bright[n] && label[n] < 0) {
          label[n] = id;
          stack.push(n);
        }
    }
    if (size > bestSize) {
      bestSize = size;
      bestId = id;
    }
    id++;
  }
  const frac = bestSize / (w * h);
  if (bestId < 0 || frac < 0.15 || frac > 0.97) return null;
  // 덩어리의 가장자리 점들 (줄마다 왼쪽·오른쪽 끝, 칸마다 위·아래 끝)만 모아 껍질을 구한다
  const edge: Pt[] = [];
  for (let y = 0; y < h; y++) {
    let lo = -1;
    let hi = -1;
    for (let x = 0; x < w; x++)
      if (label[y * w + x] === bestId) {
        if (lo < 0) lo = x;
        hi = x;
      }
    if (lo >= 0) edge.push({ x: lo, y: y + 0.5 }, { x: hi + 1, y: y + 0.5 });
  }
  for (let x = 0; x < w; x++) {
    let lo = -1;
    let hi = -1;
    for (let y = 0; y < h; y++)
      if (label[y * w + x] === bestId) {
        if (lo < 0) lo = y;
        hi = y;
      }
    if (lo >= 0) edge.push({ x: x + 0.5, y: lo }, { x: x + 0.5, y: hi + 1 });
  }
  const corners = cornersOf(hull(edge));
  if (!corners) return null;
  // 흐리게 한 만큼 밝은 쪽이 1px쯤 번지므로, 가운데 쪽으로 1.5px 당겨 바탕(책상)이 테두리에 묻지 않게
  const mx = corners.reduce((s, p) => s + p.x, 0) / 4;
  const my = corners.reduce((s, p) => s + p.y, 0) / 4;
  const pulled = corners.map((p) => {
    const d = Math.hypot(mx - p.x, my - p.y) || 1;
    return { x: p.x + ((mx - p.x) / d) * 1.5, y: p.y + ((my - p.y) / d) * 1.5 };
  });
  const q = orderQuad(pulled.map((p) => ({ x: p.x / w, y: p.y / h })));
  // 껍질 넓이의 대부분을 덮어야 사각형 종이로 본다 (둥근 것·흩어진 것은 아님)
  if (!quadValid(q, 0.12)) return null;
  return q;
}

/** 8개 미지수 연립방정식 (가우스 소거). 풀 수 없으면 null */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    if (Math.abs(m[piv][col]) < 1e-12) return null;
    [m[col], m[piv]] = [m[piv], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      if (!f) continue;
      for (let k = col; k <= n; k++) m[r][k] -= f * m[col][k];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** from의 네 점을 to의 네 점으로 보내는 원근 변환 (3×3, 마지막 1). 못 만들면 null */
export function homography(from: readonly Pt[], to: readonly Pt[]): number[] | null {
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i];
    const { x: u, y: v } = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solve(a, b);
  return h ? [...h, 1] : null;
}

export function applyH(h: readonly number[], p: Pt): Pt {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/**
 * 편 문서의 크기 (px): 마주 보는 두 변 중 긴 쪽을 가로·세로로, 긴 변이 maxLong을 넘지 않게.
 * quad는 원본 그림의 px 좌표
 */
export function warpSize(quad: Quad, maxLong: number): { width: number; height: number } {
  const w = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2]));
  const h = Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]));
  const k = Math.min(1, maxLong / Math.max(w, h, 1));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** 원본의 네 모서리(px)를 width×height 직사각형으로 반듯하게 편다 (이웃 네 픽셀을 섞어) */
export function warpPerspective(src: Raster, quad: Quad, width: number, height: number): Raster {
  const out = new Uint8ClampedArray(width * height * 4);
  const h = homography(
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
    quad,
  );
  if (!h) return { data: out, width, height };
  const { data: s, width: sw, height: sh } = src;
  for (let y = 0; y < height; y++) {
    const py = y + 0.5;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5;
      const w = h[6] * px + h[7] * py + h[8];
      // 픽셀 가운데 기준 → 원본 픽셀 자리
      const sx = Math.min(sw - 1, Math.max(0, (h[0] * px + h[1] * py + h[2]) / w - 0.5));
      const sy = Math.min(sh - 1, Math.max(0, (h[3] * px + h[4] * py + h[5]) / w - 0.5));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(sw - 1, x0 + 1);
      const y1 = Math.min(sh - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = s[i00 + c] + (s[i10 + c] - s[i00 + c]) * fx;
        const bot = s[i01 + c] + (s[i11 + c] - s[i01 + c]) * fx;
        out[o + c] = top + (bot - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height };
}

/**
 * 종이 밝기 (그림자·조명 얼룩): 칸마다 가장 밝은 쪽(글자는 어두우므로 종이)을 재고 부드럽게 이어 픽셀마다.
 * 칸 크기는 짧은 변의 1/24 (8px 이상)
 */
function paperLevel(lum: Float32Array, w: number, h: number): Float32Array {
  const cell = Math.max(8, Math.round(Math.min(w, h) / 24));
  const gw = Math.ceil(w / cell);
  const gh = Math.ceil(h / cell);
  let grid: Float32Array = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      // 칸 안 밝기의 위쪽 10% 평균 (점 몇 개의 반짝임에 흔들리지 않게)
      const vals: number[] = [];
      for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y += 2) for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x += 2) vals.push(lum[y * w + x]);
      vals.sort((a, b) => b - a);
      const k = Math.max(1, Math.round(vals.length * 0.1));
      let s = 0;
      for (let i = 0; i < k; i++) s += vals[i];
      grid[gy * gw + gx] = s / k;
    }
  for (let pass = 0; pass < 2; pass++) grid = blur3(grid, gw, gh);
  // 칸 가운데 사이를 이어 픽셀마다
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(gh - 1, Math.max(0, (y + 0.5) / cell - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(gw - 1, Math.max(0, (x + 0.5) / cell - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const tx = fx - x0;
      const top = grid[y0 * gw + x0] + (grid[y0 * gw + x1] - grid[y0 * gw + x0]) * tx;
      const bot = grid[y1 * gw + x0] + (grid[y1 * gw + x1] - grid[y1 * gw + x0]) * tx;
      out[y * w + x] = top + (bot - top) * ty;
    }
  }
  return out;
}

/** 종이를 이 밝기로 맞춘다 */
const PAPER = 248;

/**
 * 스캔 보정 (제자리에서 바꾼다): 문서 — 종이 밝기로 나눠 그림자를 걷고 종이를 하얗게(색은 그대로 비율로),
 * 흑백 — 같은 뒤 회색으로 바꾸고 글자를 진하게. 원본 색은 그대로
 */
export function enhance(r: Raster, mode: ScanMode): Raster {
  if (mode === "color") return r;
  const { data: d, width: w, height: h } = r;
  const lum = grayOf(r);
  const paper = paperLevel(lum, w, h);
  for (let i = 0; i < w * h; i++) {
    const gain = PAPER / Math.max(48, paper[i]);
    const o = i * 4;
    if (mode === "doc") {
      for (let c = 0; c < 3; c++) {
        // 종이 쪽(밝은 쪽)은 하얗게 날리고, 어두운 쪽(글자)은 조금 더 진하게
        const v = d[o + c] * gain;
        d[o + c] = v >= 236 ? 255 : Math.max(0, (v - 12) * (255 / 224));
      }
    } else {
      const v = lum[i] * gain;
      const g = v >= 228 ? 255 : Math.max(0, Math.min(255, ((v - 70) * 255) / 158));
      d[o] = d[o + 1] = d[o + 2] = g;
    }
  }
  return r;
}

/** 시계 방향으로 90° 돌린 새 그림 */
export function rotate90(r: Raster): Raster {
  const { data: s, width: w, height: h } = r;
  const out = new Uint8ClampedArray(w * h * 4);
  // 원본 (x, y) → 새 그림 (h - 1 - y, x), 새 가로 = h
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const si = (y * w + x) * 4;
      const di = (x * h + (h - 1 - y)) * 4;
      out[di] = s[si];
      out[di + 1] = s[si + 1];
      out[di + 2] = s[si + 2];
      out[di + 3] = s[si + 3];
    }
  return { data: out, width: h, height: w };
}

/** 모서리(0~1)를 그림 px로 */
export function toPixels(q: Quad, width: number, height: number): Quad {
  return q.map((p) => ({ x: p.x * width, y: p.y * height })) as Quad;
}

/** 모서리 하나를 옮긴 뒤에도 펼 수 있는지 (볼록·넓이) — 아니면 옮기지 않는다 */
export function moveCorner(q: Quad, i: number, p: Pt): Quad {
  const next = q.map((c, k) => (k === i ? { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) } : c)) as Quad;
  return quadValid(next, 0.005) ? next : q;
}
