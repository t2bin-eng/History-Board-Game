// 앱 안 클립보드와 기기 클립보드 중 나중 것 (v0.64, SPEC 5장 "다른 앱에서 복사한 것 붙여넣기")
import { describe, expect, it } from "vitest";
import { clipCopiedAt, OWN_SYSTEM_WRITE_MS, setClip, systemIsNewer } from "./clipboard";

describe("기기 클립보드가 나중인지 (담긴 시각)", () => {
  it("앱 안에서 복사한 뒤 S펜으로 캡처해 복사한 그림은 기기 클립보드가 나중", () => {
    setClip({ kind: "ink", clip: { docId: "d", pageId: "p", strokes: [], aspect: 1.4 } });
    const at = clipCopiedAt();
    expect(Math.abs(at - Date.now())).toBeLessThan(1000);
    expect(systemIsNewer(at + 20_000, at)).toBe(true);
  });
  it("복사할 때 함께 쓴 상자 글(곧바로 담김)·그 전의 것은 앱 안 것이 나중", () => {
    expect(systemIsNewer(1_000_000 + 40, 1_000_000)).toBe(false);
    expect(systemIsNewer(1_000_000 + OWN_SYSTEM_WRITE_MS, 1_000_000)).toBe(false);
    expect(systemIsNewer(999_000, 1_000_000)).toBe(false);
  });
  it("담긴 시각을 모르면(웹·안드로이드 8 아래) null — 앱을 떠났는지로 판단", () => {
    expect(systemIsNewer(null, 1_000_000)).toBeNull();
  });
});
