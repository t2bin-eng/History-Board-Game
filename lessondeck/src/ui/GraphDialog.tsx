import { ChartSpline, Check, Minus, Plus, RotateCcw, Tag, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ExprError, parseLine } from "../math/expr";
import { cleanView, DEFAULT_VIEW, GRAPH_COLORS, graphSize, graphSvg, MAX_ITEMS, type GraphItem, type GraphSpec, type TexPiece } from "../math/graph";

// 함수 그래프 넣기·고치기 (v0.80): 식을 적으면 바로 그려진다. 끌어서 옮기고 두 손가락(휠)으로 확대한다.

export type MathSpecGraph = { kind: "graph" } & GraphSpec;

interface Props {
  initial?: MathSpecGraph;
  onDone: (spec: MathSpecGraph, picture: { svg: string; width: number; height: number }) => void;
  onClose: () => void;
}

const PI = Math.PI;
const PRESETS: { label: string; src: string; view?: GraphSpec["view"]; pi?: true; params?: Record<string, number>; more?: string[] }[] = [
  { label: "일차함수", src: "y = ax + b", params: { a: 1, b: 1 } },
  { label: "이차함수", src: "y = a(x-p)^2 + q", params: { a: 1, p: 1, q: -2 } },
  { label: "삼차함수", src: "y = x^3 - 3x" },
  { label: "사차함수", src: "y = x^4 - 3x^2 + 1" },
  { label: "유리함수", src: "y = k/(x-p) + q", params: { k: 2, p: 1, q: 1 } },
  { label: "무리함수", src: "y = √(a(x-p)) + q", params: { a: 1, p: -1, q: 0 } },
  { label: "지수함수", src: "y = 2^x" },
  { label: "로그함수", src: "y = log_2 x" },
  { label: "지수·로그", src: "y = 2^x", more: ["y = log_2 x", "y = x"] },
  { label: "사인", src: "y = sin x", view: [-2 * PI, 2 * PI, -3, 3], pi: true },
  { label: "코사인", src: "y = cos x", view: [-2 * PI, 2 * PI, -3, 3], pi: true },
  { label: "탄젠트", src: "y = tan x", view: [-2 * PI, 2 * PI, -4, 4], pi: true },
  { label: "a sin(bx+c)+k", src: "y = a sin(bx + c) + k", view: [-2 * PI, 2 * PI, -4, 4], pi: true, params: { a: 2, b: 1, c: 0, k: 0 } },
  { label: "절댓값", src: "y = |x - p| + q", params: { p: 1, q: -1 } },
  { label: "가우스 함수", src: "y = [x]" },
  { label: "원", src: "(x-1)^2 + (y-1)^2 = 9" },
  { label: "포물선", src: "y^2 = 4px", params: { p: 1 }, more: ["F(p, 0)", "x = -p"] },
  { label: "타원", src: "x^2/16 + y^2/9 = 1", more: ["F(√7, 0)", "F'(-√7, 0)"] },
  { label: "쌍곡선", src: "x^2/4 - y^2/4 = 1", more: ["y = x", "y = -x"] },
  { label: "정규분포", src: "y = 1/(√(2π)) e^(-x^2/2)", view: [-4, 4, -0.1, 0.5] },
  { label: "부등식의 영역", src: "y > x^2 - 2", more: ["y ≤ x + 1"] },
];

const QUICK: [string, string][] = [
  ["x", "x"],
  ["y", "y"],
  ["^", "^"],
  ["x²", "^2"],
  ["√", "√("],
  ["|x|", "|"],
  ["π", "π"],
  ["e", "e"],
  ["sin", "sin("],
  ["cos", "cos("],
  ["tan", "tan("],
  ["log", "log("],
  ["log₂", "log_2("],
  ["ln", "ln("],
  ["(", "("],
  [")", ")"],
  ["/", "/"],
  ["=", " = "],
  ["<", " < "],
  ["≤", " ≤ "],
];

const EMPTY: MathSpecGraph = { kind: "graph", items: [{ src: "", color: GRAPH_COLORS[0], label: true }], view: DEFAULT_VIEW, equal: true, grid: true, ticks: true };
const round = (v: number, span: number) => Number(v.toFixed(Math.max(0, 3 - Math.floor(Math.log10(span)))));

