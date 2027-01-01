import { describe, expect, it } from "vitest";
import { findPlace, placeOf, PLACES } from "./places";
import {
  buildTimeline,
  byTime,
  checkOrder,
  chunksOf,
  dayText,
  dropOwn,
  eventsInLine,
  eventsOnPage,
  ghosts,
  guessRegions,
  joinTimeline,
  keyOf,
  moveTimeline,
  parseWhen,
  pickOrder,
  readTimeline,
  suggest,
  tidyPrefs,
  whenText,
  withFix,
  withLink,
  withOut,
  withOwn,
  yearLabel,
  yearsIn,
  type Chunk,
  type PageFound,
  type TimelinePrefs,
  type TimeSource,
} from "./timeline";
import { REF, squeeze } from "./timelineRef";
import type { Page } from "./types";

/** "1840 제1차 아편 전쟁" 꼴로 */
const read = (line: string, before = "", after = "") => eventsInLine(line, before, after).map((e) => `${yearLabel(e)} ${e.t}`);

describe("참고 자료", () => {
  it("때가 바르고, 나라와 지명이 앱의 목록에 있다", () => {
    expect(REF.length).toBeGreaterThan(400);
    for (const e of REF) {
      expect(e.r.length, e.t).toBeGreaterThan(0);
      if (e.y2 !== undefined) expect(e.y2, e.t).toBeGreaterThan(e.y);
      if (e.m) expect(e.m).toBeLessThanOrEqual(12);
      if (e.p) expect(placeOf(e.p), e.t).not.toBeNull();
    }
    const seen = REF.map((e) => keyOf(e.y, e.t));
    expect(seen.filter((k, i) => seen.indexOf(k) !== i)).toEqual([]);
    for (const p of PLACES) expect(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180, p.name).toBe(true);
  });
  it("글에서 지명을 찾는다 (흔한 낱말의 조각은 아니다)", () => {
    expect(findPlace("난징 조약")).toBe("난징");
    expect(findPlace("한양 천도")).toBe("서울");
    expect(findPlace("왕권 강화 정책")).toBeUndefined();
    expect(findPlace("다른 나라의 개혁")).toBeUndefined();
    expect(findPlace("전주 화약")).toBe("전주");
  });
});

describe("연도 찾기", () => {
  const ys = (s: string) => yearsIn(s).map((h) => `${h.y}${h.y2 ? `~${h.y2}` : ""}${h.m ? `.${h.m}` : ""}${h.d ? `.${h.d}` : ""}`);
  it("여러 가지로 적은 연도", () => {
    expect(ys("1840년 아편 전쟁")).toEqual(["1840"]);
    expect(ys("임진왜란(1592~1598)")).toEqual(["1592~1598"]);
    expect(ys("임진왜란(1592∼98)")).toEqual(["1592~1598"]);
    expect(ys("기원전 221년 진의 통일")).toEqual(["-221"]);
    expect(ys("포에니 전쟁(기원전 264~기원전 146)")).toEqual(["-264~-146"]);
    expect(ys("포에니 전쟁(기원전 264~146)")).toEqual(["-264~-146"]);
    expect(ys("3·1 운동(1919. 3. 1.)")).toEqual(["1919.3.1"]);
    expect(ys("1910. 8. 29. 국권 피탈")).toEqual(["1910.8.29"]);
    expect(ys("1945년 8월 15일 광복")).toEqual(["1945.8.15"]);
    expect(ys("1592년부터 1598년까지")).toEqual(["1592~1598"]);
    expect(ys("- 1876 강화도 조약")).toEqual(["1876"]);
    expect(ys("1930년대 민족 말살 통치")).toEqual(["1930~1939"]);
    expect(ys("갑오개혁(1894)과 을미개혁(1895)")).toEqual(["1894", "1895"]);
  });
  it("연도가 아닌 수", () => {
    for (const s of ["100년 동안 이어진 전쟁", "500년간 유지된 왕조", "10년 뒤", "30년 전쟁의 결과", "7년 전쟁", "2024학년도 1학기", "(1) 배경", "(12) 결과", "1000명의 군사", "35쪽", "3.14", "1,840원", "9주 5소경", "제2차", "010-1234-5678", "건국 600주년", "300년 만에", "1000년 전"]) expect(ys(s), s).toEqual([]);
  });
});

