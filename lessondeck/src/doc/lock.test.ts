import { describe, expect, it } from "vitest";
import { addBox, boxesOf, copyBoxes, makeClip, pasteBoxes, patchBox } from "./boxes";
import { copyStickers, patchSticker, placePasted } from "./stickers";
import type { Page, Sticker, TextBox } from "./types";

// 잠금 (v0.57, SPEC 5장 boxes·stickers `locked`)
const blank = (id: string): Page => ({ id, kind: "blank", background: "plain", aspect: 0.7 });
const box = (id: string): TextBox => ({ id, x: 0.1, y: 0.1, text: "제목", size: 24, color: "#1a1a1a" });
const sticker = (extra: Partial<Sticker> = {}): Sticker => ({ id: "s1", asset: "img", x: 0.2, y: 0.3, w: 0.4, ...extra });

describe("잠금 (v0.57)", () => {
  it("잠그고 풀기: 풀면 필드가 남지 않는다", () => {
    let pages = addBox([blank("a")], "a", box("b1"));
    pages = patchBox(pages, "a", "b1", { locked: true });
    expect(boxesOf(pages[0])[0].locked).toBe(true);
    pages = patchBox(pages, "a", "b1", { locked: undefined });
    expect(JSON.parse(JSON.stringify(boxesOf(pages[0])[0]))).not.toHaveProperty("locked");
  });

  it("상자만 복사·붙여넣기·복제하면 풀린 채로 붙는다", () => {
    const pages = addBox([blank("a")], "a", { ...box("b1"), locked: true });
    const clip = makeClip("doc1", boxesOf(pages[0]), pages, []);
    const r = pasteBoxes(pages, "a", clip, "doc1");
    const pasted = boxesOf(r.pages[0]).find((b) => b.id === r.ids[0])!;
    expect(pasted.locked).toBeUndefined();
    // 원래 상자는 그대로 잠김
    expect(boxesOf(r.pages[0]).find((b) => b.id === "b1")!.locked).toBe(true);
  });

  it("페이지 복제는 잠금을 그대로 옮긴다 (상자·스티커)", () => {
    const page: Page = { ...blank("a"), boxes: [{ ...box("b1"), locked: true }], stickers: [sticker({ locked: true, popup: { w: 0.07 } })] };
    expect(copyBoxes(page).boxes![0].locked).toBe(true);
    expect(copyStickers(page.stickers)![0].locked).toBe(true);
  });

  it("스티커(팝업 그림 포함)만 붙여넣기·복제하면 풀린 채로 붙는다", () => {
    const [p] = placePasted([], [sticker({ locked: true, popup: { w: 0.07 } })], {});
    expect(p.locked).toBeUndefined();
    expect(p.popup).toEqual({ w: 0.07 });
  });

  it("스티커 잠그고 풀기", () => {
    let pages: Page[] = [{ ...blank("a"), stickers: [sticker()] }];
    pages = patchSticker(pages, "a", "s1", { locked: true });
    expect(pages[0].stickers![0].locked).toBe(true);
    pages = patchSticker(pages, "a", "s1", { locked: undefined });
    expect(pages[0].stickers![0].locked).toBeUndefined();
  });
});
