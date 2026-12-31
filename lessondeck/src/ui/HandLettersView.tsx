import { Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TextMatch } from "../ink/handMatch";
import type { HandLetters, JamoForm } from "../ink/handShapes";
import { BASE_CONSONANTS, BASE_VOWELS, DIGITS, jamoGroup, jamoHabits, joinedJamo, type JamoGroup } from "../ink/handWords";
import type { JamoRole, P2 } from "../ink/hangul";

// 내 글씨 배우기 — 결과 화면의 "이렇게 쓰시는군요"와 "알아본 자모" (v1.7, SPEC 6장)

/** 획 번호 자리: 획의 시작. 앞 번호와 겹치면(ㅁ의 두 획은 같은 데서 시작한다) 획을 따라 조금 나아간 곳 */
function numberSpots(strokes: P2[][]): P2[] {
  const out: P2[] = [];
  for (const l of strokes) out.push(l.find((q) => out.every((o) => Math.hypot(o[0] - q[0], o[1] - q[1]) > 14)) ?? l[l.length - 1]);
  return out;
}

/** 자모 하나를 그 사람이 쓴 모양 그대로 (viewBox 100×100 가운데에) */
function JamoGlyph({ form, numbers = false }: { form: JamoForm; numbers?: boolean }) {
  const strokes = useMemo(() => {
    const list = form.s.map((p) => Array.from({ length: p.length >> 1 }, (_, i): P2 => [p[i * 2], p[i * 2 + 1]]));
    const all = list.flat();
    const w = Math.max(...all.map((q) => q[0]));
    const h = Math.max(...all.map((q) => q[1]));
    // 긴 변이 1이다. 점처럼 작은 자모(ㅡ)도 가운데에
    return list.map((l) => l.map(([x, y]): P2 => [50 + (x - w / 2) * 68, 50 + (y - h / 2) * 68]));
  }, [form]);
  const path = (l: P2[]) => {
    let d = `M${l[0][0].toFixed(1)} ${l[0][1].toFixed(1)}`;
    for (let i = 1; i < l.length - 1; i++) d += `Q${l[i][0].toFixed(1)} ${l[i][1].toFixed(1)} ${((l[i][0] + l[i + 1][0]) / 2).toFixed(1)} ${((l[i][1] + l[i + 1][1]) / 2).toFixed(1)}`;
    const e = l[l.length - 1];
    return `${d}L${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
  };
  return (
    <svg viewBox="0 0 100 100" aria-hidden>
      {strokes.map((l, i) => (
        <path key={i} d={path(l)} />
      ))}
      {numbers &&
        strokes.length > 1 &&
        numberSpots(strokes).map(([x, y], i) => (
          <g key={i} className="hl-no">
            <circle cx={x} cy={y} r={6.5} />
            <text x={x} y={y + 3.2}>
              {i + 1}
            </text>
          </g>
        ))}
    </svg>
  );
}

const GROUPS: { name: JamoGroup; base: string[] }[] = [
  { name: "자음", base: BASE_CONSONANTS },
  { name: "모음", base: BASE_VOWELS },
  { name: "숫자·부호", base: DIGITS },
];

export interface LearnState {
  /** 배우는 중이면 null */
  letters: HandLetters | null;
  /** 이번에 쓴 글자 · 그중 알아본 글자 */
  total: number;
  good: number;
  /** 못 알아봐 배우지 않음 */
  failed: boolean;
}

/** "이렇게 쓰시는군요": 배운 자모 칸 + 누르면 크게·버릇 */
export function LettersPanel({ state, onMore }: { state: LearnState; onMore: (() => void) | null }) {
  const [pick, setPick] = useState<string | null>(null);
  const { letters, total, good, failed } = state;
  const jamo = letters?.jamo ?? [];
  // 처음엔 가장 할 말이 많은 자모를 펼쳐 둔다 (이어 쓰는 것 가운데 많이 본 것, 없으면 ㅎ)
  const first = useMemo(() => {
    const j = joinedJamo(jamo);
    return [...jamo].filter((f) => j.includes(f.jamo)).sort((a, b) => b.n - a.n)[0] ?? jamo.find((f) => f.jamo === "ㅎ") ?? jamo[0] ?? null;
  }, [jamo]);
  const form = jamo.find((f) => f.jamo === pick) ?? first;
  if (failed)
    return (
      <section className="hl-panel" aria-label="배운 글씨">
        <p className="hl-lead">글씨를 알아보기 어려웠습니다 — 견본대로 차례로 써 주세요.</p>
        <p className="hl-sub">
          쓰신 것이 견본과 많이 달라 글씨는 배우지 않았습니다. 필압·손떨림은 그대로 맞춥니다.
        </p>
      </section>
    );
  if (!letters)
    return (
      <section className="hl-panel" aria-label="배운 글씨" aria-busy>
        <p className="hl-lead">쓰신 글씨를 자모마다 살펴보는 중…</p>
      </section>
    );
  return (
    <section className="hl-panel" aria-label="배운 글씨">
      <p className="hl-lead">이렇게 쓰시는군요</p>
      <p className="hl-sub">
        자모·숫자 {jamo.length}가지를 배웠습니다 · 글자 {total}자 가운데 {good}자를 알아봄
      </p>
      <div className="hl-main">
        <div className="hl-groups">
          {GROUPS.map(({ name, base }) => {
            const mine = jamo.filter((f) => jamoGroup(f.jamo) === name);
            const missing = base.filter((b) => !mine.some((f) => f.jamo === b));
            return (
              <div key={name} className="hl-group" role="group" aria-label={name}>
                <b>{name}</b>
                <div className="hl-grid">
                  {mine.map((f) => (
                    <button key={f.jamo} className={`hl-cell${form?.jamo === f.jamo ? " on" : ""}`} aria-label={`${f.jamo} ${f.n}번`} aria-pressed={form?.jamo === f.jamo} onClick={() => setPick(f.jamo)}>
                      <JamoGlyph form={f} />
                      <small>
                        {f.jamo} <i>{f.n}</i>
                      </small>
                    </button>
                  ))}
                  {missing.map((j) => (
                    <span key={j} className="hl-cell none" aria-label={`${j} 아직`}>
                      {j}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
        {form && (
          <div className="hl-detail" aria-live="polite" aria-label={`${form.jamo} 자세히`}>
            <div className="hl-big">
              <JamoGlyph form={form} numbers />
            </div>
            <p className="hl-name">
              {form.jamo} <small>{form.n}번 보았습니다</small>
            </p>
            {jamoHabits(form).map((t) => (
              <p key={t} className="hl-habit">
                {t}
              </p>
            ))}
          </div>
        )}
      </div>
      {onMore && (
        <button className="btn hl-more" onClick={onMore}>
          <Plus size={16} /> 더 가르치기 <small>많이 쓸수록 더 정확해집니다</small>
        </button>
      )}
    </section>
  );
}

const ROLE_COLOR: Record<JamoRole, string> = { L: "#2563eb", T: "#2563eb", V: "#ea6a1f", B: "#15924b", S: "#7c3aed" };

/** 한 문장을 어떻게 나누어 읽었는지: 초성 파랑 · 모음 주황 · 받침 초록 (못 읽은 획은 회색) */
export function ReadPane({ ink, match }: { ink: P2[][]; match: TextMatch }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const c = canvasRef.current;
    const all = ink.flat();
    if (!c || !width || !all.length) return;
    const m = 12;
    const x0 = Math.min(...all.map((q) => q[0])) - m;
    const y0 = Math.min(...all.map((q) => q[1])) - m;
    const w = Math.max(...all.map((q) => q[0])) + m - x0;
    const h = Math.max(...all.map((q) => q[1])) + m - y0;
    const k = Math.min(1, width / w);
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.max(1, Math.round(w * k * dpr));
    c.height = Math.max(1, Math.round(h * k * dpr));
    c.style.width = `${w * k}px`;
    c.style.height = `${h * k}px`;
    const ctx = c.getContext("2d")!;
    ctx.setTransform(dpr * k, 0, 0, dpr * k, -x0 * dpr * k, -y0 * dpr * k);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const line = (pts: P2[], color: string, wide: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = wide;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
      if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.1, pts[0][1]);
      ctx.stroke();
    };
    for (const s of ink) line(s, "#c3bdb6", 2);
    for (const g of match.glyphs) for (const p of g.parts) for (const q of p.pieces) line(ink[q.stroke].slice(q.from, q.to + 1), ROLE_COLOR[p.role], 3.2);
  }, [ink, match, width]);
  return (
    <div className="hc-view" ref={wrapRef}>
      <canvas ref={canvasRef} aria-label="알아본 자모" />
    </div>
  );
}