describe("사건 이름 뽑기", () => {
  it("연도가 앞에 있는 메모", () => {
    expect(read("1840년 아편 전쟁")).toEqual(["1840~1842 제1차 아편 전쟁"]);
    expect(read("1842: 난징 조약")).toEqual(["1842 난징 조약"]);
    expect(read("• 1876 강화도 조약 체결")).toEqual(["1876 강화도 조약"]);
    expect(read("1882년 임오군란 → 1884년 갑신정변")).toEqual(["1882 임오군란", "1884 갑신정변"]);
    expect(read("1839 임칙서 파견")).toEqual(["1839 임칙서 파견"]);
    expect(read("676년 삼국 통일")).toEqual(["676 신라의 삼국 통일"]);
    expect(read("1894년 전주 화약")).toEqual(["1894 전주 화약"]);
  });
  it("괄호 연도는 앞의 말", () => {
    expect(read("영국은 제1차 아편 전쟁(1840~1842)에서 승리하여 난징 조약(1842)을 맺었다.")).toEqual(["1840~1842 제1차 아편 전쟁", "1842 난징 조약"]);
    expect(read("세종은 훈민정음을 창제하였다(1443).")).toEqual(["1443 훈민정음 창제"]);
    expect(read("조선 의용대 화북 지대 결성(1941)")).toEqual(["1941 조선 의용대 화북 지대 결성"]);
    expect(read("일본은 대한 제국의 외교권을 빼앗는 을사늑약(1905)을 강요하였다.")).toEqual(["1905 을사늑약"]);
    expect(read("베이징 조약(1860) 이후 연해주를 차지하였다.")).toEqual(["1860 베이징 조약"]);
    expect(read("조·일 무역 규칙(1876)")).toEqual(["1876 조·일 무역 규칙"]);
    expect(read("(난징 조약, 1842)")).toEqual(["1842 난징 조약"]);
  });
  it("문장에서", () => {
    expect(read("1840년에 영국이 청을 공격하여 아편 전쟁이 일어났다.")).toEqual(["1840~1842 제1차 아편 전쟁"]);
    expect(read("1863년에 고종이 즉위하자 흥선 대원군이 권력을 장악하였다.")).toEqual(["1863 고종 즉위"]);
    expect(read("1885년 영국은 러시아의 남하를 막는다는 구실로 거문도를 점령하였다.")).toEqual(["1885~1887 영국의 거문도 점령"]);
    expect(read("1842년 아편 전쟁에서 패한 청은 난징 조약을 체결하였다.")).toEqual(["1842 난징 조약"]);
    expect(read("이에 청은 임칙서를 광저우로 보내 아편을 몰수하였다(1839).")).toEqual(["1839 아편 몰수"]);
    expect(read("서재필은 1896년 독립신문을 창간하고 독립 협회를 창립하였다.")).toEqual(["1896 독립신문 창간", "1896 독립 협회 창립"]);
    expect(read("구식 군인들은 차별 대우에 반발하여 임오군란을 일으켰다(1882).")).toEqual(["1882 임오군란"]);
    expect(read("강화도 조약(조·일 수호 조규)을 체결하였다(1876).")).toEqual(["1876 강화도 조약"]);
    expect(read("박정희 정부는 1973년 긴급 조치 관련 법을 제정하였다.")).toEqual(["1973 긴급 조치 관련 법 제정"]);
    expect(read("흥선 대원군은 전국에 척화비를 세웠다(1871).")).toEqual(["1871 척화비 세움"]);
    expect(read("장수왕은 427년 평양으로 천도하고 남진 정책을 추진하였다.")).toEqual(["427 평양 천도"]);
    expect(read("신라 진흥왕은 한강 유역을 차지하였다(553).")).toEqual(["553 한강 유역 차지"]);
    expect(read("1206년 테무친은 쿠릴타이에서 칭기즈 칸으로 추대되었다.")).toEqual(["1206 칭기즈 칸으로 추대"]);
    expect(read("프랑스 혁명 정부는 1793년 루이 16세를 처형하였다.")).toEqual(["1793 루이 16세 처형"]);
    expect(read("1873년 최익현의 상소를 계기로 고종이 직접 정치를 하게 되었다.")).toEqual([]);
    expect(read("1920년대 후반 사회주의 사상이 확산되었다.")).toEqual(["1920년대 사회주의 사상 확산"]);
    expect(read("쿠빌라이 칸은 1271년에 국호를 원으로 바꾸고 1279년에는 남송을 멸망시켰다.")).toEqual(["1271 원 건국", "1279 남송 멸망"]);
    expect(read("Q. 1876년에 조선이 일본과 맺은 조약은?")).toEqual([]);
  });
  it("띄어쓰기를 제어 문자로 적은 PDF, 따로 떨어진 괄호 연도", () => {
    const run = (text: string, x0: number, y0 = 0.2) => ({ text, x0, x1: x0 + text.length * 0.02, y0, y1: y0 + 0.02 });
    const chunks = chunksOf([run("강화도", 0.1), run("\u0001", 0.16), run("조약", 0.18), run("\u0001", 0.22), run("(1876)", 0.24)], 0.7);
    expect(chunks.map((c) => c.text)).toEqual(["강화도 조약 (1876)"]);
    expect(eventsOnPage([{ ...run("2. 강화도 조약", 0.1), x1: 0.3 }, run("(1876)", 0.34), run("배경", 0.12, 0.25)]).map((e) => [e.y, e.t, !!e.ref])).toEqual([[1876, "강화도 조약", true]]);
  });
  it("수업 메모에서 쓰는 여러 꼴", () => {
    expect(read("[1919] 3·1 운동")).toEqual(["1919 3·1 운동"]);
    expect(read("제1차 갑오개혁(1894. 7.~1894. 11.)")).toEqual(["1894 갑오개혁"]);
    expect(read("B.C. 221 진(秦) 통일 → B.C. 202 한(漢) 건국")).toEqual(["기원전 221 진의 중국 통일", "기원전 202 한 건국"]);
    expect(read("효종 4년(1653) 하멜 일행이 제주도에 표류")).toEqual(["1653 하멜 표류"]);
    expect(read("1689년(숙종 15) 기사환국으로 남인이 집권")).toEqual(["1689 기사환국"]);
    expect(read("① 1905년: 을사늑약 ② 1907년: 고종 강제 퇴위 ③ 1909년: 남한 대토벌 작전")).toEqual(["1905 을사늑약", "1907 고종 강제 퇴위", "1909 남한 대토벌 작전"]);
    expect(read("1920년대 농민 운동: 암태도 소작 쟁의(1923~1924)")).toEqual(["1920년대 농민 운동", "1923~1924 암태도 소작 쟁의"]);
  });
  it("줄이 바뀌며 끊긴 이름", () => {
    expect(read("1840년 영국이 청을 공격하면서 아편 전", "", "쟁이 시작되었다.")).toEqual(["1840~1842 제1차 아편 전쟁"]);
    expect(read("약(1842)을 맺었다.", "그 결과 청은 난징 조", "")).toEqual(["1842 난징 조약"]);
  });
  it("사람의 나고 죽은 때·재위·책의 연도는 사건이 아니다", () => {
    for (const s of ["이순신(1545~1598)", "세종(재위 1418~1450)", "조선(1392~1910)", "홍길동(2019)", "2025년 3월 10일 (월)", "출처: 국사편찬위원회(2021)", "1840년"]) expect(read(s), s).toEqual([]);
  });
});

