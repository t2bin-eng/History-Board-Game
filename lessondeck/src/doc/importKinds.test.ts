import { describe, expect, it } from "vitest";
import { byName, classifyFile, isDocKind } from "./importKinds";

const kind = (name: string, type = "") => classifyFile({ name, type }).kind;

describe("넣을 파일 가르기 (v0.82)", () => {
  it("확장자로 (대문자·점이 여러 개·빈칸)", () => {
    expect(kind("1학기 수행평가지.HWP")).toBe("hwp");
    expect(kind("가정통신문.v2.hwpx")).toBe("hwp");
    expect(kind("발표.pptx")).toBe("pptx");
    expect(kind("학습지.docx")).toBe("docx");
    expect(kind("성적.xlsx")).toBe("xlsx");
    expect(kind("명렬표.csv")).toBe("csv");
    expect(kind("사진.HEIC")).toBe("image");
    expect(kind("듣기.mp3")).toBe("video");
    expect(kind("게임.zip")).toBe("zip");
    expect(kind("2-3 수업.lessondeck", "application/zip")).toBe("project");
    expect(kind("메모.txt")).toBe("text");
  });
  it("안드로이드가 형식을 모르거나 이름에 확장자가 없어도", () => {
    expect(kind("학습지.hwp", "application/octet-stream")).toBe("hwp");
    expect(kind("image:1234", "image/jpeg")).toBe("image");
    expect(kind("document", "application/vnd.openxmlformats-officedocument.presentationml.presentation")).toBe("pptx");
    expect(kind("녹음", "audio/mp4")).toBe("video");
  });
  it("열 수 없는 것은 어떻게 하면 되는지 알린다", () => {
    const no = (n: string) => {
      const c = classifyFile({ name: n, type: "application/msword" });
      return c.kind === null ? c.why : "";
    };
    expect(no("예전.doc")).toContain(".docx");
    expect(no("예전.xls")).toContain(".xlsx");
    expect(no("묶음.rar")).toContain(".zip");
    expect(no("설치.exe")).toBe(".exe 파일은 페이지로 넣을 수 없습니다.");
    expect(classifyFile({ name: "이름만" }).kind).toBeNull();
  });
  it("바꿔야 하는 문서", () => {
    expect(isDocKind("hwp")).toBe(true);
    expect(isDocKind("pdf")).toBe(false);
  });
  it("숫자는 숫자로 늘어놓는다", () => {
    expect(["10쪽.png", "2쪽.png", "1쪽.png"].sort(byName)).toEqual(["1쪽.png", "2쪽.png", "10쪽.png"]);
  });
});
