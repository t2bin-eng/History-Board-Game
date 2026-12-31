import { useEffect, useRef, useState } from "react";

// 숫자로 바로 넣는 칸 (v1.9, SPEC 6장 "글자 크기 숫자로 넣기"): 다이얼 밑에 둔다.
// 누르면 있던 숫자가 골라져 바로 새로 쓴다. 엔터·다른 곳을 누르면 적용, Esc는 원래대로.

/** 쓴 글 → 값. 숫자가 없으면 null, 넘치면 끝값으로 ("３６"·"36pt"도 읽는다) */
export function typedNumber(text: string, min: number, max: number): number | null {
  const m = text.normalize("NFKC").match(/\d+(?:\.\d+)?|\.\d+/);
  if (!m) return null;
  return Math.min(max, Math.max(min, Math.round(Number(m[0]))));
}

export function NumberInput(props: {
  value: number;
  min: number;
  max: number;
  label: string;
  onCommit: (value: number) => void;
  /** 엔터·Esc 뒤 (글을 고치던 중이면 입력 칸으로 돌아가게) */
  onDone?: () => void;
}) {
  const { value, min, max } = props;
  const [text, setText] = useState(String(value));
  /** 쓰다 만 글 (없으면 null). 칸이 먼저 사라져도 적용하려고 따로 둔다 */
  const typed = useRef<string | null>(null);
  const commit = useRef(props.onCommit);
  commit.current = props.onCommit;
  // 쓰다 말고 다이얼·크기 단추로 바꾸면 나중 것을 따른다
  useEffect(() => {
    typed.current = null;
    setText(String(value));
  }, [value]);

  const apply = () => {
    const next = typed.current === null ? null : typedNumber(typed.current, min, max);
    typed.current = null;
    setText(String(next ?? value));
    if (next !== null && next !== value) props.onCommit(next);
  };
  // 상자 밖을 눌러 막대가 통째로 사라질 때는 blur가 오지 않는다 — 쓰던 숫자를 잃지 않게
  useEffect(
    () => () => {
      const next = typed.current === null ? null : typedNumber(typed.current, min, max);
      typed.current = null;
      if (next !== null) commit.current(next);
    },
    [min, max],
  );

  return (
    <input
      className="num-input"
      type="text"
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      maxLength={5}
      aria-label={props.label}
      title={`${props.label}: ${min}~${max}`}
      value={text}
      onFocus={(e) => e.currentTarget.select()}
      // 이미 들어와 있던 칸을 다시 눌러도 숫자째 새로 쓰게 (쓰던 중에는 커서만)
      onClick={(e) => typed.current === null && e.currentTarget.select()}
      onChange={(e) => {
        typed.current = e.target.value;
        setText(e.target.value);
      }}
      onBlur={apply}
      onKeyDown={(e) => {
        const step = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
        if (step) {
          const from = (typed.current === null ? null : typedNumber(typed.current, min, max)) ?? value;
          typed.current = null;
          const next = Math.min(max, Math.max(min, from + step));
          setText(String(next));
          if (next !== value) props.onCommit(next);
        } else if (e.key === "Enter" || e.key === "Escape") {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            typed.current = null;
            setText(String(value));
          } else apply();
          if (props.onDone) props.onDone();
          else e.currentTarget.blur();
        } else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}
