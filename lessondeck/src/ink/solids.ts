// 입체 도형 (v0.80, SPEC 5장 "입체 도형"): w×h 상자에 꽉 차는 겨냥도의 보이는 선(front)·가려진 선(back).
// 다면체는 꼭짓점만 적고 면은 볼록 껍질로 찾는다. 투영한 면의 도는 방향으로 앞·뒤를 가려, 두 면이 모두 뒤쪽인 모서리만 가려진 선이다
// — 상자를 어떻게 늘여도 어느 모서리가 가려지는지는 그대로다.

type P = [number, number];
type V = [number, number, number];

export type SolidKind =
  | "cube"
  | "cuboid"
  | "prism3"
  | "prism5"
  | "prism6"
  | "cylinder"
  | "pyramid3"
  | "pyramid4"
  | "pyramid5"
  | "pyramid6"
  | "cone"
  | "frustum3"
  | "frustum4"
  | "conefrustum"
  | "sphere"
  | "hemisphere"
  | "tetra"
  | "octa"
  | "dodeca"
  | "icosa";

export const SOLID_KINDS: { kind: SolidKind; label: string }[] = [
  { kind: "cube", label: "정육면체" },
  { kind: "cuboid", label: "직육면체" },
  { kind: "prism3", label: "삼각기둥" },
  { kind: "prism5", label: "오각기둥" },
  { kind: "prism6", label: "육각기둥" },
  { kind: "cylinder", label: "원기둥" },
  { kind: "pyramid3", label: "삼각뿔" },
  { kind: "pyramid4", label: "사각뿔" },
  { kind: "pyramid5", label: "오각뿔" },
  { kind: "pyramid6", label: "육각뿔" },
  { kind: "cone", label: "원뿔" },
  { kind: "frustum3", label: "삼각뿔대" },
  { kind: "frustum4", label: "사각뿔대" },
  { kind: "conefrustum", label: "원뿔대" },
  { kind: "sphere", label: "구" },
  { kind: "hemisphere", label: "반구" },
  { kind: "tetra", label: "정사면체" },
  { kind: "octa", label: "정팔면체" },
  { kind: "dodeca", label: "정십이면체" },
  { kind: "icosa", label: "정이십면체" },
];

export interface SolidLines {
  front: P[][];
  back: P[][];
}

/** 밑면(원·다각형)이 눕혀진 정도: 세로 ÷ 가로 */
const TILT = 0.34;
/** 뿔대 윗면 ÷ 밑면 */
const TOP = 0.55;

// ── 다면체 ──

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 볼록 다면체의 면들: 꼭짓점 번호를 바깥에서 볼 때 시계 반대 방향으로 */
export function hullFaces(verts: V[]): number[][] {
  const seen = new Set<string>();
  const faces: number[][] = [];
  const n = verts.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        let normal = cross(sub(verts[j], verts[i]), sub(verts[k], verts[i]));
        const len = Math.hypot(...normal);
        if (len < 1e-9) continue;
        normal = normal.map((x) => x / len) as V;
        const side = verts.map((v) => dot(sub(v, verts[i]), normal));
        const above = side.some((d) => d > 1e-6);
        if (above && side.some((d) => d < -1e-6)) continue;
        if (above) normal = normal.map((x) => -x) as V;
        const on = side.flatMap((d, idx) => (Math.abs(d) <= 1e-6 ? [idx] : []));
        const key = on.join();
        if (seen.has(key)) continue;
        seen.add(key);
        // 면의 가운데를 축으로 돌아가는 차례
        const c = on.reduce<V>((a, idx) => [a[0] + verts[idx][0] / on.length, a[1] + verts[idx][1] / on.length, a[2] + verts[idx][2] / on.length], [0, 0, 0]);
        const u = sub(verts[on[0]], c);
        const v = cross(normal, u);
        const angle = (idx: number) => Math.atan2(dot(sub(verts[idx], c), v), dot(sub(verts[idx], c), u));
        faces.push([...on].sort((a, b) => angle(a) - angle(b)));
      }
  return faces;
}

interface Mesh {
  verts: V[];
  faces: number[][];
  /** [꼭짓점, 꼭짓점, 맞닿은 면들] */
  edges: [number, number, number[]][];
}

function mesh(verts: V[]): Mesh {
  const faces = hullFaces(verts);
  const edges = new Map<string, [number, number, number[]]>();
  faces.forEach((f, fi) =>
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const e = edges.get(key);
      if (e) e[2].push(fi);
      else edges.set(key, [Math.min(a, b), Math.max(a, b), [fi]]);
    }),
  );
  return { verts, faces, edges: [...edges.values()] };
}

/** 투영한 꼭짓점 → 보이는·가려진 모서리 (화면은 y가 아래로) */
function meshLines(m: Mesh, pts: P[]): SolidLines {
  const visible = m.faces.map((f) => {
    let area = 0;
    f.forEach((a, i) => {
      const [x1, y1] = pts[a];
      const [x2, y2] = pts[f[(i + 1) % f.length]];
      area += x1 * y2 - x2 * y1;
    });
    return area < -1e-9;
  });
  const out: SolidLines = { front: [], back: [] };
  for (const [a, b, fs] of m.edges) (fs.some((f) => visible[f]) ? out.front : out.back).push([pts[a], pts[b]]);
  return out;
}

