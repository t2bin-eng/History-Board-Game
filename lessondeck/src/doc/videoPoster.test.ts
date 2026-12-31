import { describe, expect, it } from "vitest";
import { knownVideo, videoLink } from "./videoLink";
import { fallbackTitle, readOg } from "./videoPoster";

describe("인터넷 영상의 장면 그림·제목 (v0.82)", () => {
  it("대표 그림·제목을 읽는다 (상대 주소·특수 문자·따옴표)", () => {
    const html = `<head><title>창 제목</title><meta content="갑오개혁 &amp; 을미사변 &#39;1895&#39;" property="og:title"/><meta property='og:image' content='/img/a.jpg?x=1&amp;y=2'></head>`;
    expect(readOg(html, "https://tv.naver.com/v/1")).toEqual({ title: "갑오개혁 & 을미사변 '1895'", thumbnail_url: "https://tv.naver.com/img/a.jpg?x=1&y=2" });
  });
  it("https가 아닌 그림은 쓰지 않고, og가 없으면 창 제목", () => {
    const html = `<title>수업 영상</title><meta property="og:image" content="http://a.kr/x.png">`;
    expect(readOg(html, "https://a.kr/")).toEqual({ title: "수업 영상", thumbnail_url: undefined });
    expect(readOg(`<meta property="og:image" content="file:///etc/x.png">`, "https://a.kr/").thumbnail_url).toBeUndefined();
  });
  it("제목을 모르면 파일 이름·사이트 이름", () => {
    expect(fallbackTitle(knownVideo("https://a.kr/v/%EB%8F%99%ED%95%99.mp4?t=1")!)).toBe("동학");
    expect(fallbackTitle(knownVideo("https://youtu.be/aqz-KE-bpKQ")!)).toBe("유튜브 영상");
    expect(fallbackTitle(videoLink("https://www.example.kr/watch/3")!)).toBe("example.kr");
  });
});
