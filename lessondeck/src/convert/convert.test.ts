import { describe, expect, it } from "vitest";
import { cutPages } from "./flow";
import { groupColumns, rowChunks } from "./grid";
import { formatCode, formatValue } from "./numberFormat";
import { textOps } from "./pagePdf";
import { toIndexed, xmlSafe } from "./raster";
import { svgRuns } from "./svgRuns";
import { csvGrid, decodeText, parseCsv } from "./text";
import { cellAt, tinted } from "./xlsx";

describe("쪽 나누기 (v0.82)", () => {
  const lines = (n: number, h = 20) => Array.from({ length: n }, (_, i) => ({ top: i * h, bottom: i * h + h }));
  it("글줄을 자르지 않는다", () => {
    const p = cutPages(lines(12), 0, 240, 110);
    expect(p.map((s) => [s.top, s.bottom])).toEqual([
      [0, 100],
      [100, 200],
      [200, 240],
    ]);
  });
  it("한 쪽에 들어가면 그대로, 쪽 사이 빈칸은 넘긴다", () => {
    expect(cutPages(lines(3), 0, 60, 100)).toEqual([{ top: 0, bottom: 60 }]);
    const p = cutPages([{ top: 0, bottom: 90 }, { top: 140, bottom: 200 }], 0, 200, 100);
    expect(p[1].top).toBe(140);
  });
  it("그림이 걸치면 다음 쪽으로 넘기고, 한 쪽보다 큰 것은 자른다", () => {
    expect(cutPages([...lines(3), { top: 60, bottom: 130 }], 0, 130, 100).map((s) => s.top)).toEqual([0, 60]);
    const big = cutPages([{ top: 0, bottom: 350 }], 0, 350, 100);
    expect(big.length).toBe(4);
    expect(big[3].bottom).toBe(350);
  });
  it("쪽수 한도에서 멈춘다", () => {
    expect(cutPages(lines(1000), 0, 20000, 100, 5).length).toBe(5);
  });
});

describe("쪽 그림과 글자", () => {
  it("비슷한 색을 묶어 256가지 안이면 팔레트", () => {
    const px = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255, 254, 255, 255, 255, 200, 30, 30, 255]);
    const r = toIndexed(px)!;
    expect([...r.index]).toEqual([0, 1, 0, 2]);
    expect([...r.palette]).toEqual([255, 255, 255, 0, 0, 0, 200, 30, 30]);
    const many = new Uint8ClampedArray(4 * 4096);
    for (let i = 0; i < 4096; i++) many.set([(i & 31) * 8, ((i >> 5) & 31) * 8, (i >> 10) * 8, 255], i * 4);
    expect(toIndexed(many)).toBeNull();
  });
  it("XML에 쓸 수 없는 글자를 뺀다", () => {
    expect(xmlSafe("가\u0000\u000b나\ud800다😀\n")).toBe("가나�다😀\n");
  });
  it("보이지 않는 글자: 유니코드 번호와 가로 배율", () => {
    const ops = textOps([{ text: "가A", x: 100, y: 50, w: 40, size: 20 }, { text: "  ", x: 0, y: 0, w: 5, size: 5 }], 0.75, 600);
    expect(ops).toContain("3 Tr");
    expect(ops).toContain("<ac000041> Tj");
    expect(ops).toContain("100 Tz 1 0 0 1 75 562.5 Tm");
    expect(ops.match(/Tj/g)!.length).toBe(1);
  });
  it("한글 문서의 낱글자를 줄로 묶는다", () => {
    const t = (x: number, y: number, c: string) => `<text transform="translate(${x},${y}) scale(0.97,1)" font-size="15" fill="#000">${c}</text>`;
    const r = svgRuns(t(100, 50, "사") + t(114, 50, "회") + t(136, 50, "문") + t(100, 80, "&lt;") + `<text x="300" y="80" font-size="15">끝</text>`);
    expect(r.map((x) => x.text)).toEqual(["사회 문", "<", "끝"]);
    expect(r[0].x).toBe(100);
  });
});

describe("엑셀·CSV", () => {
  it("칸 이름과 밝기", () => {
    expect(cellAt("A1")).toEqual([0, 0]);
    expect(cellAt("AB12")).toEqual([27, 11]);
    expect(tinted("4472C4", 0.8)).toBe("#dae3f3");
    expect(tinted("FFFFFF", -0.5)).toBe("#808080");
  });
  it("숫자 서식", () => {
    const f = (v: number, c: string) => formatValue(v, c);
    expect(f(1234567.891, "#,##0")).toBe("1,234,568");
    expect(f(0.256, "0.0%")).toBe("25.6%");
    expect(f(-1200, "#,##0;[Red]-#,##0")).toBe("-1,200");
    expect(f(95, '0"점"')).toBe("95점");
    expect(f(3, "000")).toBe("003");
    expect(f(2.5, "0.##")).toBe("2.5");
    expect(f(2, "0.##")).toBe("2");
    expect(f(0.1 + 0.2, "General")).toBe("0.3");
    expect(f(1500, '_-"₩"* #,##0_-')).toBe(" ₩1,500 ");
    expect(f(-5, "0.0")).toBe("-5.0");
  });
  it("날짜 서식 (엑셀은 1900년부터 센 날수)", () => {
    expect(formatValue(46022, "yyyy-mm-dd")).toBe("2025-12-31");
    expect(formatValue(46022, 'yyyy"년" m"월" d"일" aaaa')).toBe("2025년 12월 31일 수요일");
    expect(formatValue(46022.5625, "yyyy/mm/dd h:mm AM/PM")).toBe("2025/12/31 1:30 오후");
    expect(formatValue(0.4375, "hh:mm")).toBe("10:30");
    expect(formatValue(46022, formatCode(14, new Map()))).toBe("2025-12-31");
    expect(formatValue(1.5, "[h]:mm")).toBe("36:00");
  });
  it("CSV: 따옴표·줄바꿈·세미콜론·탭", () => {
    expect(parseCsv('이름,말\r\n"김, 하나","그는 ""네""라고\n했다"\r\n')).toEqual([
      ["이름", "말"],
      ["김, 하나", '그는 "네"라고\n했다'],
    ]);
    expect(parseCsv("a;b;c\n1;2;3")[1]).toEqual(["1", "2", "3"]);
    expect(parseCsv("a\tb,c", "\t")).toEqual([["a", "b,c"]]);
    const g = csvGrid([["번호", "이름"], ["1", "홍길동"]]);
    expect(g.rows[0].cells[0]?.style).toContain("font-weight:700");
    expect(g.rows[1].cells[0]?.style).toContain("text-align:right");
  });
  it("한글 윈도우 글자(euc-kr)와 유니코드", () => {
    expect(decodeText(new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]).buffer)).toBe("한글");
    expect(decodeText(new TextEncoder().encode("한글").buffer as ArrayBuffer)).toBe("한글");
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x00, 0xac]).buffer)).toBe("가");
  });
  it("넓은 표는 열을 묶고, 합친 칸은 표 조각 사이에서 갈라지지 않는다", () => {
    expect(groupColumns([100, 100, 100], 210)).toEqual([[0, 2], [2, 3]]);
    expect(groupColumns([900, 50], 210)).toEqual([[0, 1], [1, 2]]);
    const rows = Array.from({ length: 12 }, () => ({ cells: [{ text: "" }] as { text: string; rowSpan?: number }[] }));
    rows[4].cells[0].rowSpan = 4;
    expect(rowChunks(rows, 5)).toEqual([[0, 8], [8, 12]]);
  });
});