const RAD = Math.PI / 180;

/** 바로 선 기둥·뿔·뿔대의 꼭짓점: x·z는 밑면(z는 보는 쪽), y는 0 밑 ~ 1 위. top 0이면 뿔 */
function upright(n: number, first: number, top: number): V[] {
  const ring = Array.from({ length: n }, (_, i): P => {
    const t = (first + (360 / n) * i) * RAD;
    return [Math.cos(t), Math.sin(t)];
  });
  const base = ring.map(([x, z]): V => [x, 0, z]);
  return top ? [...base, ...ring.map(([x, z]): V => [x * top, 1, z * top])] : [...base, [0, 1, 0]];
}

/** 가로로 yaw, 위에서 tilt만큼 내려다본 모습 */
function turned(verts: V[], yaw: number, tilt: number): V[] {
  const [cy, sy, ct, st] = [Math.cos(yaw * RAD), Math.sin(yaw * RAD), Math.cos(tilt * RAD), Math.sin(tilt * RAD)];
  return verts.map(([x, y, z]): V => {
    const x1 = x * cy + z * sy;
    const z1 = -x * sy + z * cy;
    return [x1, y * ct - z1 * st, y * st + z1 * ct];
  });
}

const signs = [-1, 1];
const box = (w: number, h: number, d: number): V[] => signs.flatMap((x) => signs.flatMap((y) => signs.map((z): V => [(x * w) / 2, (y * h) / 2, (z * d) / 2])));
const PHI = (1 + Math.sqrt(5)) / 2;
/** (0, ±a, ±b)를 세 축으로 돌려 놓은 12점 */
const golden = (a: number, b: number): V[] => signs.flatMap((s) => signs.flatMap((t): V[] => [[0, s * a, t * b], [s * a, t * b, 0], [t * b, 0, s * a]]));

/** 앞면이 반듯한 겨냥도 (정육면체·직육면체): 뒤로 갈수록 오른쪽 위로 */
const oblique = (verts: V[]): P[] => verts.map(([x, y, z]) => [x - z * 0.38, -y + z * 0.3]);
const straight = (verts: V[]): P[] => verts.map(([x, y]) => [x, -y]);

/** 모양이 정해진 다면체: 투영한 점까지 미리 */
function fixed(verts: V[], project: (v: V[]) => P[]) {
  const m = mesh(verts);
  const pts = project(verts);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const unit = pts.map(([x, y]): P => [(x - x0) / (x1 - x0) - 0.5, (y - y0) / (y1 - y0) - 0.5]);
  return { m, unit, aspect: (y1 - y0) / (x1 - x0) };
}

const TETRA: V[] = [0, 120, 240].map((a): V => [Math.cos(a * RAD), 0, Math.sin(a * RAD)]).concat([[0, Math.SQRT2, 0]]);
const OCTA: V[] = signs.flatMap((s): V[] => [[s, 0, 0], [0, s, 0], [0, 0, s]]);

const FIXED: Partial<Record<SolidKind, ReturnType<typeof fixed>>> = {
  cube: fixed(box(1, 1, 1), oblique),
  cuboid: fixed(box(1.6, 1, 1), oblique),
  tetra: fixed(turned(TETRA, -100, 18), straight),
  octa: fixed(turned(OCTA, 24, 14), straight),
  dodeca: fixed(turned([...box(2, 2, 2), ...golden(1 / PHI, PHI)], 14, 12), straight),
  icosa: fixed(turned(golden(1, PHI), 14, 14), straight),
};

// 뿔은 옆모서리들이 겹쳐 보이지 않는 방향으로 돌려 놓는다
const UPRIGHT: Partial<Record<SolidKind, { m: Mesh; top: number }>> = {
  prism3: { m: mesh(upright(3, 100, 1)), top: 1 },
  prism5: { m: mesh(upright(5, 100, 1)), top: 1 },
  prism6: { m: mesh(upright(6, 80, 1)), top: 1 },
  pyramid3: { m: mesh(upright(3, 100, 0)), top: 0 },
  pyramid4: { m: mesh(upright(4, 72, 0)), top: 0 },
  pyramid5: { m: mesh(upright(5, 124, 0)), top: 0 },
  pyramid6: { m: mesh(upright(6, 71, 0)), top: 0 },
  frustum3: { m: mesh(upright(3, 100, TOP)), top: TOP },
  frustum4: { m: mesh(upright(4, 62, TOP)), top: TOP },
};

/** 반듯해 보이는 세로 ÷ 가로 */
export function solidAspect(kind: SolidKind): number {
  const f = FIXED[kind];
  if (f) return f.aspect;
  if (kind === "sphere") return 1;
  if (kind === "hemisphere") return 0.5 + TILT / 2;
  if (kind === "cylinder" || kind === "cone" || kind.startsWith("prism") || kind.startsWith("pyramid")) return 1.2;
  return 0.9;
}

