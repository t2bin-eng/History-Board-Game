import { describe, expect, it } from "vitest";
import { evaluate, parseLine, parseValue, toTex } from "./expr";
import { contour, DEFAULT_VIEW, graphSize, graphSvg, niceStep, piFraction, plotItem, sampleCurve, type GraphSpec } from "./graph";

const at = (src: string, x: number, more = {}) => {
  const p = parseLine(src);
  if (p.kind === "point") throw new Error("점");
  return evaluate(p.f, { x, ...more });
};
const spec = (patch: Partial<GraphSpec> = {}): GraphSpec => ({ items: [], view: DEFAULT_VIEW, equal: true, grid: true, ticks: true, ...patch });
const plot = (src: string, patch: Partial<GraphSpec> = {}, item = {}) => plotItem({ src, color: "#000000", ...item }, spec(patch));

describe("식 읽기", () => {
  it("곱하기·괄호를 줄여 쓴 식", () => {
    expect(at("y = x^2 - 2x + 1", 3)).toBe(4);
    expect(at("-x^2", 3)).toBe(-9);
    expect(at("2(x+1)(x-3)", 5)).toBe(24);
    expect(at("2sin(x+pi/3)", 1)).toBeCloseTo(2 * Math.sin(1 + Math.PI / 3));
    expect(at("sin 2x", 0.4)).toBeCloseTo(Math.sin(0.8));
    expect(at("sin x cos x", 0.4)).toBeCloseTo(Math.sin(0.4) * Math.cos(0.4));
    expect(at("sin^2 x + cos^2 x", 0.7)).toBeCloseTo(1);
    expect(at("e^-x^2", 0.5)).toBeCloseTo(Math.exp(-0.25));
    expect(at("2^x", 3)).toBe(8);
    expect(at("x/2", 3)).toBe(1.5);
    expect(at("f(x) = 3x", 2)).toBe(6);
    expect(at("x^(1/3)", -8)).toBeCloseTo(-2);
  });
  it("로그·루트·절댓값·가우스 기호", () => {
    expect(at("log x", 100)).toBeCloseTo(2);
    expect(at("log_2 x", 8)).toBeCloseTo(3);
    expect(at("log_(1/2)(x)", 8)).toBeCloseTo(-3);
    expect(at("log₂(x+1)", 7)).toBeCloseTo(3);
    expect(at("ln x", Math.E)).toBeCloseTo(1);
    expect(at("√(x+1)", 8)).toBe(3);
    expect(at("√x + 1", 9)).toBe(4);
    expect(at("root(3, x)", 27)).toBeCloseTo(3);
    expect(at("|x-3|+|x|", 1)).toBe(3);
    expect(at("2|x|", -4)).toBe(8);
    expect(at("[x]", 2.7)).toBe(2);
    expect(at("[x]", -0.5)).toBe(-1);
    expect(at("log x", -1)).toBeNaN();
  });
  it("키보드 밖의 글자", () => {
    expect(at("x² − 3×x", 4)).toBe(4);
    expect(at("2π÷x", 2)).toBeCloseTo(Math.PI);
  });
  it("식의 종류", () => {
    expect(parseLine("x = 2").kind).toBe("x");
    expect(parseLine("y^2 = 4x").kind).toBe("curve");
    expect(parseLine("x^2+y^2=4").kind).toBe("curve");
    expect(parseLine("y > x + 1")).toMatchObject({ kind: "region", open: true });
    expect(parseLine("x^2+y^2 ≤ 4")).toMatchObject({ kind: "region", open: false });
    expect(parseLine("A(1, 2)")).toMatchObject({ kind: "point", name: "A" });
    expect(parseLine("(1, -2)")).toMatchObject({ kind: "point", name: "" });
    expect(parseLine("(x-1)(x+2)").kind).toBe("y");
    expect(parseLine("y = ax^2 + bx + c").params).toEqual(["a", "b", "c"]);
  });
  it("틀린 식은 까닭을 알려 준다", () => {
    expect(() => parseLine("y = (x+1")).toThrow("괄호");
    expect(() => parseLine("y = 2x +")).toThrow("끝나지 않았");
    expect(() => parseLine("y = x = 2")).toThrow("한 번만");
    expect(() => parseLine("y = 가")).toThrow("알아볼 수 없는");
    expect(() => parseLine("|x-1")).toThrow("절댓값");
    expect(() => parseLine("3 = 4")).toThrow("x나 y");
    expect(() => parseLine("")).toThrow();
  });
  it("범위 값", () => {
    expect(parseValue("-pi/2")).toBeCloseTo(-Math.PI / 2);
    expect(() => parseValue("x")).toThrow();
  });
  it("수식 모양 (LaTeX)", () => {
    const tex = (s: string) => parseLine(s).tex;
    expect(tex("y = -2x^2 + 1/2")).toBe("y=-2x^{2}+\\frac{1}{2}");
    expect(tex("f(x) = 2sin(x+pi/3)")).toBe("f(x)=2\\sin\\left(x+\\frac{\\pi }{3}\\right)");
    expect(tex("sin^2 x")).toBe("y=\\sin^{2} x");
    expect(tex("log_2 x")).toBe("y=\\log_{2} x");
    expect(tex("x^2+y^2 <= 4")).toBe("x^{2}+y^{2}\\leq 4");
    expect(tex("(x+1)^2")).toBe("y=\\left(x+1\\right)^{2}");
    expect(tex("√(x-1)")).toBe("y=\\sqrt{x-1}");
    expect(toTex({ t: "bin", op: "-", a: { t: "var", name: "x" }, b: { t: "neg", a: { t: "num", v: 1 } } })).toBe("x-\\left(-1\\right)");
  });
});

