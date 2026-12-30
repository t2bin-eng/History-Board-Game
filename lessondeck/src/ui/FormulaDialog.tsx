import { ArrowLeft, ArrowRight, Check, Delete, Eraser, Sigma, Type, X } from "lucide-react";
import { MathfieldElement } from "mathlive";
import "mathlive/fonts.css";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { eraseBackward, isBackspace } from "../math/erase";
import { cleanTex, FORMULA_COLORS, FORMULAS, previewTex, TEMPLATES, type MathSpecFormula } from "../math/formula";
import { formulaSvg, type FormulaPicture } from "../math/tex2svg";

// 수식 넣기·고치기 (v0.80): 빈칸을 채우는 입력칸 + 갈래별 서식·공식 + 손으로 누르는 글쇠판.
// 이 파일은 mathlive(약 0.8MB)와 mathjax(약 1.6MB)를 품으므로 lazy()로만 부른다.

MathfieldElement.soundsDirectory = null;
MathfieldElement.fontsDirectory = null;

interface Props {
  initial?: MathSpecFormula;
  onDone: (spec: MathSpecFormula, picture: FormulaPicture) => void;
  onClose: () => void;
}

type Key = string | { label: string; tex: string } | { act: "back" | "left" | "right" | "next" | "shift"; label?: string; wide?: true };

const NUM_KEYS: Key[][] = [
  ["7", "8", "9", "+", "-", "x", "y", "(", ")", { act: "back" }],
  ["4", "5", "6", { label: "×", tex: "\\times" }, { label: "÷", tex: "\\div" }, "a", "b", "c", "n", "k"],
  ["1", "2", "3", "=", "<", ">", { label: "≤", tex: "\\leq" }, { label: "≥", tex: "\\geq" }, { act: "left" }, { act: "right" }],
  ["0", ".", ",", { label: "π", tex: "\\pi" }, { label: "θ", tex: "\\theta" }, { label: "∞", tex: "\\infty" }, { label: "±", tex: "\\pm" }, "'", { act: "next", label: "다음 칸", wide: true }],
];
const ABC_KEYS: Key[][] = [
  [..."qwertyuiop"],
  [..."asdfghjkl", { act: "back" }],
  [{ act: "shift", label: "⇧" }, ..."zxcvbnm", { act: "left" }, { act: "right" }],
];

/** code 없이 오는 키 (안드로이드 자판): 라이브러리는 code만 보므로 직접 잇는다 */
const PLAIN_KEYS: Record<string, "moveToPreviousChar" | "moveToNextChar" | "moveUp" | "moveDown" | "deleteForward"> = {
  ArrowLeft: "moveToPreviousChar",
  ArrowRight: "moveToNextChar",
  ArrowUp: "moveUp",
  ArrowDown: "moveDown",
  Delete: "deleteForward",
};

const PAGES = [...TEMPLATES.map((g) => ({ ...g, formula: false })), ...FORMULAS.map((g) => ({ ...g, id: `f-${g.id}`, formula: true }))];