/** 비율이 정해진 입체 (구·정육면체·정다면체): 끌어 그리거나 크기를 바꿀 때 늘어나지 않는다 */
export const isRegularSolid = (kind: SolidKind | undefined): boolean => kind === "sphere" || kind === "hemisphere" || (!!kind && kind !== "cuboid" && !!FIXED[kind]);

// ── 둥근 입체 ──

/** 타원 위의 점들: 각도는 오른쪽 0°, 아래(보는 쪽)로 + */
export function ellipseArc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): P[] {
  const n = Math.max(2, Math.ceil(Math.abs(to - from) / 5));
  return Array.from({ length: n + 1 }, (_, i): P => {
    const t = (from + ((to - from) * i) / n) * RAD;
    return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry];
  });
}

/** 원기둥·원뿔·원뿔대: 옆선은 두 타원에 함께 닿는 자리에서 */
function roundLines(w: number, h: number, top: number): SolidLines {
  const rx = w / 2;
  const ry = Math.min((w * TILT) / 2, h * 0.3);
  const by = h / 2 - ry;
  const ty = -h / 2 + ry * top;
  // 닿는 자리의 각 (밑면이 더 넓으면 옆선이 밑면의 옆보다 조금 뒤에 닿는다)
  const a = Math.asin(Math.min(1, (ry * (1 - top)) / Math.max(1e-6, by - ty))) / RAD;
  const side = (s: 1 | -1): P[] => {
    const c = Math.cos(a * RAD) * s;
    const up = -Math.sin(a * RAD);
    return [
      [c * rx * top, ty + up * ry * top],
      [c * rx, by + up * ry],
    ];
  };
  return {
    front: [...(top ? [ellipseArc(0, ty, rx * top, ry * top, 0, 360)] : []), side(-1), side(1), ellipseArc(0, by, rx, ry, -a, 180 + a)],
    back: [ellipseArc(0, by, rx, ry, 180 + a, 360 - a)],
  };
}

/** 입체의 선들 (가운데 0, w×h 상자) */
export function solidLines(kind: SolidKind, w: number, h: number): SolidLines {
  const f = FIXED[kind];
  if (f)
    return meshLines(
      f.m,
      f.unit.map(([x, y]): P => [x * w, y * h]),
    );
  const u = UPRIGHT[kind];
  if (u) {
    // 밑면의 눕힌 정도는 폭을 따라가고 (높이만 늘이면 옆면만 길어진다) 상자에 딱 맞춘다
    const xs = u.m.verts.map((v) => v[0]);
    const x0 = Math.min(...xs);
    const kx = w / (Math.max(...xs) - x0);
    const kz = Math.min(kx * TILT, h * 0.25);
    const zs = u.m.verts.filter((v) => v[1] === 0).map((v) => v[2]);
    const by = h / 2 - Math.max(...zs) * kz;
    const ty = -h / 2 - Math.min(...zs) * u.top * kz;
    return meshLines(
      u.m,
      u.m.verts.map(([x, y, z]): P => [(x - x0) * kx - w / 2, by + (ty - by) * y + z * kz]),
    );
  }
  if (kind === "sphere")
    return {
      front: [ellipseArc(0, 0, w / 2, h / 2, 0, 360), ellipseArc(0, 0, w / 2, (h * TILT) / 2, 0, 180)],
      back: [ellipseArc(0, 0, w / 2, (h * TILT) / 2, 180, 360)],
    };
  if (kind === "hemisphere") {
    const ry = Math.min((w * TILT) / 2, h * 0.4);
    const by = h / 2 - ry;
    return { front: [ellipseArc(0, by, w / 2, h - ry, 180, 360), ellipseArc(0, by, w / 2, ry, 0, 180)], back: [ellipseArc(0, by, w / 2, ry, 180, 360)] };
  }
  return roundLines(w, h, kind === "cylinder" ? 1 : kind === "conefrustum" ? TOP : 0);
}

/** 점선으로 끊기: 두 끝은 늘 선이 있게 간격을 맞춘다 */
export function dashed(path: P[], on: number, off: number): P[][] {
  const lens = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  const total = lens.reduce((a, b) => a + b, 0);
  const n = Math.round((total + off) / (on + off));
  if (n < 2 || !(total > 0)) return [path];
  const k = total / (n * on + (n - 1) * off);
  const at = (d: number): { i: number; p: P } => {
    let left = d;
    let i = 0;
    while (i < lens.length - 1 && left > lens[i]) left -= lens[i++];
    const t = lens[i] ? Math.min(1, left / lens[i]) : 0;
    return { i, p: [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t] };
  };
  return Array.from({ length: n }, (_, j) => {
    const a = at(j * (on + off) * k);
    const b = at((j * (on + off) + on) * k);
    return [a.p, ...path.slice(a.i + 1, b.i + 1), b.p];
  });
}
