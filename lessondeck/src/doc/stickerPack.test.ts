import { describe, expect, it } from "vitest";
import { addRecent, loadStickerPack, packAssetIn, packSvg, packWidth, parseRecent, pictureUrl, RECENT_MAX } from "./stickerPack";
import type { Sticker } from "./types";

describe("필기 스티커 묶음 (v0.82)", () => {
  it("도안 216가지 · 색 7가지 · 수채화 16장, 이름이 겹치지 않고 갈래가 모두 있다", async () => {
    const pack = await loadStickerPack();
    expect([pack.designs.length, pack.colors.length, pack.pictures.length]).toEqual([216, 7, 16]);
    expect(new Set(pack.designs.map((d) => d.id)).size).toBe(216);
    const cats = new Set(pack.categories.map((c) => c.id));
    expect(pack.designs.every((d) => cats.has(d.id.split("/")[0]))).toBe(true);
    expect(pack.pictures.every((p) => !!pictureUrl(p.id))).toBe(true);
  });

  it("색을 채우면 자리표가 남지 않고, 그림 말고는 아무것도 들어 있지 않다", async () => {
    const pack = await loadStickerPack();
    for (const d of pack.designs)
      for (const c of pack.colors) {
        const svg = packSvg(d, c);
        expect(svg.startsWith("<svg xmlns=")).toBe(true);
        expect(svg).not.toMatch(/\{|<script|\son\w+=|href|url\(\s*["']?http|<image|<foreignObject/i);
      }
  });

  it("처음 크기: 메모지는 크게, 숫자는 작게, 가로 페이지에서는 세로 40%를 넘지 않게", () => {
    expect(packWidth("memos/taped", 164, 131, 0.707)).toBeCloseTo(0.3);
    expect(packWidth("numbers/number-01", 66, 66, 0.707)).toBeLessThan(0.07);
    for (const a of [0.5, 0.707, 1.414, 16 / 9, 4]) {
      const w = packWidth("memos/clipboard", 144, 158, a);
      expect((w * a * 158) / 144).toBeLessThanOrEqual(0.4001);
    }
  });

  it("같은 도안·같은 색은 원본을 함께 쓴다", () => {
    const s = (id: string, asset: string, color?: string): Sticker => ({ id, asset, x: 0, y: 0, w: 0.1, pack: { id: "memos/taped", ...(color ? { color } : {}) } });
    const pages = [{ stickers: [s("1", "a1", "mint")] }, {}, { stickers: [s("2", "a2", "sky")] }];
    expect(packAssetIn(pages, { id: "memos/taped", color: "sky" }, () => true)).toBe("a2");
    expect(packAssetIn(pages, { id: "memos/taped", color: "sky" }, (a) => a !== "a2")).toBeUndefined();
    expect(packAssetIn(pages, { id: "memos/taped", color: "rose" }, () => true)).toBeUndefined();
  });

  it("최근 쓴 것: 앞에 더하고 겹치면 하나, 12개까지, 깨진 값은 버린다", () => {
    let list = parseRecent('[{"id":"a","color":"mint"},{"id":3},null,{"id":"b"}]');
    expect(list).toEqual([{ id: "a", color: "mint" }, { id: "b" }]);
    list = addRecent(list, { id: "b" });
    expect(list.map((r) => r.id)).toEqual(["b", "a"]);
    for (let i = 0; i < 20; i++) list = addRecent(list, { id: `x${i}` });
    expect(list.length).toBe(RECENT_MAX);
    expect(parseRecent("{")).toEqual([]);
  });
});
