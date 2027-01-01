// Natural Earth(공개 자료) 해안선 → 앱에 넣을 작은 파일. 땅의 테두리만, 나라 경계는 넣지 않는다
// 쓰는 법: npm i topojson-client; npm pack world-atlas 를 풀고 → node scripts/map/build.mjs <풀어 놓은 package 폴더> public/map/land.json
import { readFileSync, writeFileSync } from "node:fs";
import { feature } from "topojson-client";
const load = (n) => {
  const topo = JSON.parse(readFileSync(`${process.argv[2]}/${n}.json`, "utf8"));
  return feature(topo, topo.objects.land);
};
const polys = (g) => (g.type === "FeatureCollection" ? g.features.flatMap(polys) : g.type === "Feature" ? polys(g.geometry) : g.type === "GeometryCollection" ? g.geometries.flatMap(polys) : g.type === "MultiPolygon" ? g.coordinates : g.type === "Polygon" ? [g.coordinates] : []);
const EAST = { x0: 98, x1: 148, y0: 16, y1: 52 };
const box = (r) => r.reduce((b, [x, y]) => ({ x0: Math.min(b.x0, x), x1: Math.max(b.x1, x), y0: Math.min(b.y0, y), y1: Math.max(b.y1, y) }), { x0: 999, x1: -999, y0: 999, y1: -999 });
const inEast = ([x, y]) => x >= EAST.x0 && x <= EAST.x1 && y >= EAST.y0 && y <= EAST.y1;
const area = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [a, b] = r[(i + 1) % r.length]; return s + x * b - a * y; }, 0) / 2);
// 더글라스-포이커: 동아시아는 촘촘히, 나머지는 성글게
function simplify(r, tol) {
  const keep = new Uint8Array(r.length); keep[0] = keep[r.length - 1] = 1;
  const stack = [[0, r.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let best = 0, at = -1;
    const [ax, ay] = r[a], [bx, by] = r[b], dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = r[i]; const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
      const d = Math.hypot(x - ax - t * dx, y - ay - t * dy) / tol(r[i]);
      if (d > best) [best, at] = [d, i];
    }
    if (best > 1) { keep[at] = 1; stack.push([a, at], [at, b]); }
  }
  return r.filter((_, i) => keep[i]);
}
const src = polys(load("land-10m"));
const out = [];
for (const poly of src) {
  const ring = poly[0]; const b = box(ring);
  if (b.y1 < -60) continue;               // 남극
  const east = b.x1 >= EAST.x0 && b.x0 <= EAST.x1 && b.y1 >= EAST.y0 && b.y0 <= EAST.y1;
  if (area(ring) < (east ? 0.004 : 0.25)) continue;
  const lines = simplify(ring, (p) => (inEast(p) ? 0.022 : 0.12));
  if (lines.length < 4) continue;
  // 소수 둘째 자리 정수의 차이로
  let px = 0, py = 0; const enc = [];
  for (const [x, y] of lines) { const X = Math.round(x * 100), Y = Math.round(y * 100); if (enc.length && X === px && Y === py) continue; enc.push(X - px, Y - py); px = X; py = Y; }
  out.push(enc);
}
out.sort((a, b) => b.length - a.length);
const json = JSON.stringify({ v: 1, source: "Natural Earth (public domain)", rings: out });
writeFileSync(process.argv[3], json);
console.log(out.length, "rings", out.reduce((n, r) => n + r.length / 2, 0), "points", (json.length / 1024).toFixed(0) + "KB");