export default function FormulaDialog({ initial, onDone, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  const [tab, setTab] = useState(PAGES[0].id);
  const [formulas, setFormulas] = useState(false);
  const [keys, setKeys] = useState<"num" | "abc">("num");
  const [upper, setUpper] = useState(false);
  const [color, setColor] = useState(initial?.color ?? FORMULA_COLORS[0]);
  const [korean, setKorean] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [empty, setEmpty] = useState(!initial?.tex);
  const page = PAGES.find((p) => p.id === tab)!;
  /** 방금 넣고 아직 손대지 않은 서식: 백스페이스 한 번에 통째로 되돌린다 */
  const fresh = useRef<{ before: string; at: number; from: number; to: number; after: string } | null>(null);

  const changed = () => {
    setEmpty(!field.current!.value.trim());
    setError(null);
  };
  /** 지우기 (백스페이스 키와 ⌫ 단추) */
  const erase = () => {
    const f = field.current!;
    const last = fresh.current;
    if (last && f.getValue("latex") === last.after && f.position >= last.from && f.position <= last.to) {
      f.value = last.before;
      f.position = last.at;
      fresh.current = null;
    } else eraseBackward(f);
    toMath();
    changed();
  };

  /** 다음 빈칸, 없으면 지금 칸 밖으로 */
  const next = () => {
    const f = field.current!;
    if (/\\placeholder/.test(f.getValue("latex-expanded"))) f.executeCommand("moveToNextPlaceholder");
    else if (!f.executeCommand("moveAfterParent")) f.executeCommand("moveToMathfieldEnd");
  };

  useEffect(() => {
    const f = new MathfieldElement();
    f.mathVirtualKeyboardPolicy = "manual";
    f.className = "formula-field";
    f.setAttribute("aria-label", "수식 입력칸");
    host.current!.append(f);
    // 자체 메뉴·단추는 쓰지 않는다
    f.menuItems = [];
    f.value = (initial?.tex ?? "").replace(/\\square\s?/g, "\\placeholder{}");
    f.addEventListener("input", changed);
    f.addEventListener(
      "keydown",
      (e) => {
        const plain = !e.code && !e.isComposing ? PLAIN_KEYS[e.key] : undefined;
        if (isBackspace(e)) erase();
        else if (e.key === "Tab" && !e.shiftKey) next();
        else if (plain) f.executeCommand(plain);
        else return;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      { capture: true },
    );
    // 키 없이 "앞 글자 지우기"만 보내는 자판
    f.addEventListener(
      "beforeinput",
      (e) => {
        if (e.isComposing || e.inputType !== "deleteContentBackward") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        erase();
      },
      { capture: true },
    );
    field.current = f;
    f.focus();
    f.executeCommand("moveToMathfieldEnd");
    return () => f.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      // 초점이 입력칸을 벗어나 있어도 (단추를 누른 뒤) 쓰고 지우는 키는 입력칸으로
      const on = e.target as Element | null;
      if (on === field.current || on?.closest?.("input")) return;
      const back = isBackspace(e);
      if (!back && (e.key.length !== 1 || e.key === " " || e.ctrlKey || e.metaKey || e.altKey)) return;
      toField();
      if (!back) return;
      e.preventDefault();
      e.stopPropagation();
      erase();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  /**
   * 입력칸으로. 라이브러리의 focus()는 잠시 뒤에 초점을 옮기고 그사이 글 칸이 사라지면 그만두므로,
   * 자판을 받는 안쪽 칸을 바로 잡는다 (없으면 focus())
   */
  const toField = () => {
    const f = field.current!;
    const sink = f.shadowRoot?.querySelector<HTMLElement>('[part~="keyboard-sink"]');
    if (sink) sink.focus({ preventScroll: true });
    else f.focus();
  };
  /** 한글을 넣은 뒤에도 글자가 아니라 수식으로 이어 쓰게 */
  const toMath = () => {
    if (field.current!.mode !== "math") field.current!.executeCommand(["switchMode", "math"]);
  };

  const insert = (tex: string) => {
    const f = field.current!;
    toField();
    toMath();
    const [a, b] = f.selection.ranges[0] ?? [f.position, f.position];
    const before = { before: f.getValue("latex"), at: f.position, from: Math.min(a, b), rest: f.lastOffset - Math.max(a, b) };
    f.insert(tex, { focus: true, mode: "math", selectionMode: tex.includes("#") ? "placeholder" : "after", insertionMode: "replaceSelection" });
    toMath();
    fresh.current = /#[?@]/.test(tex) ? { before: before.before, at: before.at, from: before.from, to: f.lastOffset - before.rest, after: f.getValue("latex") } : null;
    changed();
  };

  const press = (k: Key) => {
    if (typeof k === "string") {
      insert(upper && keys === "abc" ? k.toUpperCase() : k);
      setUpper(false);
      return;
    }
    if ("tex" in k) return insert(k.tex);
    const f = field.current!;
    toField();
    if (k.act === "shift") setUpper((v) => !v);
    else if (k.act === "next") next();
    else if (k.act === "back") erase();
    else f.executeCommand(k.act === "left" ? "moveToPreviousChar" : "moveToNextChar");
  };

  const done = () => {
    const tex = cleanTex(field.current!.getValue("latex"));
    if (!tex) return;
    if (/\\square/.test(tex) && !error) {
      setError("빈칸이 남아 있습니다. 그대로 넣으려면 한 번 더 누르세요");
      return;
    }
    try {
      onDone({ kind: "formula", tex, color }, formulaSvg(tex, color));
    } catch (err) {
      console.error(err);
      setError("이 수식은 그림으로 바꿀 수 없습니다. 쓴 것을 확인해 주세요");
    }
  };

  // 입력칸의 초점·고른 자리를 잃지 않게
  const hold = { onPointerDown: (e: React.PointerEvent) => e.preventDefault(), onMouseDown: (e: React.MouseEvent) => e.preventDefault() };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal math-dialog" role="dialog" aria-label="수식" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>
            <Sigma size={18} /> {initial ? "수식 고치기" : "수식 넣기"}
          </strong>
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="formula-paper" ref={host} style={{ color }} />
        <div className="math-row">
          <div className="math-colors" role="group" aria-label="수식 색">
            {FORMULA_COLORS.map((c) => (
              <button key={c} aria-label={`색 ${c}`} aria-pressed={color === c} style={{ background: c }} {...hold} onClick={() => setColor(c)} />
            ))}
          </div>
          <span className="math-note" role={error ? "alert" : undefined}>
            {error ?? "빈칸(□)을 채우면 다음 칸으로"}
          </span>
          <button className="math-chip" {...hold} aria-pressed={korean !== null} onClick={() => { if (korean !== null) toField(); setKorean(korean === null ? "" : null); }}>
            <Type size={15} /> 한글
          </button>
          <button className="math-chip" {...hold} disabled={empty} onClick={() => { field.current!.value = ""; setEmpty(true); toField(); toMath(); }}>
            <Eraser size={15} /> 비우기
          </button>
        </div>
        {korean !== null && (
          <form
            className="math-korean"
            onSubmit={(e) => {
              e.preventDefault();
              const text = korean.replace(/[\\{}$#%&_^~]/g, "");
              if (text.trim()) insert(`\\text{${text}}`);
              setKorean(null);
            }}
          >
            <input autoFocus value={korean} placeholder="수식 안에 넣을 글 (예: 넓이)" aria-label="수식 안에 넣을 글" onChange={(e) => setKorean(e.target.value)} />
            <button className="math-chip on" type="submit">
              넣기
            </button>
          </form>
        )}

        <div className="math-tabs">
          <div className="ts-tabs" role="tablist" aria-label="서식과 공식">
            {([[false, "서식"], [true, "공식"]] as const).map(([f, label]) => (
              <button
                key={label}
                role="tab"
                aria-selected={formulas === f}
                className={formulas === f ? "on" : undefined}
                {...hold}
                onClick={() => {
                  setFormulas(f);
                  setTab(PAGES.find((p) => p.formula === f)!.id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="math-groups" role="tablist" aria-label="갈래">
            {PAGES.filter((p) => p.formula === formulas).map((p) => (
              <button key={p.id} role="tab" aria-selected={tab === p.id} className={tab === p.id ? "on" : undefined} {...hold} onClick={() => setTab(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div key={tab} className={page.formula ? "formula-list" : "formula-grid"}>
          {page.items.map(([name, tex]) => (
            <button key={name} aria-label={name} title={name} {...hold} onClick={() => insert(tex)}>
              {page.formula && <small>{name}</small>}
              <Tex tex={tex} />
            </button>
          ))}
        </div>

        <div className={`math-keys ${keys}`} {...hold}>
          {(keys === "num" ? NUM_KEYS : ABC_KEYS).map((row, i) => (
            <div key={i}>
              {row.map((k) => {
                const id = typeof k === "string" ? k : "tex" in k ? k.label : k.act;
                const name = typeof k === "string" ? undefined : "tex" in k ? undefined : { back: "지우기", left: "왼쪽으로", right: "오른쪽으로", next: "다음 칸", shift: "대문자" }[k.act];
                const label = typeof k === "string" ? (upper && keys === "abc" ? k.toUpperCase() : k) : "tex" in k ? k.label : k.act === "back" ? <Delete size={19} /> : k.act === "left" ? <ArrowLeft size={18} /> : k.act === "right" ? <ArrowRight size={18} /> : k.label;
                return (
                  <button
                    key={id}
                    aria-label={name}
                    aria-pressed={id === "shift" ? upper : undefined}
                    className={`${typeof k !== "string" && "act" in k ? "act" : /[a-z]/.test(id) && id.length === 1 ? "var" : ""}${typeof k !== "string" && "wide" in k ? " wide" : ""}`}
                    onClick={() => press(k)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <footer className="math-foot">
          <button className="math-chip" {...hold} onClick={() => setKeys(keys === "num" ? "abc" : "num")}>
            {keys === "num" ? "abc" : "숫자판"}
          </button>
          <span />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn primary" disabled={empty} onClick={done}>
            <Check size={17} /> {initial ? "고치기" : "넣기"}
          </button>
        </footer>
      </section>
    </div>
  );
}

/** 1em = 20px 그림 (글자색을 따른다) */
const Tex = memo(function Tex({ tex }: { tex: string }) {
  const p = useMemo(() => formulaSvg(previewTex(tex), "currentColor"), [tex]);
  return <span className="tex" style={{ width: p.em * 20, aspectRatio: `${p.width} / ${p.height}` }} dangerouslySetInnerHTML={{ __html: p.svg }} />;
});
