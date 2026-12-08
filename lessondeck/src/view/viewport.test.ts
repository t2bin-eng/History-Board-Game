import { describe, expect, it } from "vitest";
import { clampView, identity, zoomAt } from "./viewport";

const page = { width: 500, height: 700 };
const area = { width: 1000, height: 800 };

describe("clampView", () => {
  it("배율 1에서는 항상 가운데", () => {
    expect(clampView({ z: 1, tx: 300, ty: -200 }, page, area)).toEqual({ z: 1, tx: 0, ty: 0 });
  });
  it("배율은 1~8로 제한한다", () => {
    expect(clampView({ z: 0.5, tx: 0, ty: 0 }, page, area).z).toBe(1);
    expect(clampView({ z: 9, tx: 0, ty: 0 }, page, area).z).toBe(8);
  });
  it("확대한 페이지는 가장자리 여백까지만 끌 수 있다", () => {
    // 세로 700×2 = 1400 > 800 → 위쪽 끝: -base + 24, base = 50
    const v = clampView({ z: 2, tx: 0, ty: 9999 }, page, area);
    expect(v.ty).toBe(-50 + 24);
    // 가로 500×2 = 1000 = 영역 폭 → 가운데 정렬
    expect(v.tx).toBe((1000 - 1000) / 2 - 250);
  });
});

describe("zoomAt", () => {
  it("두 손가락 가운데 점 아래의 페이지 위치가 그대로 유지된다", () => {
    const focus = { x: 500, y: 400 };
    const v = zoomAt(identity, focus, focus, 2, page, area);
    // 페이지 안의 점: 화면 (500,400) = 기준 (250,50) + P → P = (250, 350)
    // 확대 후 화면 = 250 + tx + 2×250 = 500 → tx = -250
    expect(v).toEqual({ z: 2, tx: -250, ty: 400 - 50 - 700 });
  });
  it("손가락을 옮기면 페이지도 함께 이동한다", () => {
    const v = zoomAt({ z: 2, tx: -250, ty: -350 }, { x: 500, y: 400 }, { x: 520, y: 420 }, 2, page, area);
    // 세로는 20px 따라 내려오고, 가로는 페이지 폭이 영역과 같아서 가운데에 고정된다
    expect(v).toEqual({ z: 2, tx: -250, ty: -330 });
  });
  it("최대 배율을 넘게 벌려도 손가락 아래 점이 그대로 (v0.71.4: 세로 문서에서 화면이 아래로 튀던 것)", () => {
    // 세로 페이지(높이 맞춤)의 아래쪽을 7배에서 더 벌림: 페이지 안의 점 아래에 손가락 가운데가 그대로 있어야
    const tall = { width: 560, height: 792 };
    const box = { width: 1000, height: 800 };
    const focus = { x: 500, y: 700 };
    const start = zoomAt({ z: 1, tx: 0, ty: 0 }, focus, focus, 7, tall, box);
    const bx = (box.width - tall.width) / 2;
    const by = (box.height - tall.height) / 2;
    const at = (v: { z: number; tx: number; ty: number }) => ({ x: (focus.x - bx - v.tx) / v.z, y: (focus.y - by - v.ty) / v.z });
    const before = at(start);
    for (const z of [8, 9, 12]) {
      const v = zoomAt(start, focus, focus, z, tall, box);
      expect(v.z).toBe(8);
      const after = at(v);
      expect(Math.abs(after.x - before.x)).toBeLessThan(1e-6);
      expect(Math.abs(after.y - before.y)).toBeLessThan(1e-6);
    }
  });
});