const chunk = (text: string, x0: number, y0: number, w = text.length * 0.016, box?: string): Chunk => ({ text, x0, x1: x0 + w, y0, y1: y0 + 0.014, ...(box ? { box } : {}) });
const page = (chunks: Chunk[]) => eventsOnPage(chunks).map((e) => `${yearLabel(e)} ${e.t}`);

describe("쪽에서 찾기", () => {
  it("연도 칸이 따로 있는 표", () => {
    const got = page([chunk("1851", 0.1, 0.1), chunk("태평천국 운동", 0.25, 0.1), chunk("1861", 0.1, 0.14), chunk("양무운동", 0.25, 0.14), chunk("1898년", 0.1, 0.18), chunk("변법자강 운동", 0.25, 0.18), chunk("입헌 군주제 지향", 0.6, 0.18)]);
    expect(got).toEqual(["1851~1864 태평천국 운동", "1861 양무운동 시작", "1898 변법자강 운동"]);
  });
  it("가로 연표: 연도 아래에 사건", () => {
    const got = page([chunk("1875", 0.1, 0.1), chunk("1876", 0.4, 0.1), chunk("1882", 0.7, 0.1), chunk("운요호 사건", 0.07, 0.125), chunk("강화도 조약", 0.37, 0.125), chunk("임오군란", 0.69, 0.125)]);
    expect(got).toEqual(["1875 운요호 사건", "1876 강화도 조약", "1882 임오군란"]);
  });
  it("글자 토막을 줄과 칸으로 잇는다", () => {
    const runs = [chunk("1840년", 0.1, 0.1, 0.06), chunk("아편", 0.165, 0.101, 0.03), chunk("전쟁", 0.2, 0.1, 0.03), chunk("오른쪽 단", 0.6, 0.1, 0.1)];
    expect(chunksOf(runs, 0.707).map((c) => c.text)).toEqual(["1840년 아편 전쟁", "오른쪽 단"]);
  });
  it("찾은 자리는 그 줄", () => {
    const [e] = eventsOnPage([chunk("1851", 0.1, 0.1), chunk("태평천국 운동", 0.25, 0.1)]);
    expect(e.area.x).toBeCloseTo(0.1);
    expect(e.area.x + e.area.w).toBeGreaterThan(0.3);
  });
});