describe("그래프", () => {
  const H = 720;
  it("포물선은 한 줄, 꼭짓점을 지난다", () => {
    const { lines } = plot("x^2 - 4");
    expect(lines.length).toBe(1);
    expect(Math.max(...lines[0].map((p) => p[1]))).toBeCloseTo((9 / 10) * H, 0);
  });
  it("끊어진 곳을 잇지 않는다: 1/x 두 줄, tan x는 점근선마다, [x]는 계단마다", () => {
    for (const [src, n] of [["1/x", 2], ["[x]", 10], ["tan x", 5], ["1/(x^2-1)", 3]] as const) {
      const { lines } = plot(src);
      expect([src, lines.length]).toEqual([src, n]);
      // 한 걸음에 화면을 가로지르는 줄이 없다
      for (const l of lines) for (let i = 1; i < l.length; i++) expect(Math.abs(Math.min(H, Math.max(0, l[i][1])) - Math.min(H, Math.max(0, l[i - 1][1])))).toBeLessThan(20);
    }
  });
  it("가파른 곡선은 끊지 않는다", () => {
    expect(plot("1000x^3").lines.length).toBe(1);
    expect(plot("arctan(500x)").lines.length).toBe(1);
  });
  it("정의역 끝까지: √x는 원점에서, ln x는 화면 아래까지", () => {
    const [root] = plot("√(x-0.0123)").lines;
    expect(root[0][0]).toBeCloseTo((5.0123 / 10) * 720, 2);
    expect(root[0][1]).toBeCloseTo(360, 1);
    const [ln] = plot("ln x").lines;
    expect(ln[0][1]).toBeGreaterThan(H);
  });
  it("그릴 범위", () => {
    const [l] = plot("x", {}, { from: "0", to: "pi/2" }).lines;
    expect(l[0][0]).toBeCloseTo(360);
    expect(l.at(-1)![0]).toBeCloseTo(360 + (Math.PI / 2) * 72);
  });
  it("원은 닫힌 한 줄, 반지름이 맞다", () => {
    const { lines } = plot("x^2+y^2=9");
    expect(lines.length).toBe(1);
    for (const [x, y] of lines[0]) expect(Math.hypot(x - 360, y - 360)).toBeCloseTo(216, 0);
    expect(Math.hypot(lines[0][0][0] - lines[0].at(-1)![0], lines[0][0][1] - lines[0].at(-1)![1])).toBeLessThan(6);
  });
  it("쌍곡선 두 줄, 무한대를 건너는 곳은 줄이 아니다", () => {
    expect(plot("x^2 - y^2 = 1").lines.length).toBe(2);
    expect(contour((x) => 1 / x, { view: DEFAULT_VIEW, W: 720, H: 720 }, false).lines.length).toBe(0);
  });
  it("부등식의 영역 넓이", () => {
    const d = plot("x^2+y^2 < 4").area!;
    // path 넓이 (모두 같은 방향의 조각)
    let area = 0;
    for (const sub of d.split("M").filter(Boolean)) {
      const pts: [number, number][] = [];
      let [cx, cy] = [0, 0];
      for (const m of sub.matchAll(/([HVL]?)(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
        if (m[1] === "H") cx = Number(m[2]);
        else if (m[1] === "V") cy = Number(m[2]);
        else [cx, cy] = [Number(m[2]), Number(m[3])];
        pts.push([cx, cy]);
      }
      pts.forEach(([x, y], i) => (area += (x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y) / 2));
    }
    expect(area / 72 ** 2).toBeCloseTo(4 * Math.PI, 1);
  });
  it("x = f(y)와 점", () => {
    const { lines } = plot("x = 2");
    expect(lines[0].every((p) => Math.abs(p[0] - 504) < 1e-6)).toBe(true);
    expect(plot("B(1, 2)").point).toEqual([432, 216]);
  });
  it("문자 값", () => {
    const [l] = plot("ax", { params: { a: 0 } }).lines;
    expect(l.every((p) => p[1] === 360)).toBe(true);
  });
  it("눈금 간격과 π 분수", () => {
    expect(niceStep(10, 720, 52)).toBe(1);
    expect(niceStep(100, 720, 52)).toBe(10);
    expect(niceStep(0.3, 720, 52)).toBeCloseTo(0.05);
    expect(piFraction((3 * Math.PI) / 2)).toEqual([3, 2]);
    expect(piFraction(-Math.PI)).toEqual([-1, 1]);
  });
  it("그림: 틀린 식은 빼고 까닭을, 색에 넣은 코드는 남지 않는다", () => {
    const g = graphSvg(spec({ items: [{ src: "x^2", color: "#1565c0" }, { src: "x +", color: "#d32f2f" }, { src: "", color: "#000000" }, { src: "A(1,2)", color: '"/><script>' }] }));
    expect(g.errors).toEqual([null, "식이 끝나지 않았습니다", null, null]);
    expect(g.svg).not.toContain("<script");
    expect(g.svg.match(/stroke="#1565c0"/g)?.length).toBe(1);
    expect(graphSize(spec({ view: [0, 10, 0, 5] })).height).toBe(360);
  });
  it("값이 끝없이 바뀌는 식도 금방 끝난다", () => {
    const t = performance.now();
    plot("sin(1/x)");
    plot("sin(1000x)");
    sampleCurve(() => Math.random() * 10 - 5, -5, 5, { view: DEFAULT_VIEW, W: 720, H: 720 });
    expect(performance.now() - t).toBeLessThan(2500);
  });
});
