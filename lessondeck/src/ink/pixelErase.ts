import ClipperLib, { type ExPolygon, type Path } from "clipper-lib";
import { distToSegment, strokeToSvgPath, unitsToPx, type PageSize } from "./geometry";
import { flattenPath, hasRings, inRings, round5, type Rings } from "./rings";
import { strokesBounds } from "./selection";
import type { InkPoint, Stroke } from "./types";

// 픽셀 지우개 (v1.2, SPEC 5장 "픽셀 지우개로 깎인 획"): 획의 외곽선 다각형에서 지우개가 지나간 자리를 뺀다.
// 다각형 계산(clipper-lib)은 이 지우개를 쓸 때만 불러온다.

/** 페이지 px → clipper의 정수 좌표 (0.001px) */
const SCALE = 1000;
/** 곡선을 펴는 오차·지우개 원을 다각형으로 하는 오차 (페이지 px) */
const FLAT_TOL = 0.02;
const ARC_TOL = 0.04;
/** 이보다 작거나(px²) 얇은(px) 부스러기는 버린다 */
const DUST_AREA = 0.3;
const DUST_THICK = 0.12;
/** 이만큼(px²)도 겹치지 않으면 닿지 않은 것 */
const TOUCH_AREA = 0.01;

const { ptSubject, ptClip } = ClipperLib.PolyType;
const { ctIntersection, ctDifference } = ClipperLib.ClipType;
const { pftNonZero } = ClipperLib.PolyFillType;

const toInt = (x: number, y: number) => ({ X: Math.round(x * SCALE), Y: Math.round(y * SCALE) });
const areaPx = (paths: Path[]) => paths.reduce((s, p) => s + ClipperLib.Clipper.Area(p), 0) / (SCALE * SCALE);

/** 다 쓴 획의 외곽선 (같은 획을 문지르는 동안 다시 만들지 않게) */
const outlines = new WeakMap<Stroke, { w: number; h: number; paths: Path[] }>();

function outlineOf(s: Stroke, page: PageSize): Path[] {
  const hit = outlines.get(s);
  if (hit && hit.w === page.width && hit.h === page.height) return hit.paths;
  const paths = hasRings(s)
    ? s.rings.map((r) => {
        const p: Path = [];
        for (let i = 0; i + 1 < r.length; i += 2) p.push(toInt(r[i] * page.width, r[i + 1] * page.height));
        return p;
      })
    : flattenPath(strokeToSvgPath(s, page), FLAT_TOL).map((ring) => ring.map(([x, y]) => toInt(x, y)));
  outlines.set(s, { w: page.width, h: page.height, paths });
  return paths;
}

/**
 * 지우개가 획의 가운데 선 가까이 지나갔는지 — 넉넉히 본다(굵기 전체 + 다듬으며 옮겨지는 폭).
 * 상자만 겹치는 획의 외곽선까지 만들지 않게 (글씨가 많은 쪽에서 문지르는 동안 끊기지 않게)
 */
function near(s: Stroke, path: readonly { x: number; y: number }[], r: number, page: PageSize): boolean {
  if (hasRings(s) || s.shape) return true;
  const reach = r + unitsToPx(s.width + 3 * (s.smoothSigma ?? 2), page) + 2;
  const pts = s.points;
  const x = (i: number) => pts[i][0] * page.width;
  const y = (i: number) => pts[i][1] * page.height;
  for (let i = 0; i < pts.length; i++) {
    const p = Math.max(0, i - 1);
    // 점 사이가 멀면 그 절반만큼 더 (선분끼리의 거리를 점에서 잰 값으로 어림)
    const gap = Math.hypot(x(i) - x(p), y(i) - y(p)) / 2;
    const mx = (x(i) + x(p)) / 2;
    const my = (y(i) + y(p)) / 2;
    for (let k = path.length > 1 ? 1 : 0; k < path.length; k++) {
      const a = path[Math.max(0, k - 1)];
      if (distToSegment(mx, my, a.x, a.y, path[k].x, path[k].y) <= reach + gap) return true;
    }
  }
  return false;
}

/** 지우개가 지나간 자리: 이은 점마다 반지름 r의 캡슐 (모두 같은 방향으로 돌아 겹쳐도 합집합) */
function sweep(path: readonly { x: number; y: number }[], r: number): Path[] {
  const half = Math.max(6, Math.min(48, Math.ceil(Math.PI / (2 * Math.acos(1 - Math.min(0.5, ARC_TOL / r))))));
  const out: Path[] = [];
  for (let i = path.length > 1 ? 1 : 0; i < path.length; i++) {
    const b = path[i];
    const a = path[i - 1] ?? b;
    const dir = Math.atan2(b.y - a.y, b.x - a.x);
    const ring: Path = [];
    for (let k = 0; k <= half; k++) {
      const t = dir - Math.PI / 2 + (Math.PI * k) / half;
      ring.push(toInt(b.x + Math.cos(t) * r, b.y + Math.sin(t) * r));
    }
    for (let k = 0; k <= half; k++) {
      const t = dir + Math.PI / 2 + (Math.PI * k) / half;
      ring.push(toInt(a.x + Math.cos(t) * r, a.y + Math.sin(t) * r));
    }
    out.push(ring);
  }
  return out;
}

