import type { MathfieldElement } from "mathlive";

// 수식 입력칸의 백스페이스 (v0.80.1).
//
// 라이브러리의 지우기는 서식을 넣은 뒤 누르면 □만 남기고 그 앞에 멈추거나(로그), 로그의 밑에서 숫자 하나를 지우려 해도
// 로그를 통째로 없애고, 구조 안으로 들어갈 때는 자리만 옮겨 "눌러도 안 지워지는" 것처럼 보였다. 여기서는
//  - 한 번 누를 때마다 끝에서부터 하나씩 지운다 (구조 안으로 들어가는 것도 같은 한 번에)
//  - 칸이 비면 □를 되살려 그 자리를 고른다
//  - 칸이 모두 빈 구조(와 바로 뒤 □)는 통째로 지운다
// 라이브러리의 나무(_mathfield.model)는 읽기만 하고, 고치기는 공개된 명령(selection·insert·deleteBackward)으로 한다.

interface Atom {
  type: string;
  command?: string;
  parent?: Atom;
  parentBranch?: string | [number, number];
  branches: string[];
  /** 속을 고를 수 없는 한 덩어리 (≠ · ⊄ 등) */
  captureSelection?: boolean;
  branch(name: string | [number, number]): Atom[] | undefined;
  rowCount?: number;
  colCount?: number;
  leftSibling?: Atom;
  rightSibling?: Atom;
}
interface Model {
  position: number;
  at(offset: number): Atom;
  offsetOf(atom: Atom): number;
}

const HOLE = "\\placeholder{}";
/** 아래·위 첨자를 하나씩 뗄 수 있는 것 */
const SCRIPTED = new Set(["operator", "extensible-symbol", "subsup"]);

const modelOf = (f: MathfieldElement) => (f as unknown as { _mathfield?: { model?: Model } })._mathfield?.model;

/** 채우는 칸들 (이름이 글자로 된 함수의 몸통은 칸이 아니다) */
function slots(a: Atom): Atom[][] {
  if (a.type === "array") {
    const cells: Atom[][] = [];
    for (let r = 0; r < (a.rowCount ?? 0); r++) for (let c = 0; c < (a.colCount ?? 0); c++) cells.push(a.branch([r, c]) ?? []);
    return cells.filter((x) => x.length);
  }
  if (a.type === "mop" || (a.captureSelection && a.type !== "accent")) return [];
  return a.branches.map((b) => a.branch(b)!);
}
const isBlank = (slot: Atom[]) => slot.every((a) => a.type === "first" || a.type === "placeholder");
const isHollow = (a: Atom | undefined) => !!a && (a.type === "placeholder" || (a.type === "group" && slots(a).every(isBlank)));
const isUnseen = (a: Atom) => a.type === "spacing" || a.type === "space" || (a.type === "group" && slots(a).every((s) => s.length <= 1));

