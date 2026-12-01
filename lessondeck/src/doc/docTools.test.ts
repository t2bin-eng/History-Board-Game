import { describe, expect, it } from "vitest";
import { DEFAULT_PRESETS } from "../ink/palette";
import { DEFAULT_BOX, makeTools, readTools, sameTools, type DocTools } from "./docTools";

// 문서 기본 서식 (v0.58, SPEC 5장 docs `tools`)
const sample = (): DocTools => ({
  version: 1,
  presets: [
    { id: "p1", tool: "pen", color: "#112233", width: 2.4, nib: "fountain" },
    { id: "h1", tool: "highlighter", color: "#ffe14d", width: 18, straight: true },
    { id: "p2", tool: "pen", color: "#ff0000", width: 4, opacity: 0.6 },
  ],
  active: "p2",
  last: { pen: "p2", highlighter: "h1" },
  eraser: { size: 28, target: "highlighter", mode: "area" },
  box: { color: "#0050ff", size: 38, bg: "#fff59d", border: { color: "auto", w: 2 }, format: { font: "hand", bold: true, align: "center" } },
});

describe("문서 기본 서식 (v0.58)", () => {
  it("저장한 그대로 읽는다 (JSON을 거쳐도)", () => {
    const t = sample();
    expect(readTools(JSON.parse(JSON.stringify(t)))).toEqual(t);
  });

  it("서식 모양이 아니면 undefined (0.57까지 문서)", () => {
    expect(readTools(undefined)).toBeUndefined();
    expect(readTools(null)).toBeUndefined();
    expect(readTools("x")).toBeUndefined();
    expect(readTools({ presets: [] })).toBeUndefined();
    expect(readTools({ version: 2 })).toBeUndefined();
  });

  it("틀린 펜만 버리고, 남는 펜이 없으면 처음 펜", () => {
    const t = { ...sample(), presets: [...sample().presets, { id: "bad", tool: "crayon", color: "#000", width: 2 }, { id: "p1", tool: "pen", color: "#000000", width: 9 }] };
    const r = readTools(t)!;
    expect(r.presets.map((p) => p.id)).toEqual(["p1", "h1", "p2"]);
    expect(r.presets[0].width).toBe(2.4);
    const none = readTools({ ...sample(), presets: [{ id: "x", tool: "pen", color: "#000", width: -1 }] })!;
    expect(none.presets).toEqual(DEFAULT_PRESETS);
    expect(none.active).toBe("preset-black");
    expect(none.last).toEqual({ pen: "preset-black", highlighter: "preset-hl" });
  });

  it("없는 펜·다른 도구의 펜을 가리키면 그 도구의 첫 펜", () => {
    const r = readTools({ ...sample(), active: "gone", last: { pen: "h1", highlighter: "gone" } })!;
    expect(r.active).toBe("p1");
    expect(r.last).toEqual({ pen: "p1", highlighter: "h1" });
  });

  it("지우개·글상자 값이 틀리면 그 항목만 기본값", () => {
    const r = readTools({
      ...sample(),
      eraser: { size: 99, target: "ink", mode: "fast" },
      box: { color: "red", size: 500, bg: "transparent", border: { color: "#000000", w: 7 }, format: { font: "comic", italic: true } },
    })!;
    expect(r.eraser).toEqual({ size: 14, target: "all", mode: "stroke" });
    expect(r.box).toEqual({ color: DEFAULT_BOX.color, size: DEFAULT_BOX.size, format: { italic: true } });
    expect(readTools({ ...sample(), eraser: undefined, box: 3 })!.box).toEqual(DEFAULT_BOX);
  });

  it("편집 화면 상태로 만들 때 꺼진 값은 빼고, 같은 서식은 같다고 본다", () => {
    const base = sample();
    const t = makeTools({
      presets: base.presets,
      active: "p1",
      last: base.last,
      eraser: { size: 6, target: "all", mode: "stroke" },
      box: { color: "#111111", size: 24, bg: undefined, border: undefined, format: { bold: false, font: undefined } },
    });
    expect(t.box).toEqual({ color: "#111111", size: 24 });
    // 왼쪽을 고른 것(v0.66)·기본 맞춤도 문서 서식에 남고 다시 읽힌다
    for (const align of ["left", "justify"] as const) {
      const u = makeTools({ ...base, box: { color: "#111111", size: 24, format: { align } } });
      expect(u.box.format).toEqual({ align });
      expect(readTools(JSON.parse(JSON.stringify(u)))!.box.format).toEqual({ align });
    }
    expect(JSON.parse(JSON.stringify(t))).toEqual(t);
    expect(sameTools(t, readTools(JSON.parse(JSON.stringify(t))))).toBe(true);
    expect(sameTools(t, { ...t, active: "p2" })).toBe(false);
    expect(sameTools(undefined, t)).toBe(false);
  });
});