function run(op: number, subject: Path[], clip: Path[], out: Path[] | InstanceType<typeof ClipperLib.PolyTree>) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ptSubject, true);
  c.AddPaths(clip, ptClip, true);
  c.Execute(op, out, pftNonZero, pftNonZero);
}

const lengthPx = (p: Path) => p.reduce((s, q, i) => s + Math.hypot(q.X - p[(i || p.length) - 1].X, q.Y - p[(i || p.length) - 1].Y), 0) / SCALE;

/** 남은 조각 하나 → 고리들. 부스러기면 null */
function pieceRings(piece: ExPolygon, page: PageSize): { rings: Rings; area: number } | null {
  const clean = [piece.outer, ...piece.holes].map((p) => ClipperLib.Clipper.CleanPolygon(p, FLAT_TOL * SCALE)).filter((p) => p.length >= 3);
  if (!clean.length) return null;
  const area = Math.abs(areaPx(clean));
  if (area < DUST_AREA || (2 * area) / clean.reduce((s, p) => s + lengthPx(p), 0) < DUST_THICK) return null;
  return { area, rings: clean.map((p) => p.flatMap(({ X, Y }) => [round5(X / SCALE / page.width), round5(Y / SCALE / page.height)])) };
}

/** 조각 안에 든 원래 점. 없으면 바깥 고리의 점 넷 */
function piecePoints(stroke: Stroke, rings: Rings): InkPoint[] {
  const inside = stroke.points.filter(([x, y]) => inRings(rings, x, y));
  if (inside.length) return inside;
  const outer = rings[0];
  const n = outer.length / 2;
  const at = [...new Set([0, 1, 2, 3].map((k) => Math.floor((k * n) / 4)))];
  return at.map((i): InkPoint => [outer[i * 2], outer[i * 2 + 1], 0.5]);
}

/**
 * 지우개(반지름 r px)가 path(페이지 px)를 지나간 만큼 획들을 깎는다. 아무것도 닿지 않으면 null.
 * 떨어진 조각은 저마다 획이 된다 — 가장 큰 조각이 원래 id. take가 false인 획은 그대로
 */
export function pixelErase(
  strokes: Stroke[],
  path: readonly { x: number; y: number }[],
  r: number,
  page: PageSize,
  take: (s: Stroke) => boolean,
  newId: () => string,
): Stroke[] | null {
  if (!path.length || !(r > 0)) return null;
  const xs = path.map((p) => p.x);
  const ys = path.map((p) => p.y);
  const box = { x0: Math.min(...xs) - r, y0: Math.min(...ys) - r, x1: Math.max(...xs) + r, y1: Math.max(...ys) + r };
  let clip: Path[] | null = null;
  let changed = false;
  const out: Stroke[] = [];
  for (const s of strokes) {
    // 굵기만큼 더 넉넉히 (캘리그래피 펜촉은 굵기보다 길다)
    const b = take(s) ? strokesBounds([s], page, (s.width * page.width) / 1000) : null;
    if (!b || b.x1 < box.x0 || b.x0 > box.x1 || b.y1 < box.y0 || b.y0 > box.y1 || !near(s, path, r, page)) {
      out.push(s);
      continue;
    }
    clip ??= sweep(path, r);
    const subject = outlineOf(s, page);
    const touched: Path[] = [];
    run(ctIntersection, subject, clip, touched);
    if (Math.abs(areaPx(touched)) < TOUCH_AREA) {
      out.push(s);
      continue;
    }
    changed = true;
    const tree = new ClipperLib.PolyTree();
    run(ctDifference, subject, clip, tree);
    const pieces = ClipperLib.JS.PolyTreeToExPolygons(tree)
      .map((p) => pieceRings(p, page))
      .filter((p) => p !== null)
      .sort((a, b) => b.area - a.area);
    const base: Stroke = { ...s };
    if (base.shape) {
      delete base.shape;
      base.fixedWidth = true;
    }
    pieces.forEach(({ rings }, i) => out.push({ ...base, id: i ? newId() : s.id, points: piecePoints(s, rings), rings }));
  }
  return changed ? out : null;
}