describe("나라", () => {
  it("이름과 줄에서 짐작한다", () => {
    expect(guessRegions("조선 의용대 화북 지대 결성")[0]).toBe("kr");
    expect(guessRegions("영국의 인도 지배")).toEqual(["eu", "as"]);
    expect(guessRegions("청·일 수호 조규")).toEqual(["cn", "jp"]);
    expect(guessRegions("보호국 선언", "프랑스가 베트남을")).toHaveLength(1);
    expect(guessRegions("제국주의 확산")).toEqual([]);
  });
});

const blank = (id: string, more: Partial<Page> = {}): Page => ({ id, kind: "blank", background: "plain", aspect: 0.7, ...more }) as Page;
const src = (id: string, pages: { id: string; lines: (string | [string, string])[]; more?: Partial<Page> }[], timeline?: TimelinePrefs, hidden: string[] = []): TimeSource => ({
  doc: { id, title: `문서 ${id}`, pages: pages.map((p) => blank(p.id, p.more)), hidden, ...(timeline ? { timeline } : {}) },
  found: new Map<string, PageFound[]>(pages.map((p) => [p.id, eventsOnPage(p.lines.map((l, i) => (typeof l === "string" ? chunk(l, 0.1, 0.1 + i * 0.1) : chunk(l[1], 0.1, 0.1 + i * 0.1, undefined, l[0]))))])),
});

