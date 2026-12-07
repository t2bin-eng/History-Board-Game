import { describe, expect, it } from "vitest";
import {
  applyH,
  defaultQuad,
  detectDocument,
  enhance,
  homography,
  moveCorner,
  orderQuad,
  otsu,
  quadValid,
  rotate90,
  warpPerspective,
  warpSize,
  type Pt,
  type Quad,
  type Raster,
} from "./scan";

/** 어두운 바탕(40)에 밝은(230) 볼록 사각형 (px 좌표) */
function paperOn(w: number, h: number, corners: Pt[], paper = 230, bg = 40): Raster {
  const data = new Uint8ClampedArray(w * h * 4);
  const inside = (x: number, y: number) => {
    if (corners.length < 4) return false;
    for (let i = 0; i < 4; i++) {
      const a = corners[i];
      const b = corners[(i + 1) % 4];
      if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
    }
    return true;
  };
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = inside(x + 0.5, y + 0.5) ? paper : bg;
      const o = (y * w + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = v;
      data[o + 3] = 255;
    }
  return { data, width: w, height: h };
}

const near = (q: Quad, expected: Pt[], tol: number) =>
  q.every((p, i) => Math.abs(p.x - expected[i].x) <= tol && Math.abs(p.y - expected[i].y) <= tol);

describe("문서 스캔: 종이 찾기", () => {
  it("비스듬한 종이의 네 모서리를 왼쪽 위부터 시계 방향으로", () => {
    // 화면 좌표(y 아래)에서 시계 방향: 왼쪽 위 → 오른쪽 위 → 오른쪽 아래 → 왼쪽 아래
    const c = [
      { x: 60, y: 40 },
      { x: 250, y: 60 },
      { x: 230, y: 220 },
      { x: 40, y: 190 },
    ];
    const q = detectDocument(paperOn(300, 260, c));
    expect(q).not.toBeNull();
    const expected = c.map((p) => ({ x: p.x / 300, y: p.y / 260 }));
    expect(near(q!, expected, 0.02)).toBe(true);
  });

  it("45° 돌아간 종이 (마름모)도", () => {
    const c = [
      { x: 150, y: 20 },
      { x: 270, y: 140 },
      { x: 150, y: 260 },
      { x: 30, y: 140 },
    ];
    const q = detectDocument(paperOn(300, 280, c));
    expect(q).not.toBeNull();
    // 순서는 x+y가 가장 작은 점부터 시계 방향 — 네 점이 모두 맞으면 된다
    const got = q!.map((p) => ({ x: Math.round(p.x * 300), y: Math.round(p.y * 280) }));
    for (const p of c) expect(got.some((g) => Math.abs(g.x - p.x) <= 5 && Math.abs(g.y - p.y) <= 5)).toBe(true);
    expect(quadValid(q!)).toBe(true);
  });

  it("종이가 너무 작거나, 없거나(한 색), 그림을 다 채우면 null", () => {
    const tiny = [
      { x: 10, y: 10 },
      { x: 40, y: 10 },
      { x: 40, y: 40 },
      { x: 10, y: 40 },
    ];
    expect(detectDocument(paperOn(200, 200, tiny))).toBeNull();
    expect(detectDocument(paperOn(100, 100, [], 40, 40))).toBeNull();
    const all = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    expect(detectDocument(paperOn(100, 100, all))).toBeNull();
  });

  it("오츠 문턱값은 두 무리 사이", () => {
    const t = otsu([...Array(100).fill(30), ...Array(100).fill(220)]);
    expect(t).toBeGreaterThanOrEqual(30);
    expect(t).toBeLessThan(220);
  });
});

describe("문서 스캔: 모서리", () => {
  it("순서 정리·볼록 검사", () => {
    const q = orderQuad([
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.1 },
      { x: 0.1, y: 0.9 },
      { x: 0.9, y: 0.1 },
    ]);
    expect(q).toEqual([
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.1 },
      { x: 0.9, y: 0.9 },
      { x: 0.1, y: 0.9 },
    ]);
    expect(quadValid(q)).toBe(true);
    // 꼬인 사각형 (두 점이 바뀜)
    expect(quadValid([q[0], q[2], q[1], q[3]])).toBe(false);
    expect(quadValid(defaultQuad())).toBe(true);
  });

  it("모서리를 옮겨 꼬이게 되면 옮기지 않는다 · 그림 밖은 가장자리로", () => {
    const q = defaultQuad();
    expect(moveCorner(q, 0, { x: 0.99, y: 0.99 })).toBe(q);
    const moved = moveCorner(q, 0, { x: -0.3, y: 0.2 });
    expect(moved[0]).toEqual({ x: 0, y: 0.2 });
  });
});

