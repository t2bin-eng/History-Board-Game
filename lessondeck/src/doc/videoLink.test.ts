import { describe, expect, it } from "vitest";
import { toEmbeddableUrl, isMadeForEmbedding } from "./embed";
import { autoplayUrl, directMedia, knownVideo, videoAspect, videoLink } from "./videoLink";

describe("인터넷 영상 링크 (v0.82)", () => {
  it("유튜브: 여러 모양의 주소를 하나로, 쇼츠는 세로", () => {
    const v = knownVideo("https://youtu.be/aqz-KE-bpKQ?t=1m30s")!;
    expect(v.site).toBe("youtube");
    expect(v.url).toBe("https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=90s");
    expect(v.embed).toContain("youtube-nocookie.com/embed/aqz-KE-bpKQ");
    expect(knownVideo(v.url)!.youtube).toEqual({ videoId: "aqz-KE-bpKQ", start: 90, list: undefined });
    const s = knownVideo("youtube.com/shorts/aqz-KE-bpKQ")!;
    expect(s.vertical).toBe(true);
    expect(videoAspect(s)).toBeCloseTo(9 / 16);
  });

  it("비메오: 일부 공개 해시·채널·시작 시각", () => {
    expect(knownVideo("https://vimeo.com/76979871")!.embed).toBe("https://player.vimeo.com/video/76979871?dnt=1");
    expect(knownVideo("https://vimeo.com/76979871/abcdef1234")!.embed).toBe("https://player.vimeo.com/video/76979871?dnt=1&h=abcdef1234");
    expect(knownVideo("https://vimeo.com/channels/staffpicks/76979871#t=30s")!.embed).toBe("https://player.vimeo.com/video/76979871?dnt=1#t=30s");
    expect(knownVideo("https://player.vimeo.com/video/76979871?h=ab12cd34ef")!.embed).toContain("h=ab12cd34ef");
    expect(knownVideo("https://vimeo.com/about")).toBeNull();
  });

  it("데일리모션·네이버TV·TED·틱톡·구글 드라이브", () => {
    expect(knownVideo("https://www.dailymotion.com/video/x7tgad0_title")!.embed).toBe("https://geo.dailymotion.com/player.html?video=x7tgad0");
    expect(knownVideo("https://dai.ly/x7tgad0")!.id).toBe("x7tgad0");
    expect(knownVideo("https://tv.naver.com/v/12345678")!.embed).toBe("https://tv.naver.com/embed/12345678");
    expect(knownVideo("https://m.tv.naver.com/v/12345678")!.id).toBe("12345678");
    expect(knownVideo("https://www.ted.com/talks/ken_robinson_do_schools_kill_creativity?language=ko")!.embed).toBe("https://embed.ted.com/talks/lang/ko/ken_robinson_do_schools_kill_creativity");
    expect(knownVideo("https://www.tiktok.com/@user/video/6718335390845095173")!.embed).toBe("https://www.tiktok.com/player/v1/6718335390845095173");
    expect(knownVideo("https://drive.google.com/file/d/1AbC-d_E/view?usp=sharing")!.embed).toBe("https://drive.google.com/file/d/1AbC-d_E/preview");
  });

  it("영상·소리 파일 주소는 앱 플레이어로 (물음표 뒤는 보지 않음)", () => {
    expect(directMedia("https://example.com/a/clip.mp4?token=1")).toBe("video");
    expect(directMedia("https://example.com/%EC%98%81%EC%83%81.webm")).toBe("video");
    expect(directMedia("https://example.com/song.mp3")).toBe("audio");
    expect(directMedia("https://example.com/watch?file=clip.mp4")).toBeNull();
    const v = knownVideo("example.com/clip.mp4")!;
    expect(v).toEqual({ site: "file", url: "https://example.com/clip.mp4" });
    expect(autoplayUrl(v)).toBeUndefined();
  });

  it("모르는 주소는 웹 페이지로, 주소가 아니면 null", () => {
    expect(knownVideo("https://clip.example.kr/view/3")).toBeNull();
    expect(videoLink("clip.example.kr/view/3")).toEqual({ site: "page", url: "https://clip.example.kr/view/3", embed: "https://clip.example.kr/view/3" });
    expect(videoLink("갑오개혁")).toBeNull();
    expect(videoLink("")).toBeNull();
  });

  it("퍼가기 코드(iframe)도 알아본다", () => {
    expect(knownVideo('<iframe src="https://tv.naver.com/embed/777" width="640"></iframe>')!.id).toBe("777");
  });

  it("바로 재생 주소: 물음표·해시를 지킨다", () => {
    expect(autoplayUrl(knownVideo("https://vimeo.com/76979871#t=30s")!)).toBe("https://player.vimeo.com/video/76979871?dnt=1&autoplay=1#t=30s");
    expect(autoplayUrl(knownVideo("https://tv.naver.com/v/777")!)).toBe("https://tv.naver.com/embed/777?autoPlay=true");
    expect(autoplayUrl(knownVideo("https://drive.google.com/file/d/1a/view")!)).toBe("https://drive.google.com/file/d/1a/preview");
  });

  it("웹 주소 페이지도 삽입용 주소로 띄우고, 앱이 대신 받아 오지 않는다", () => {
    const e = toEmbeddableUrl("https://vimeo.com/76979871");
    expect(e).toBe("https://player.vimeo.com/video/76979871?dnt=1");
    expect(isMadeForEmbedding(e)).toBe(true);
    expect(isMadeForEmbedding("https://example.com/")).toBe(false);
  });
});