describe("연표로 묶기", () => {
  it("때 순서로, 같은 해의 같은 이름은 하나로", () => {
    const t = buildTimeline([src("a", [{ id: "p1", lines: ["1842년 난징 조약", "1840년 아편 전쟁"] }, { id: "p2", lines: ["제1차 아편 전쟁(1840~1842)", "공행 폐지 요구 회담(1841)", "공행 폐지 요구 회담 개최(1841)"] }])]);
    expect(t.events.map((e) => e.t)).toEqual(["제1차 아편 전쟁", "공행 폐지 요구 회담", "난징 조약"]);
    expect(t.events[0].spots.map((s) => s.pageNo)).toEqual([1, 2]);
    expect(t.events[0].r).toEqual(["cn", "eu"]);
    expect(t.events[0].p).toBe("광저우");
  });
  it("숨긴 쪽의 번호, 여러 문서", () => {
    const t = buildTimeline([src("a", [{ id: "p1", lines: ["1840년 아편 전쟁"] }, { id: "p2", lines: ["1842년 난징 조약"] }], undefined, ["p1"]), src("b", [{ id: "q1", lines: ["1842년 난징 조약"] }])]);
    expect(t.events[0].spots[0].pageNo).toBeNull();
    expect(t.events[1].spots.map((s) => `${s.docId}${s.pageNo}`)).toEqual(["a1", "b1"]);
  });
  it("고치기·빼기·되돌리기", () => {
    const pages = [{ id: "p1", lines: ["1841년 삼원리 항쟁", "1842년 난징 조약"] }];
    const key = keyOf(1841, "삼원리 항쟁");
    const fixed = buildTimeline([src("a", pages, withFix({}, key, { t: "싼위안리 항쟁", y2: 0, r: ["cn"], p: "광저우" }))]);
    expect(fixed.events[0]).toMatchObject({ key, t: "싼위안리 항쟁", r: ["cn"], p: "광저우" });
    const out = withOut({}, key, true);
    const less = buildTimeline([src("a", pages, out)]);
    expect(less.events.map((e) => e.t)).toEqual(["난징 조약"]);
    expect(less.out).toEqual([{ key, t: "삼원리 항쟁", y: 1841, docs: ["a"] }]);
    expect(tidyPrefs(withOut(out, key, false))).toBeUndefined();
  });
  it("직접 넣은 사건과 이은 것", () => {
    let prefs = withOwn({}, { id: "e1", y: 1839, t: "임칙서의 아편 몰수", page: "p1", area: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 } });
    const war = keyOf(1840, "제1차 아편 전쟁");
    prefs = withLink(prefs, "own:e1", war, true);
    const t = buildTimeline([src("a", [{ id: "p1", lines: ["1840년 아편 전쟁"] }], prefs)]);
    expect(t.events.map((e) => e.key)).toEqual(["own:e1", war]);
    expect(t.events[0]).toMatchObject({ r: ["cn", "eu"], own: { docId: "a", id: "e1" } });
    expect(t.links).toEqual([{ from: "own:e1", to: war, docs: ["a"] }]);
    // 거꾸로 이으면 바뀌고, 지우면 함께 없어진다
    expect(withLink(prefs, war, "own:e1", true).links).toEqual([[war, "own:e1"]]);
    expect(tidyPrefs(dropOwn(prefs, "e1"))).toBeUndefined();
    // 쪽이 없어지면 사건은 남고 자리만 없다
    expect(buildTimeline([src("a", [{ id: "p9", lines: [] }], prefs)]).events[0].spots).toEqual([]);
  });
  it("글상자 화살표는 인과로", () => {
    const arrows = [{ id: "w", from: "b1", to: "b2", color: "#111" }, { id: "x", from: "b2", to: "b9", color: "#111" }];
    const t = buildTimeline([src("a", [{ id: "p1", lines: [["b1", "1840년 아편 전쟁"], ["b2", "1842년 난징 조약"]], more: { arrows } as Partial<Page> }])]);
    expect(t.links).toEqual([{ from: keyOf(1840, "제1차 아편 전쟁"), to: keyOf(1842, "난징 조약"), drawn: true }]);
  });
  it("나라를 모르는 사건은 문서의 대부분이 한 나라 것일 때만 그 나라로", () => {
    const kr = buildTimeline([src("a", [{ id: "p1", lines: ["1882년 임오군란", "1884년 갑신정변", "1894년 갑오개혁", "1885년 배재 학당 설립"] }])]);
    expect(kr.events.find((e) => e.t.includes("배재"))?.r).toEqual(["kr"]);
    const mix = buildTimeline([src("a", [{ id: "p1", lines: ["1840년 아편 전쟁", "1853년 페리 내항", "1885년 배재 학당 설립"] }])]);
    expect(mix.events.find((e) => e.t.includes("배재"))?.r).toEqual([]);
  });
  it("같은 때 다른 나라: 노트에 있는 것은 빼고 가까운 때만", () => {
    const t = buildTimeline([src("a", [{ id: "p1", lines: ["1840년 아편 전쟁", "1842년 난징 조약"] }])]);
    const g = ghosts(t.events, 10).map((e) => e.t);
    expect(g).toContain("2월 혁명");
    expect(ghosts(t.events).map((e) => e.t)).not.toContain("2월 혁명");
    expect(g).not.toContain("난징 조약");
    expect(g).not.toContain("메이지 유신");
    expect(ghosts([])).toEqual([]);
  });
});