describe("문서 스캔: 펴기", () => {
  it("원근 변환은 네 점을 정확히 옮긴다", () => {
    const from = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 50 },
    ];
    const to = [
      { x: 12, y: 7 },
      { x: 180, y: 30 },
      { x: 160, y: 140 },
      { x: 5, y: 110 },
    ];
    const h = homography(from, to)!;
    for (let i = 0; i < 4; i++) {
      const p = applyH(h, from[i]);
      expect(p.x).toBeCloseTo(to[i].x, 6);
      expect(p.y).toBeCloseTo(to[i].y, 6);
    }
    // 한 줄에 놓인 점들로는 만들 수 없다
    expect(homography(from, [to[0], to[0], to[0], to[0]])).toBeNull();
  });

  it("편 크기는 긴 변 기준, 크게 늘리지 않는다", () => {
    const q: Quad = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 300 },
      { x: 0, y: 300 },
    ];
    expect(warpSize(q, 2400)).toEqual({ width: 400, height: 300 });
    expect(warpSize(q, 200)).toEqual({ width: 200, height: 150 });
  });

  it("비스듬한 종이를 펴면 안쪽이 모두 종이색", () => {
    const c: Quad = [
      { x: 60, y: 40 },
      { x: 250, y: 60 },
      { x: 230, y: 220 },
      { x: 40, y: 190 },
    ];
    const src = paperOn(300, 260, c);
    const out = warpPerspective(src, c, 120, 90);
    expect(out.width).toBe(120);
    expect(out.height).toBe(90);
    // 가장자리 2px을 뺀 안쪽은 종이 (230)
    let dark = 0;
    for (let y = 2; y < 88; y++) for (let x = 2; x < 118; x++) if (out.data[(y * 120 + x) * 4] < 200) dark++;
    expect(dark).toBe(0);
    expect(out.data[3]).toBe(255);
  });
});

describe("문서 스캔: 보정", () => {
  /** 왼쪽은 밝고 오른쪽으로 갈수록 그림자 진 종이 + 가운데 검은 글자 줄 */
  function shadowed(): Raster {
    const w = 240;
    const h = 160;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const paper = 220 - (x / w) * 110; // 220 → 110
        const ink = y >= 70 && y < 76 && x % 12 < 6;
        const v = ink ? paper * 0.25 : paper;
        const o = (y * w + x) * 4;
        data[o] = data[o + 1] = data[o + 2] = v;
        data[o + 3] = 255;
      }
    return { data, width: w, height: h };
  }
  const at = (r: Raster, x: number, y: number) => r.data[(y * r.width + x) * 4];

  it("문서: 그림자 진 쪽 종이도 하얗게, 글자는 어둡게", () => {
    const r = enhance(shadowed(), "doc");
    expect(at(r, 20, 20)).toBeGreaterThanOrEqual(245);
    expect(at(r, 220, 20)).toBeGreaterThanOrEqual(245);
    expect(at(r, 220, 140)).toBeGreaterThanOrEqual(245);
    expect(at(r, 2, 72)).toBeLessThan(90);
    expect(at(r, 218, 72)).toBeLessThan(90);
  });

  it("흑백: 회색이 되고 같은 규칙", () => {
    const src = shadowed();
    // 색을 섞어 회색으로 바뀌는지 본다
    src.data[(20 * src.width + 20) * 4] = 255;
    const r = enhance(src, "gray");
    const o = (20 * r.width + 20) * 4;
    expect(r.data[o]).toBe(r.data[o + 1]);
    expect(r.data[o + 1]).toBe(r.data[o + 2]);
    expect(at(r, 220, 20)).toBe(255);
    expect(at(r, 218, 72)).toBeLessThan(60);
  });

  it("원본: 그대로", () => {
    const src = shadowed();
    const before = src.data.slice();
    enhance(src, "color");
    expect(src.data).toEqual(before);
  });

  it("90° 돌리기: 가로·세로가 바뀌고 왼쪽 위가 오른쪽 위로", () => {
    const data = new Uint8ClampedArray(3 * 2 * 4);
    data[0] = 9; // (0,0)
    data[(1 * 3 + 2) * 4] = 7; // (2,1) 오른쪽 아래
    const r = rotate90({ data, width: 3, height: 2 });
    expect([r.width, r.height]).toEqual([2, 3]);
    expect(r.data[(0 * 2 + 1) * 4]).toBe(9); // 오른쪽 위
    expect(r.data[(2 * 2 + 0) * 4]).toBe(7); // 왼쪽 아래
  });
});
