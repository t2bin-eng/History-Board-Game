import type { ReactNode } from "react";

// 길게 누르기·더보기 메뉴의 내용 (v0.79 하위 메뉴, SPEC 6장 "메뉴 묶음")

export interface MenuItem {
  label: string;
  icon: ReactNode;
  onSelect?: () => void;
  /** 하위 메뉴 (한 단계): 있으면 누를 때 그 안으로 넘어간다 */
  children?: MenuGroups;
  disabled?: boolean;
  danger?: boolean;
  /** 켜짐/꺼짐 표시 (체크) */
  checked?: boolean;
  /** PC 단축키 안내 */
  hint?: string;
  /** 한 줄 단추에서 쓸 짧은 이름 */
  short?: string;
  /** 이름 아래 작은 글 (하위 메뉴는 비우면 안에 든 것들의 이름) */
  note?: string;
}

/** 나란한 항목들 (false·null은 뺀다) */
export type MenuRow = (MenuItem | false | null | undefined)[];
/** 줄 묶음 (묶음 사이에 구분선). 묶음째 false면 뺀다 */
export type MenuGroups = (MenuRow | false | null | undefined)[];

export interface MenuView {
  /** 열린 하위 메뉴 이름 (없으면 null) */
  sub: string | null;
  quick: MenuItem[];
  groups: MenuItem[][];
}

const clean = (groups: MenuGroups): MenuItem[][] => groups.map((g) => (g || []).filter((i): i is MenuItem => !!i)).filter((g) => g.length);

/** 하위 메뉴 줄 정리: 안이 비었으면 빼고, 하나뿐이면 그 항목을 바로, 아니면 안에 든 것들의 이름을 작은 글로 */
function fold(item: MenuItem): MenuItem | null {
  if (!item.children) return item;
  const inside = clean(item.children).flat();
  if (!inside.length) return null;
  if (inside.length === 1) return inside[0];
  return { ...item, note: item.note ?? inside.map((i) => i.short ?? i.label).join(" · ") };
}

/** 지금 보일 것: open이 하위 메뉴 이름이면 그 안, 아니면(없어졌으면) 첫 화면 */
export function menuView(quick: MenuRow | undefined, groups: MenuGroups, open: string | null): MenuView {
  const top = clean(groups)
    .map((g) => g.map(fold).filter((i): i is MenuItem => !!i))
    .filter((g) => g.length);
  const sub = open === null ? undefined : top.flat().find((i) => i.label === open && i.children);
  if (sub) return { sub: sub.label, quick: [], groups: clean(sub.children!) };
  return { sub: null, quick: (quick ?? []).filter((i): i is MenuItem => !!i), groups: top };
}

/** 항목마다(하위 메뉴 안까지) 고를 때 먼저 할 일을 더한다 */
export function beforeSelect(groups: MenuGroups, run: () => void): MenuGroups {
  return groups.map((g) => (g ? beforeRow(g, run) : g));
}

export function beforeRow(row: MenuRow, run: () => void): MenuRow {
  return row.map((i) => {
    if (!i) return i;
    if (i.children) return { ...i, children: beforeSelect(i.children, run) };
    return {
      ...i,
      onSelect: () => {
        run();
        i.onSelect?.();
      },
    };
  });
}
