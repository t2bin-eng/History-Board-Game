// 연표 지도의 바탕 (v1.13): 해안선(public/map/land.json, Natural Earth 공개 자료)을 태평양이 가운데 오게 편 메르카토르로.
// 세계 폭 = 1000. 서경 30도에서 잘라 동아시아가 가운데에 온다

const CUT = -30;
const RAD = Math.PI / 180;
const TOP = 78;
const BOTTOM = -56;
const merc = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-80, Math.min(84, lat)) * RAD) / 2));

export const WORLD_W = 1000;
export const WORLD_H = ((merc(TOP) - merc(BOTTOM)) / (2 * Math.PI)) * WORLD_W;
const yOf = (lat: number) => ((merc(TOP) - merc(lat)) / (2 * Math.PI)) * WORLD_W;

export const project = (lat: number, lon: number): { x: number; y: number } => ({ x: ((((lon - CUT) % 360) + 360) % 360) * (WORLD_W / 360), y: yOf(lat) });

let land: Promise<Path2D | null> | null = null;
/** 땅의 모양 (한 번만 읽는다). 읽지 못하면 null — 점은 그대로 보인다 */
export function landPath(): Promise<Path2D | null> {
  land ??= fetch(`${import.meta.env.BASE_URL}map/land.json`)
    .then((r) => (r.ok ? (r.json() as Promise<{ rings: number[][] }>) : Promise.reject(new Error(String(r.status)))))
    .then(({ rings }) => {
      const path = new Path2D();
      for (const ring of rings) {
        // 자른 곳에 걸친 땅(그린란드)은 양쪽에 한 번씩 그린다
        const pts: [number, number][] = [];
        let [lon, lat] = [0, 0];
        for (let i = 0; i < ring.length; i += 2) {
          lon += ring[i];
          lat += ring[i + 1];
          pts.push([lon / 100 - CUT, yOf(lat / 100)]);
        }
        const [lo, hi] = [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0]))];
        for (const turn of [0, 360]) {
          if (lo + turn > 361 || hi + turn < -1) continue;
          pts.forEach(([x, y], i) => path[i ? "lineTo" : "moveTo"](((x + turn) * WORLD_W) / 360, y));
          path.closePath();
        }
      }
      return path;
    })
    .catch((err) => {
      console.warn("지도를 읽지 못했습니다", err);
      land = null;
      return null;
    });
  return land;
}
