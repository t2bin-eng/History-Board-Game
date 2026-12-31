import { describe, expect, it } from "vitest";
import { cleanQuery, DEFAULT_PREFS, ENGINES, MIN_H, MIN_W, parsePrefs, QUERY_MAX, searchUrl } from "./webSearch";

describe("팝업 검색창", () => {
  it("서비스마다 찾을 말을 담은 주소", () => {
    expect(searchUrl("google", "갑신정변 원인")).toBe("https://www.google.com/search?q=%EA%B0%91%EC%8B%A0%EC%A0%95%EB%B3%80%20%EC%9B%90%EC%9D%B8&hl=ko&safe=active");
    for (const e of ENGINES.filter((x) => x.url)) {
      const u = new URL(searchUrl(e.id, "a&b=c #1")!);
      expect(u.protocol).toBe("https:");
      // 기호가 주소를 깨지 않고 그대로 간다
      expect(decodeURIComponent(u.href)).toContain("a&b=c #1");
    }
    expect(new URL(searchUrl("naver", "a&b=c #1")!).searchParams.get("query")).toBe("a&b=c #1");
  });
  it("모르는 서비스는 구글, 빈 말은 열지 않음", () => {
    expect(searchUrl("bing" as never, "x")).toContain("google.com");
    expect(searchUrl("google", "  \n ")).toBeNull();
  });
  it("영어사전은 앱 안에서 찾으므로 주소가 없다", () => {
    expect(searchUrl("en", "treaty")).toBeNull();
    expect(parsePrefs('{"engine":"en"}').engine).toBe("en");
  });
  it("주소를 쓰면 그 주소를 연다 (말 속의 주소는 찾을 말)", () => {
    expect(searchUrl("google", " https://db.history.go.kr/item ")).toBe("https://db.history.go.kr/item");
    expect(searchUrl("google", "https://a.kr 무엇")).toContain("google.com/search");
    expect(searchUrl("google", "javascript:alert(1)")).toContain("google.com/search");
  });
  it("글상자의 긴 글은 앞부분만, 줄 바꿈은 띄어쓰기로", () => {
    expect(cleanQuery("을미\n\n 개혁 ")).toBe("을미 개혁");
    expect(cleanQuery("가".repeat(500)).length).toBe(QUERY_MAX);
  });
  it("기기 설정: 깨졌거나 이상한 값은 기본으로", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs("{oops")).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{"engine":"x","w":10,"h":"9"}')).toEqual({ engine: "google", w: MIN_W, h: DEFAULT_PREFS.h });
    expect(parsePrefs('{"engine":"naver","w":700,"h":100}')).toEqual({ engine: "naver", w: 700, h: MIN_H });
  });
});
