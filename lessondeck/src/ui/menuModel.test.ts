import { describe, expect, it, vi } from "vitest";
import { beforeSelect, menuView, type MenuGroups } from "./menuModel";

const item = (label: string, onSelect = () => {}) => ({ label, icon: null, onSelect });

describe("메뉴 묶음 (v0.79)", () => {
  const groups: MenuGroups = [
    [{ label: "넣기", icon: null, children: [[item("글상자"), item("링크"), false], [{ ...item("베일 (가리기)"), short: "베일" }]] }, null, item("필기 지우기")],
    false,
    [{ label: "빈 묶음", icon: null, children: [[false], null] }],
    [{ label: "하나뿐", icon: null, children: [[item("새로고침")]] }],
  ];

  it("첫 화면: 하위 메뉴 줄 아래에 안에 든 이름, 빈 하위 메뉴는 빼고 하나뿐이면 그 항목을 바로", () => {
    const v = menuView([item("복사"), false], groups, null);
    expect(v.sub).toBeNull();
    expect(v.quick.map((i) => i.label)).toEqual(["복사"]);
    expect(v.groups.map((g) => g.map((i) => i.label))).toEqual([["넣기", "필기 지우기"], ["새로고침"]]);
    expect(v.groups[0][0].note).toBe("글상자 · 링크 · 베일");
  });

  it("하위 메뉴를 열면 그 안만, 그 사이 없어진 하위 메뉴면 첫 화면", () => {
    const v = menuView([item("복사")], groups, "넣기");
    expect(v).toMatchObject({ sub: "넣기", quick: [] });
    expect(v.groups.map((g) => g.map((i) => i.label))).toEqual([["글상자", "링크"], ["베일 (가리기)"]]);
    expect(menuView([], groups, "없음").sub).toBeNull();
  });

  it("고를 때 먼저 할 일은 하위 메뉴 안까지", () => {
    const run = vi.fn();
    const act = vi.fn();
    const g = beforeSelect([[{ label: "내보내기", icon: null, children: [[item("PDF", act), item("파일")]] }]], run);
    menuView(undefined, g, "내보내기").groups[0][0].onSelect!();
    expect(run).toHaveBeenCalledTimes(1);
    expect(act).toHaveBeenCalledTimes(1);
  });
});