export default function GraphDialog({ initial, onDone, onClose }: Props) {
  const [spec, setSpec] = useState<MathSpecGraph>(initial ?? EMPTY);
  const [focus, setFocus] = useState(0);
  const [tex, setTex] = useState<((src: string) => TexPiece | null) | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  const paper = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<string[] | null>(null);

  useEffect(() => {
    let gone = false;
    const seen = new Map<string, TexPiece | null>();
    void import("../math/tex2svg").then(({ texPiece }) => {
      if (!gone)
        setTex(() => (src: string) => {
          if (!seen.has(src)) seen.set(src, texPiece(src));
          return seen.get(src)!;
        });
    });
    return () => {
      gone = true;
    };
  }, []);
  useEffect(() => {
    // 태블릿에서는 화면 자판이 창을 가리므로 칸을 누를 때 (마우스·자판이면 바로)
    if (!initial && !matchMedia("(pointer: coarse)").matches) inputs.current[0]?.focus();
  }, [initial]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const picture = useMemo(() => graphSvg(spec, tex ?? undefined), [spec, tex]);
  const { width: W, height: H } = graphSize(spec);
  /** 식에 나온 문자 */
  const params = useMemo(() => {
    const set = new Set<string>();
    for (const i of spec.items)
      try {
        for (const p of parseLine(i.src).params) set.add(p);
      } catch (err) {
        if (!(err instanceof ExprError)) throw err;
      }
    return [...set].sort();
  }, [spec.items]);
  const drawn = spec.items.some((i, k) => i.src.trim() && !picture.errors[k]);

  const patch = (p: Partial<GraphSpec>) => setSpec((s) => ({ ...s, ...p }));
  const patchItem = (i: number, p: Partial<GraphItem>) =>
    setSpec((s) => ({
      ...s,
      items: s.items.map((it, k) => {
        if (k !== i) return it;
        const next = { ...it, ...p };
        for (const key of ["dash", "label", "from", "to"] as const) if (!next[key]) delete next[key];
        return next;
      }),
    }));
  const freeColor = (items: GraphItem[]) => GRAPH_COLORS.find((c) => !items.some((i) => i.color === c)) ?? GRAPH_COLORS[0];
  const addItem = () => {
    setSpec((s) => ({ ...s, items: [...s.items, { src: "", color: freeColor(s.items), label: true }] }));
    setFocus(spec.items.length);
    requestAnimationFrame(() => inputs.current[spec.items.length]?.focus());
  };

  /** 본보기: 비어 있는 줄에 넣고, 처음이면 화면 범위도 맞춘다 */
  const usePreset = (p: (typeof PRESETS)[number]) =>
    setSpec((s) => {
      const items = s.items.filter((i) => i.src.trim());
      const first = !items.length;
      for (const src of [p.src, ...(p.more ?? [])]) if (items.length < MAX_ITEMS) items.push({ src, color: freeColor(items), label: true });
      return {
        ...s,
        items,
        params: { ...p.params, ...s.params },
        ...(first ? { view: p.view ?? DEFAULT_VIEW, equal: p.label !== "정규분포", pi: p.pi } : p.pi ? { pi: true } : {}),
      };
    });

  const insert = (text: string) => {
    const el = inputs.current[focus];
    if (!el) return;
    const [a, b] = [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length];
    patchItem(focus, { src: el.value.slice(0, a) + text + el.value.slice(b) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + text.length, a + text.length);
    });
  };

  // ── 화면 옮기기·확대 ──
  const touches = useRef(new Map<number, [number, number]>());
  const viewAt = (x: number, y: number) => {
    const r = paper.current!.getBoundingClientRect();
    const [x0, x1, y0, y1] = spec.view;
    return [x0 + ((x - r.left) / r.width) * (x1 - x0), y1 - ((y - r.top) / r.height) * (y1 - y0)];
  };
  const zoom = (k: number, cx: number, cy: number) =>
    setSpec((s) => {
      const [x0, x1, y0, y1] = s.view;
      return { ...s, view: cleanView([cx + (x0 - cx) * k, cx + (x1 - cx) * k, cy + (y0 - cy) * k, cy + (y1 - cy) * k]) };
    });
  const drag = {
    onPointerDown: (e: ReactPointerEvent) => {
      if (touches.current.size >= 2) return;
      touches.current.set(e.pointerId, [e.clientX, e.clientY]);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const old = touches.current.get(e.pointerId);
      if (!old) return;
      const now: [number, number] = [e.clientX, e.clientY];
      const other = [...touches.current].find(([id]) => id !== e.pointerId)?.[1];
      touches.current.set(e.pointerId, now);
      const [ax, ay] = viewAt(...old);
      const [bx, by] = viewAt(...now);
      const share = other ? 0.5 : 1;
      if (other) {
        const [cx, cy] = viewAt((other[0] + now[0]) / 2, (other[1] + now[1]) / 2);
        const [d0, d1] = [old, now].map((p) => Math.hypot(p[0] - other[0], p[1] - other[1]));
        if (d1 > 20) zoom(d0 / d1, cx, cy);
      }
      setSpec((s) => ({ ...s, view: [s.view[0] + (ax - bx) * share, s.view[1] + (ax - bx) * share, s.view[2] + (ay - by) * share, s.view[3] + (ay - by) * share] }));
    },
    onPointerUp: (e: ReactPointerEvent) => void touches.current.delete(e.pointerId),
    onPointerCancel: (e: ReactPointerEvent) => void touches.current.delete(e.pointerId),
  };
  useEffect(() => {
    const el = paper.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(e.deltaY > 0 ? 1.12 : 1 / 1.12, ...(viewAt(e.clientX, e.clientY) as [number, number]));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });
  const middle: [number, number] = [(spec.view[0] + spec.view[1]) / 2, (spec.view[2] + spec.view[3]) / 2];

  const done = () => {
    const [x0, x1, y0, y1] = spec.view;
    // 읽을 수 없는 줄·쓰지 않는 문자는 빼고 저장
    const items = spec.items.filter((i, k) => i.src.trim() && !picture.errors[k]);
    const clean: MathSpecGraph = {
      kind: "graph",
      items,
      view: [round(x0, x1 - x0), round(x1, x1 - x0), round(y0, y1 - y0), round(y1, y1 - y0)],
      equal: spec.equal,
      grid: spec.grid,
      ticks: spec.ticks,
      ...(spec.pi ? { pi: true as const } : {}),
      ...(params.length ? { params: Object.fromEntries(params.map((p) => [p, spec.params?.[p] ?? 1])) } : {}),
    };
    onDone(clean, graphSvg(clean, tex ?? undefined));
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal math-dialog graph-dialog" role="dialog" aria-label="함수 그래프" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>
            <ChartSpline size={18} /> {initial ? "그래프 고치기" : "함수 그래프 넣기"}
          </strong>
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="graph-body">
          <div className="graph-left">
            <div className="graph-paper" ref={paper} style={{ aspectRatio: `${W} / ${H}` }} aria-label="그래프 미리 보기: 끌어서 옮기기, 두 손가락으로 확대" dangerouslySetInnerHTML={{ __html: picture.svg }} {...drag} />
            <div className="math-row">
              <button className="math-chip" aria-label="축소" onClick={() => zoom(1.25, ...middle)}>
                <Minus size={16} />
              </button>
              <button className="math-chip" aria-label="확대" onClick={() => zoom(0.8, ...middle)}>
                <Plus size={16} />
              </button>
              <button className="math-chip" aria-label="처음 범위로" onClick={() => patch({ view: spec.pi ? [-2 * PI, 2 * PI, -4, 4] : DEFAULT_VIEW })}>
                <RotateCcw size={15} />
              </button>
              {(
                [
                  ["모눈", "grid"],
                  ["눈금 수", "ticks"],
                  ["π 눈금", "pi"],
                  ["가로세로 같게", "equal"],
                ] as const
              ).map(([label, key]) => (
                <button key={key} className={`math-chip${spec[key] ? " on" : ""}`} aria-pressed={!!spec[key]} onClick={() => patch({ [key]: key === "pi" ? !spec.pi || undefined : !spec[key] })}>
                  {label}
                </button>
              ))}
            </div>
            <div className="graph-range" aria-label="보이는 범위">
              {(["x", "y"] as const).map((axis, k) => (
                <span key={axis}>
                  {[0, 1].map((end) => {
                    const i = k * 2 + end;
                    const span = spec.view[k * 2 + 1] - spec.view[k * 2];
                    return (
                      <span key={end}>
                        {end === 1 && <em>≤ {axis} ≤</em>}
                        <input
                          inputMode="decimal"
                          aria-label={`${axis} ${end ? "끝" : "시작"}`}
                          value={range?.[i] ?? String(round(spec.view[i], span))}
                          onFocus={() => setRange(spec.view.map((v, j) => String(round(v, spec.view[j < 2 ? 1 : 3] - spec.view[j < 2 ? 0 : 2]))))}
                          onChange={(e) => {
                            const next = range!.map((v, j) => (j === i ? e.target.value : v));
                            setRange(next);
                            const nums = next.map((v) => (v.trim() ? Number(v.replace("−", "-")) : NaN));
                            if (nums.every(Number.isFinite) && nums[1] > nums[0] && nums[3] > nums[2]) patch({ view: cleanView(nums) });
                          }}
                          onBlur={() => setRange(null)}
                        />
                      </span>
                    );
                  })}
                </span>
              ))}
            </div>
          </div>
          <div className="graph-right">
            <div className="graph-items">
              {spec.items.map((item, i) => (
                <div key={i} className={`graph-item${focus === i ? " on" : ""}`}>
                  <button
                    className="graph-color"
                    aria-label={`식 ${i + 1} 색 바꾸기`}
                    style={{ background: item.color }}
                    onClick={() => patchItem(i, { color: GRAPH_COLORS[(GRAPH_COLORS.indexOf(item.color) + 1) % GRAPH_COLORS.length] })}
                  />
                  <input
                    ref={(el) => void (inputs.current[i] = el)}
                    value={item.src}
                    placeholder="예: y = x^2 - 2x"
                    aria-label={`식 ${i + 1}`}
                    aria-invalid={!!picture.errors[i]}
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    onFocus={() => setFocus(i)}
                    onChange={(e) => patchItem(i, { src: e.target.value })}
                    onKeyDown={(e) => e.key === "Enter" && spec.items.length < MAX_ITEMS && addItem()}
                  />
                  <button className="pp-icon" aria-label="식 이름표" aria-pressed={!!item.label} title="그래프 옆에 식 적기" onClick={() => patchItem(i, { label: item.label ? undefined : true })}>
                    {item.label ? <Tag size={16} /> : <Tag size={16} opacity={0.35} />}
                  </button>
                  <button className="pp-icon" aria-label="점선" aria-pressed={!!item.dash} title="점선으로" onClick={() => patchItem(i, { dash: item.dash ? undefined : true })}>
                    <DashIcon on={!!item.dash} />
                  </button>
                  <button
                    className="pp-icon"
                    aria-label={`식 ${i + 1} 지우기`}
                    onClick={() => {
                      setSpec((s) => ({ ...s, items: s.items.length > 1 ? s.items.filter((_, k) => k !== i) : EMPTY.items }));
                      setFocus(0);
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                  {focus === i && item.src.trim() && !picture.errors[i] && (
                    <div className="graph-span">
                      <input value={item.from ?? ""} placeholder="처음" aria-label="그릴 범위의 처음" onChange={(e) => patchItem(i, { from: e.target.value })} />
                      <em>≤ x ≤</em>
                      <input value={item.to ?? ""} placeholder="끝" aria-label="그릴 범위의 끝" onChange={(e) => patchItem(i, { to: e.target.value })} />
                      <small>비워 두면 전체</small>
                    </div>
                  )}
                  {picture.errors[i] && <p role="alert">{picture.errors[i]}</p>}
                </div>
              ))}
              {spec.items.length < MAX_ITEMS && (
                <button className="math-chip" onClick={addItem}>
                  <Plus size={15} /> 식 더하기
                </button>
              )}
            </div>
            {params.length > 0 && (
              <div className="graph-params">
                {params.map((p) => {
                  const v = spec.params?.[p] ?? 1;
                  return (
                    <label key={p}>
                      <i>{p}</i>
                      <input type="range" min={-5} max={5} step={0.1} value={v} aria-label={`${p} 값`} onChange={(e) => patch({ params: { ...spec.params, [p]: Number(e.target.value) } })} />
                      <output>{String(v).replace("-", "−")}</output>
                    </label>
                  );
                })}
              </div>
            )}
            <div className="graph-quick" aria-label="빠른 글쇠" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
              {QUICK.map(([label, text]) => (
                <button key={label} onClick={() => insert(text)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="ts-label">본보기 (누르면 식이 더해집니다)</div>
            <div className="graph-presets">
              {PRESETS.map((p) => (
                <button key={p.label} className="math-chip" onClick={() => usePreset(p)}>
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>
        <footer className="math-foot">
          <span />
          <button className="btn ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn primary" disabled={!drawn} onClick={done}>
            <Check size={17} /> {initial ? "고치기" : "넣기"}
          </button>
        </footer>
      </section>
    </div>
  );
}

const DashIcon = ({ on }: { on: boolean }) => (
  <svg width={18} height={18} viewBox="0 0 18 18" aria-hidden="true" opacity={on ? 1 : 0.35}>
    <path d="M1 9h16" stroke="currentColor" strokeWidth={2.4} strokeDasharray="4 2.6" />
  </svg>
);