describe("때 쓰기와 읽기", () => {
  it("칸에 쓴 때", () => {
    expect(parseWhen("1840")).toEqual({ y: 1840 });
    expect(parseWhen("1840~1842년")).toEqual({ y: 1840, y2: 1842 });
    expect(parseWhen("1592-98")).toEqual({ y: 1592, y2: 1598 });
    expect(parseWhen("기원전 221년")).toEqual({ y: -221 });
    expect(parseWhen("기원전 264~146")).toEqual({ y: -264, y2: -146 });
    expect(parseWhen("1919.3.1")).toEqual({ y: 1919, m: 3, d: 1 });
    expect(parseWhen("1919년 3월 1일")).toEqual({ y: 1919, m: 3, d: 1 });
    for (const s of ["", "아편", "0", "1840~1830", "1919.13", "99999"]) expect(parseWhen(s), s).toBeNull();
  });
  it("보이는 글과 고칠 글은 서로 오간다", () => {
    for (const w of [{ y: 1840 }, { y: 1840, y2: 1842 }, { y: -221 }, { y: -264, y2: -146 }, { y: 1919, m: 3, d: 1 }, { y: 1930, y2: 1939 }]) expect(parseWhen(whenText(w)), whenText(w)).toEqual(w);
    expect(yearLabel({ y: 1930, y2: 1939 })).toBe("1930년대");
    expect(yearLabel({ y: -264, y2: -146 })).toBe("기원전 264~146");
    expect(dayText({ y: 1919, m: 3, d: 1 })).toBe("3월 1일");
  });
  it("이름으로 참고 사건 찾기", () => {
    expect(suggest("난징 조")[0]).toMatchObject({ y: 1842, t: "난징 조약" });
    expect(suggest("을사조약")[0].t).toBe("을사늑약");
    expect(suggest("가")).toEqual([]);
  });
});

describe("저장·합치기", () => {
  it("틀린 값은 버린다", () => {
    expect(readTimeline(null)).toBeUndefined();
    expect(readTimeline({ own: [{ id: "a", y: 0, t: "x" }, { id: "b", y: 1840, t: "아편 전쟁", y2: 1830, r: ["cn", "zz"], area: { x: 0, y: 0, w: 0, h: 1 } }], fix: { k: { y: 1.5 }, j: { t: "이름", y2: 0 } }, out: [1, "o"], links: [["a", "a"], ["a", "b"], ["a"]] })).toEqual({
      own: [{ id: "b", y: 1840, t: "아편 전쟁", r: ["cn"] }],
      fix: { j: { t: "이름", y2: 0 } },
      out: ["o"],
      links: [["a", "b"]],
    });
  });
  it("문서를 합치면 id를 새로, 쪽 id는 바뀐 대로", () => {
    let n = 0;
    const p: TimelinePrefs = { own: [{ id: "e", y: 1840, t: "가", page: "p1", area: { x: 0, y: 0, w: 1, h: 1 } }, { id: "f", y: 1841, t: "나", page: "gone" }], links: [["own:e", "own:f"], ["own:e", "1842:난징조약"]] };
    const moved = moveTimeline(p, (id) => (id === "p1" ? "q1" : undefined), () => `n${++n}`);
    expect(moved).toEqual({ own: [{ id: "n1", y: 1840, t: "가", page: "q1", area: { x: 0, y: 0, w: 1, h: 1 } }, { id: "n2", y: 1841, t: "나" }], links: [["own:n1", "own:n2"], ["own:n1", "1842:난징조약"]] });
    expect(joinTimeline({ out: ["a"] }, { out: ["a", "b"], fix: { k: { y: 1 } } })).toEqual({ out: ["a", "b"], fix: { k: { y: 1 } } });
  });
});

describe("순서 맞추기", () => {
  const ev = (y: number, t: string, m?: number) => ({ key: keyOf(y, t), y, t, r: [], spots: [], ...(m ? { m } : {}) });
  const list = Array.from({ length: 20 }, (_, i) => ev(1800 + i * 5, `사건 ${squeeze(String(i))}`));
  it("해가 다른 다섯을 섞어서, 맞는 차례로는 내지 않는다", () => {
    for (let k = 0; k < 50; k++) {
      const got = pickOrder(list, 5);
      expect(new Set(got.map((e) => e.y)).size).toBe(5);
      expect([...got].sort(byTime)).not.toEqual(got);
    }
    expect(pickOrder([ev(1840, "가")], 5)).toHaveLength(1);
  });
  it("같은 해면 어느 쪽이 먼저든 맞다. 월이 둘 다 있으면 견준다", () => {
    expect(checkOrder([ev(1894, "가"), ev(1894, "나", 3), ev(1895, "다")])).toEqual([true, true, true]);
    expect(checkOrder([ev(1894, "나", 7), ev(1894, "가", 3)])).toEqual([false, false]);
    expect(checkOrder([ev(1895, "다"), ev(1894, "가")])).toEqual([false, false]);
  });
});