/** 커서 앞의 것 하나를 지운다 */
export function eraseBackward(f: MathfieldElement): void {
  const native = () => f.executeCommand("deleteBackward");
  const m = modelOf(f);
  if (!m?.at || f.mode === "latex") return void native();

  const value = () => f.getValue("latex");
  const select = (from: number, to: number) => (f.selection = { ranges: [[from, to]], direction: "forward" });
  /** 칸의 from~to를 지운다. 칸이 비면 □를 두고 고른다 */
  const cut = (from: Atom, to: Atom) => {
    const slot = from.parent!.branch(from.parentBranch!)!;
    const alone = slot.length - 1 === slot.indexOf(to) - slot.indexOf(from) + 1;
    select(m.offsetOf(from.leftSibling!), m.offsetOf(to));
    if (alone && from.parent!.parent) f.insert(HOLE, { insertionMode: "replaceSelection", selectionMode: "item", mode: "math", focus: false });
    else native();
  };
  /** 구조를 통째로. 로그·시그마처럼 뒤에 □가 딸린 것은 □까지 */
  const drop = (a: Atom) => cut(a, SCRIPTED.has(a.type) && a.type !== "subsup" && isHollow(a.rightSibling) ? a.rightSibling! : a);
  /** 지운 자리 앞의 보이지 않는 간격은 함께 지우고, 바로 뒤가 □면 고른다 */
  const settle = () => {
    if (!f.selectionIsCollapsed) return;
    for (let a = m.at(m.position); a.type !== "first" && isUnseen(a); a = m.at(m.position)) cut(a, a);
    if (!f.selectionIsCollapsed) return;
    const next = m.at(m.position).rightSibling;
    if (next?.type === "placeholder") select(m.position, m.offsetOf(next));
  };
  const goTo = (slot: Atom[]) => {
    const last = slot[slot.length - 1];
    if (last.type === "placeholder") select(m.offsetOf(last.leftSibling!), m.offsetOf(last));
    else f.position = m.offsetOf(last);
  };

  if (!f.selectionIsCollapsed) {
    const [from, to] = f.selection.ranges[0];
    const only = m.at(Math.max(from, to));
    // □ 하나를 고른 것은 빈칸에 있는 것, 그 밖에는 고른 것을 지운다
    if (Math.abs(to - from) !== 1 || only.type !== "placeholder") {
      native();
      const a = m.at(m.position);
      if (a.type === "first" && a.parent?.parent && !a.rightSibling) f.insert(HOLE, { selectionMode: "item", mode: "math", focus: false });
      return settle();
    }
    f.position = Math.max(from, to);
  }

  for (let depth = 0; depth < 40; depth++) {
    const at = m.at(m.position);
    const box = at.parent;
    if (!box) return;
    const slot = box.branch(at.parentBranch!)!;

    if (box.parent && isBlank(slot)) {
      const all = slots(box);
      if (all.every(isBlank)) {
        drop(box);
        return settle();
      }
      if (box.type === "genfrac" || box.type === "surd" || SCRIPTED.has(box.type)) {
        // 다른 칸은 차 있다: 분수는 남은 칸만, 첨자·근호의 지수는 그 칸만 없앤다
        const before = value();
        if (at.type === "placeholder") native();
        if (value() === before || SCRIPTED.has(box.type) || box.type === "surd") native();
        // 칸을 없앤 뒤 구조 앞에 서면 구조 뒤로 (이어 누르면 남은 칸을 지우게)
        const next = m.at(m.position).rightSibling;
        if (next === box) f.position = m.offsetOf(box);
        return settle();
      }
      // 행렬 등: 앞의 찬 칸으로, 없으면 맨 뒤의 찬 칸으로 옮겨 가기만 한다
      const here = all.indexOf(slot);
      const target = all.slice(0, here).reverse().find((s) => !isBlank(s)) ?? [...all].reverse().find((s) => !isBlank(s))!;
      return goTo(target);
    }

    if (at.type === "first") {
      // 칸의 맨 앞: 괄호를 풀거나 분수를 합치는 것은 라이브러리대로. 맨 처음이면 지울 것이 없다
      if (box.parent) native();
      return settle();
    }

    const inner = slots(at);
    if (at.type !== "placeholder" && inner.length) {
      if (inner.every(isBlank)) {
        drop(at);
        return settle();
      }
      if (at.type === "leftright") {
        // 닫는 괄호부터
        const before = value();
        native();
        if (value() !== before) return settle();
      }
      // 끝 칸 안으로 들어가 이어 지운다 (근호는 안쪽부터, 지수는 나중)
      const last = at.type === "surd" ? inner[0] : inner[inner.length - 1];
      f.position = m.offsetOf(last[last.length - 1]);
      continue;
    }

    // 프라임(′)은 첨자 칸을 남기지 않고 한 번에
    if (at.command === "\\prime" && slot.length === 2 && box.type === "subsup" && slots(box).length === 1) drop(box);
    else cut(at, at);
    return settle();
  }
}

/** 이 키가 백스페이스인지. 안드로이드 자판은 code를 비워 보내기도 한다 */
export const isBackspace = (e: KeyboardEvent) => !e.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "Backspace" || e.code === "Backspace");
