import { describe, expect, it } from "vitest";
import { cleanTex, FORMULAS, previewTex, TEMPLATES } from "./formula";
import { formulaSvg, texPiece } from "./tex2svg";

describe("수식", () => {
  it("모든 서식·공식이 그림이 된다", () => {
    const bad: string[] = [];
    for (const g of [...TEMPLATES, ...FORMULAS])
      for (const [name, tpl] of g.items)
        try {
          const r = formulaSvg(previewTex(tpl), "#111111");
          if (!(r.width > 5 && r.height > 5)) bad.push(`${name}: 크기 ${r.width}×${r.height}`);
          // 기기 글꼴에 기대는 글자가 없다 (한글을 쓰지 않은 식)
          if (r.svg.includes("<text")) bad.push(`${name}: 글꼴 글자`);
        } catch (err) {
          bad.push(`${name}: ${String(err)}`);
        }
    expect(bad).toEqual([]);
  });
  it("한 갈래 안에 같은 이름·같은 서식이 없다", () => {
    for (const g of [...TEMPLATES, ...FORMULAS]) {
      expect(new Set(g.items.map((i) => i[0])).size, g.label).toBe(g.items.length);
      expect(new Set(g.items.map((i) => i[1])).size, g.label).toBe(g.items.length);
    }
  });
  it("입력칸이 내는 LaTeX를 다듬는다", () => {
    expect(cleanTex("\\frac{\\placeholder{}}{2}")).toBe("\\frac{\\square }{2}");
    expect(cleanTex("P\\left(A\\middle{|}B\\right)")).toBe("P\\left(A\\middle|B\\right)");
    expect(cleanTex("\\int x\\,\\differentialD x+\\exponentialE^{x}")).toBe("\\int x\\,d x+e^{x}");
    expect(cleanTex("\\mleft(x\\mright)")).toBe("\\left(x\\right)");
  });
  it("한글, 틀린 식, 색", () => {
    expect(formulaSvg("\\text{(넓이)}=ab", "#1565c0").svg).toContain('color="#1565c0"');
    expect(() => formulaSvg("\\frac{1", "#111111")).toThrow();
    expect(() => formulaSvg("\\없는명령", "#111111")).toThrow();
    expect(formulaSvg("x", '"><script>').svg).not.toContain("<script");
    expect(texPiece("\\frac{1")).toBeNull();
    const p = texPiece("x^{2}")!;
    expect(p.w).toBeGreaterThan(0.8);
    expect(p.h).toBeLessThan(1.3);
  });
});
