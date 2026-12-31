import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { bundleHtml, decodeName, mainHtml, readZip, resolvePath } from "./zipImport";

const enc = new TextEncoder();
async function zipOf(files: Record<string, string | Uint8Array>) {
  const z = new JSZip();
  for (const [k, v] of Object.entries(files)) z.file(k, v);
  return new Blob([await z.generateAsync({ type: "arraybuffer" })]);
}

describe("묶음 파일 넣기 (v0.82)", () => {
  it("첫 화면 고르기: 위 폴더의 index.html, 없으면 하나뿐인 HTML", () => {
    expect(mainHtml(["app/sub/index.html", "app/index.html", "app/a.html"])).toBe("app/index.html");
    expect(mainHtml(["퀴즈.html", "a.png"])).toBe("퀴즈.html");
    expect(mainHtml(["a.html", "b.html"])).toBeNull();
    expect(mainHtml(["a.png"])).toBeNull();
  });
  it("상대 주소: 위로 가기·퍼센트·바깥 주소", () => {
    const has = (p: string) => ["app/js/a.js", "app/그림/가 나.png", "app/x.css"].includes(p);
    expect(resolvePath("app/index.html", "./js/a.js?v=2", has)).toBe("app/js/a.js");
    expect(resolvePath("app/js/a.js", "../x.css", has)).toBe("app/x.css");
    expect(resolvePath("app/index.html", "%EA%B7%B8%EB%A6%BC/%EA%B0%80%20%EB%82%98.png", has)).toBe("app/그림/가 나.png");
    expect(resolvePath("app/index.html", "/x.css", has)).toBe("app/x.css");
    for (const u of ["https://a.kr/x.css", "//cdn/x.js", "data:image/png,1", "#a", ""]) expect(resolvePath("app/index.html", u, has)).toBeNull();
  });
  it("웹앱 폴더 → HTML 하나 (스타일·그 안의 그림·스크립트·실행 중에 찾는 파일)", async () => {
    const files: Record<string, string> = {
      "app/index.html": `<!DOCTYPE html><html><head><link rel="stylesheet" href="css/a.css"><link rel="stylesheet" href="https://cdn.kr/x.css"></head><body><img src="img/p.png" alt=""><script src="js/m.js"></script></body></html>`,
      "app/css/a.css": `@import "b.css"; body{background:url(../img/p.png)}`,
      "app/css/b.css": `h1{color:red}`,
      "app/js/m.js": `var s="</script>";fetch("data.json")`,
      "app/img/p.png": "PNG",
      "app/data.json": `{"a":"</script>"}`,
    };
    const html = await bundleHtml("app/index.html", new Set(Object.keys(files)), async (p) => enc.encode(files[p]));
    expect(html).toContain("h1{color:red}");
    expect(html).toContain(`url("data:image/png;base64,UE5H")`);
    expect(html).toContain(`<img src="data:image/png;base64,UE5H"`);
    expect(html).toContain(`var s="<\\/script>"`);
    expect(html).toContain("https://cdn.kr/x.css");
    expect(html).toContain('"data.json":"data:application/json;base64,');
    expect(html).not.toContain('href="css/a.css"');
    // 스크립트가 중간에 끊기지 않는다: 여는 꼬리표와 닫는 꼬리표 수가 같다
    expect(html.match(/<script/g)!.length).toBe(html.match(/<\/script>/g)!.length);
  });
  it("그림 묶음은 이름 순서대로, 맥이 만든 숨은 파일은 빼고", async () => {
    const r = await readZip(await zipOf({ "사진/10.png": "x", "사진/2.png": "x", "__MACOSX/사진/._2.png": "x", ".DS_Store": "x", "읽어보세요.exe": "x" }), "사진.zip");
    expect("files" in r && r.files.map((f) => f.name)).toEqual(["2.png", "10.png"]);
  });
  it("웹앱이면 이름은 압축 파일 이름으로", async () => {
    const r = await readZip(await zipOf({ "index.html": "<p>안녕</p>" }), "동아시아 퀴즈.zip");
    expect("web" in r && r.web.name).toBe("동아시아 퀴즈.html");
  });
  it("넣을 것이 없거나 압축 파일이 아니면 까닭을 알린다", async () => {
    await expect(readZip(await zipOf({ "a.exe": "x" }), "a.zip")).rejects.toThrow("넣을 수 있는 파일이 없습니다");
    await expect(readZip(new Blob(["아님"]), "a.zip")).rejects.toThrow("압축 파일을 열지 못했습니다");
  });
  it("한글 윈도우가 만든 파일 이름(cp949)", () => {
    expect(decodeName(new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]))).toBe("한글");
    expect(decodeName(enc.encode("한글"))).toBe("한글");
  });
});
