import { JAMO_ORDER, type JamoRole, type P2 } from "./hangul";
import { GOOD_COST, type TextMatch } from "./handMatch";

// 내 글씨 배우기 (v1.7, SPEC 5장 `lessondeck.handLetters` · 6장 "내 글씨 배우기")
//  - 획 본(StrokeForm): 이 사람이 되풀이해 쓰는 획 하나의 평균 모양. 노트에 쓴 획이 이 가운데 하나로 뚜렷하게 알아보이면
//    (1) 도형 보정·끝 다듬기가 건드리지 않게 지키고 (2) "내 글씨로 다듬기"가 그 평균 쪽으로 조금만 옮긴다.
//    같은 사람이 쓴 같은 글자를 평균하면 한 번 쓴 것보다 반듯하다 — 표준 글꼴이 아니라 자기 글씨로 고르게 하는 것이다
//  - 자모 본(JamoForm): 결과 화면에 보여 주는 "이렇게 쓰시는군요" — 자모마다 가장 가운데인 한 번의 모양과 버릇

/** 획 본에 두는 점 수 */
export const FORM_POINTS = 24;
/** 자모 본에 두는 획마다의 점 수 */
const JAMO_POINTS = 16;

export interface StrokeForm {
  /** 평소 필기에서 저절로 생긴 본은 "". 어느 자모의 몇 번째 획인지 ("ㅎT3" = 위에 놓인 ㅎ의 셋째 획, "ㄴB1" = 받침 ㄴ, 이어 쓴 것은 "ㅏV2ㄴB1") */
  name: string;
  /** 평균에 든 횟수 */
  n: number;
  /** 평균 모양: 무게중심 0, 크기(퍼진 정도) 1로 맞춘 x,y,x,y… */
  p: number[];
  /** 한 번씩 쓴 모양이 평균에서 벗어나는 정도 (크기 1에 대해) */
  dev: number;
}

export interface JamoForm {
  jamo: string;
  /** 몇 번 보았나 */
  n: number;
  /** 가장 가운데인 한 번의 획들: 자모 상자의 긴 변을 1로, x,y,x,y… */
  s: number[][];
  /** 고른 정도 0~1 (1 = 매번 같은 모양). 한 번만 보았으면 없음 */
  even?: number;
  /** 획을 이어 쓰는 버릇: 보통보다 적은 획으로 (예: ㅎ 3획을 1획으로) */
  strokes: number;
  /** 옆 자모와 이어 쓴 횟수 */
  joined?: number;
}

export interface HandLetters {
  v: 1;
  forms: StrokeForm[];
  jamo: JamoForm[];
  /** 따라 쓸 때 획의 크기 (긴 변, 화면 px — 큰 쪽에서 1/5 자리) */
  size?: number;
}

export type TidyLevel = 0 | 1 | 2 | 3;
export const TIDY_LABELS: Record<TidyLevel, string> = { 0: "끄기", 1: "약하게", 2: "보통", 3: "강하게" };
/** 평균 쪽으로 옮기는 비율 · 옮기는 거리의 위 한계(획 긴 변 비율) · 곧은 획(ㅡ·ㅣ)의 기울기를 옮기는 비율 */
const TIDY = { 0: { pull: 0, cap: 0, line: 0 }, 1: { pull: 0.45, cap: 0.07, line: 0 }, 2: { pull: 0.7, cap: 0.11, line: 0.5 }, 3: { pull: 0.95, cap: 0.17, line: 0.85 } } as const;

// ── 획 하나의 모양 ──

/** 호 길이로 고르게 n점 */
export function evenPoints(pts: readonly P2[], n: number): P2[] {
  const seg = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = seg[seg.length - 1];
  const out: P2[] = [];
  let k = 1;
  for (let i = 0; i < n; i++) {
    const s = (L * i) / (n - 1);
    while (k < seg.length - 1 && seg[k] < s) k++;
    if (pts.length < 2 || L === 0) {
      out.push([pts[0][0], pts[0][1]]);
      continue;
    }
    const f = (s - seg[k - 1]) / Math.max(1e-9, seg[k] - seg[k - 1]);
    out.push([pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f]);
  }
  return out;
}

interface Norm {
  p: P2[];
  cx: number;
  cy: number;
  k: number;
}

/** 무게중심 0, 퍼진 정도(제곱 평균 거리) 1 */
function normal(p: readonly P2[]): Norm {
  const n = p.length;
  let cx = 0;
  let cy = 0;
  for (const [x, y] of p) {
    cx += x / n;
    cy += y / n;
  }
  let k = 0;
  for (const [x, y] of p) k += ((x - cx) ** 2 + (y - cy) ** 2) / n;
  k = Math.sqrt(k) || 1;
  return { p: p.map(([x, y]): P2 => [(x - cx) / k, (y - cy) / k]), cx, cy, k };
}

const flat = (p: readonly P2[]) => p.flatMap(([x, y]) => [round3(x), round3(y)]);
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const unflat = (p: readonly number[]): P2[] => Array.from({ length: p.length >> 1 }, (_, i): P2 => [p[i * 2], p[i * 2 + 1]]);

/** 얼마나 둥글거나 꺾였나: 짧은 쪽 퍼짐 ÷ 긴 쪽 퍼짐 (곧은 선 0) */
function bulk(p: readonly P2[]): number {
  let a = 0;
  let b = 0;
  let c = 0;
  for (const [x, y] of p) {
    a += x * x;
    b += x * y;
    c += y * y;
  }
  const t = a + c;
  const d = Math.sqrt(Math.max(0, ((a - c) / 2) ** 2 + b * b));
  return Math.sqrt(Math.max(0, t / 2 - d) / Math.max(1e-9, t / 2 + d));
}
/** 이보다 곧은 획(ㅡ·ㅣ·꼭지)은 약하게에서는 건드리지 않는다 */
const STRAIGHT_BULK = 0.12;

/** 점마다 짝짓기 (동적 시간 맞춤, 폭 제한): a의 점 i에 맞는 b의 자리(소수) */
function warp(a: readonly P2[], b: readonly P2[], band = 4): number[] {
  const n = a.length;
  const m = b.length;
  const W = m + 1;
  const D = new Float64Array((n + 1) * W).fill(Infinity);
  D[0] = 0;
  for (let i = 1; i <= n; i++) {
    const mid = (i * m) / n;
    for (let j = Math.max(1, Math.floor(mid - band)); j <= Math.min(m, Math.ceil(mid + band)); j++) {
      const d = (a[i - 1][0] - b[j - 1][0]) ** 2 + (a[i - 1][1] - b[j - 1][1]) ** 2;
      const diag = D[(i - 1) * W + j - 1];
      const side = Math.min(D[(i - 1) * W + j], D[i * W + j - 1]) + 0.004;
      D[i * W + j] = d + Math.min(diag, side);
    }
  }
  const sum = new Array<number>(n).fill(0);
  const cnt = new Array<number>(n).fill(0);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    sum[i - 1] += j - 1;
    cnt[i - 1]++;
    const dg = D[(i - 1) * W + j - 1];
    const up = D[(i - 1) * W + j];
    const lf = D[i * W + j - 1];
    if (dg <= up && dg <= lf) (i--, j--);
    else if (up <= lf) i--;
    else j--;
  }
  return sum.map((v, k) => (cnt[k] ? v / cnt[k] : (k * (m - 1)) / (n - 1)));
}

const lerpAt = (p: readonly P2[], t: number): P2 => {
  const i = Math.max(0, Math.min(p.length - 2, Math.floor(t)));
  const f = t - i;
  return [p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f];
};

/** b를 a의 점 자리에 맞춰 다시 찍는다 (꺾이는 곳끼리 만나게) */
const alignTo = (a: readonly P2[], b: readonly P2[]): P2[] => warp(a, b).map((t) => lerpAt(b, t));

/** 두 모양의 어긋남: 점끼리 맞춘 뒤 제곱 평균 거리 (크기 1에 대해) */
function apart(a: readonly P2[], b: readonly P2[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i][0] - b[i][0]) ** 2 + (a[i][1] - b[i][1]) ** 2;
  return Math.sqrt(s / a.length);
}

/** 가장 가운데인 것을 찾을 때 견줄 만큼 */
const MID_MAX = 12;

/** 평균 모양: 가장 가운데인 것에 나머지를 맞춰 점마다 평균 (두 번) */
function average(list: P2[][]): { mean: P2[]; dev: number; mid: number } {
  let mid = 0;
  if (list.length > 2) {
    // 많이 본 획(ㅇ 서른 번)은 그 가운데 열둘끼리만 견준다
    const some = list.length > MID_MAX ? Array.from({ length: MID_MAX }, (_, i) => list[Math.floor((i * list.length) / MID_MAX)]) : list;
    let best = Infinity;
    some.forEach((a) => {
      const s = some.reduce((t, b) => t + apart(a, alignTo(a, b)), 0);
      if (s < best) (best = s), (mid = list.indexOf(a));
    });
  }
  let mean = list[mid];
  let dev = 0;
  for (let round = 0; round < 2; round++) {
    const base = mean;
    const al = list.map((b) => alignTo(base, b));
    mean = normal(base.map((_, i): P2 => [al.reduce((s, q) => s + q[i][0], 0) / al.length, al.reduce((s, q) => s + q[i][1], 0) / al.length])).p;
    dev = Math.sqrt(al.reduce((s, q) => s + apart(mean, q) ** 2, 0) / al.length);
  }
  return { mean, dev, mid };
}

// ── 배우기 ──

/** 이보다 가까우면 같은 획 본에 넣는다 */
const SAME_FORM = 0.34;
/** 자모가 달라도 이만큼 같으면 한 본으로 */
const MERGE_FORM = 0.1;
/** 획 본은 많아야 이만큼 (많이 쓴 것부터) */
const FORMS_MAX = 160;

/** 보통(또박또박) 쓸 때의 획 수 */
const PLAIN_STROKES: Record<string, number> = { "ㄱ": 1, "ㄴ": 1, "ㄷ": 2, "ㄹ": 3, "ㅁ": 3, "ㅂ": 4, "ㅅ": 2, "ㅇ": 1, "ㅈ": 2, "ㅊ": 3, "ㅋ": 2, "ㅌ": 3, "ㅍ": 4, "ㅎ": 3, "ㅏ": 2, "ㅑ": 3, "ㅓ": 2, "ㅕ": 3, "ㅗ": 2, "ㅛ": 3, "ㅜ": 2, "ㅠ": 3, "ㅡ": 1, "ㅣ": 1, "ㅐ": 3, "ㅔ": 3, "ㅒ": 4, "ㅖ": 4 };
export const plainStrokes = (jamo: string): number => PLAIN_STROKES[jamo] ?? 1;

interface JamoSample {
  jamo: string;
  role: JamoRole;
  strokes: P2[][];
  joined: boolean;
}

export interface Written {
  match: TextMatch;
  strokes: readonly (readonly P2[])[];
}

/** 맞댄 문장들에서 자모마다 쓴 모양을 모은다 (믿을 만한 글자만) */
export function jamoSamples(list: readonly Written[]): JamoSample[] {
  const out: JamoSample[] = [];
  for (const { match, strokes } of list) {
    for (const g of match.glyphs) {
      if (g.cost > GOOD_COST) continue;
      for (const part of g.parts) {
        const pieces = part.pieces.filter((q) => q.to > q.from || strokes[q.stroke].length === 1);
        if (!pieces.length) continue;
        out.push({
          jamo: part.jamo,
          role: part.role,
          strokes: pieces.map((q) => strokes[q.stroke].slice(q.from, q.to + 1).map(([x, y]): P2 => [x, y])),
          joined: pieces.some((q) => q.from > 0 || q.to < strokes[q.stroke].length - 1),
        });
      }
    }
  }
  return out;
}

/** 자모 하나를 견줄 수 있게: 획을 이은 한 줄로, 상자로 맞춰 (자리·크기는 빼고 모양만) */
function jamoVector(s: P2[][]): P2[] {
  return normal(s.flatMap((q) => evenPoints(q, Math.max(2, Math.round(48 / s.length))))).p;
}

function jamoForms(samples: JamoSample[]): JamoForm[] {
  const by = new Map<string, JamoSample[]>();
  for (const s of samples) by.set(s.jamo, [...(by.get(s.jamo) ?? []), s]);
  const out: JamoForm[] = [];
  for (const [jamo, all] of by) {
    // 같은 획 수로 쓴 것이 가장 많은 무리에서 고른다
    const groups = new Map<number, JamoSample[]>();
    for (const s of all) groups.set(s.strokes.length, [...(groups.get(s.strokes.length) ?? []), s]);
    const main = [...groups.values()].sort((a, b) => b.length - a.length || a[0].strokes.length - b[0].strokes.length)[0];
    const vec = main.map((s) => jamoVector(s.strokes));
    let mid = 0;
    let best = Infinity;
    let spread = 0;
    vec.forEach((a, i) => {
      const s = vec.reduce((t, b) => t + (a === b || a.length !== b.length ? 0 : apart(a, b)), 0) / Math.max(1, vec.length - 1);
      // 같은 값이면 다른 자모와 이어지지 않은 것을
      const v = s + (main[i].joined ? 0.05 : 0);
      if (v < best) (best = v), (mid = i), (spread = s);
    });
    const pick = main[mid].strokes;
    const pts = pick.flat();
    const x0 = Math.min(...pts.map((q) => q[0]));
    const y0 = Math.min(...pts.map((q) => q[1]));
    const k = Math.max(Math.max(...pts.map((q) => q[0])) - x0, Math.max(...pts.map((q) => q[1])) - y0) || 1;
    const joined = all.filter((s) => s.joined).length;
    out.push({
      jamo,
      n: all.length,
      s: pick.map((q) => flat(evenPoints(q, JAMO_POINTS).map(([x, y]): P2 => [(x - x0) / k, (y - y0) / k]))),
      ...(all.length > 1 ? { even: round3(Math.max(0, 1 - spread * 0.9) * (main.length / all.length) ** 0.25) } : {}),
      strokes: main[0].strokes.length,
      ...(joined ? { joined } : {}),
    });
  }
  const at = (j: string) => (JAMO_ORDER.includes(j) ? JAMO_ORDER.indexOf(j) : 100 + j.codePointAt(0)!);
  return out.sort((a, b) => at(a.jamo) - at(b.jamo));
}

/** 획마다 이름 붙이기: 그 획에 든 자모와 그 자모의 몇 번째 획인지 */
function strokeNames({ match, strokes }: Written): string[] {
  const names = strokes.map(() => "");
  for (const g of match.glyphs) {
    if (g.cost > GOOD_COST) continue;
    for (const part of g.parts) part.pieces.forEach((q, i) => (names[q.stroke] += `${part.jamo}${part.role}${i + 1}`));
  }
  return names;
}

/** 획의 긴 변 */
export function longSide(pts: readonly P2[]): number {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return pts.length ? Math.max(x1 - x0, y1 - y0) : 0;
}

/** 크기들 가운데 큰 쪽 1/5 자리 */
const upper = (v: readonly number[]): number | undefined => [...v].sort((a, b) => a - b)[Math.floor(v.length * 0.8)];

const SIZE_DEFAULT = 48;
const clampSize = (v: number) => Math.max(8, Math.min(400, Math.round(v)));
const strokeSize = (list: readonly Written[]): number => clampSize(upper(list.flatMap((w) => w.strokes.map(longSide))) ?? SIZE_DEFAULT);

/** 지금 쓰는 글씨 획의 크기: 최근 글씨 획(화면 px)이 셋 넘으면 거기서, 아니면 따라 쓸 때의 크기 */
export const letterSize = (letters: HandLetters, recent: readonly number[]): number => (recent.length >= 3 ? upper(recent)! : (letters.size ?? SIZE_DEFAULT));

/** 따라 쓴 문장들에서 내 글씨를 배운다 */
export function learnLetters(list: readonly Written[]): HandLetters {
  const groups: { name: string; list: P2[][] }[] = [];
  // 자모와 자리가 같은 것끼리만 모은다 (받침 ㄴ은 납작하고 초성 ㄴ은 길쭉하다). 같은 자리라도 다르게 쓴 것(이어 쓴 ㅎ 등)은 따로
  const add = (name: string, p: P2[]) => {
    let best: (typeof groups)[number] | null = null;
    let bd = SAME_FORM;
    for (const g of groups) {
      if (g.name !== name) continue;
      const d = apart(g.list[0], alignTo(g.list[0], p));
      if (d < bd) (bd = d), (best = g);
    }
    if (best) best.list.push(p);
    else groups.push({ name, list: [p] });
  };
  for (const w of list) {
    const names = strokeNames(w);
    w.strokes.forEach((s, i) => {
      if (!names[i] || s.length < 4) return;
      add(names[i], normal(evenPoints(s, FORM_POINTS)).p);
    });
  }
  // 모양이 정말 같은 본은 합쳐 횟수를 늘린다 (ㅏ와 ㅣ의 세로획, ㅇ과 ㅎ의 동그라미)
  const forms: { name: string; list: P2[][]; mean: P2[]; dev: number }[] = [];
  for (const g of groups.sort((a, b) => b.list.length - a.list.length)) {
    const own = average(g.list);
    let best = -1;
    let bd = MERGE_FORM;
    forms.forEach((f, i) => {
      const d = apart(f.mean, alignTo(f.mean, own.mean));
      if (d < bd) (bd = d), (best = i);
    });
    if (best < 0) forms.push({ ...g, mean: own.mean, dev: own.dev });
    else {
      const l = [...forms[best].list, ...g.list];
      const { mean, dev } = average(l);
      forms[best] = { name: forms[best].name, list: l, mean, dev };
    }
  }
  const out = forms
    .sort((a, b) => b.list.length - a.list.length)
    .slice(0, FORMS_MAX)
    .map(({ name, list: l, mean, dev }): StrokeForm => ({ name, n: l.length, p: flat(mean), dev: round3(dev) }));
  return { v: 1, forms: out, jamo: jamoForms(jamoSamples(list)), size: strokeSize(list) };
}

/** 다시 쓴 자모로 바꾸기·더 배우기: 새로 배운 것을 앞에 두고 합친다 */
export function mergeLetters(old: HandLetters, add: HandLetters): HandLetters {
  const forms = old.forms.map((f) => ({ ...f }));
  for (const f of add.forms) {
    const p = unflat(f.p);
    let best = -1;
    let bd = SAME_FORM;
    forms.forEach((g, i) => {
      const d = apart(unflat(g.p), alignTo(unflat(g.p), p));
      // 다른 자모·자리의 획과는 정말 같은 모양일 때만 (받침 ㄴ이 초성 ㄴ과 섞이지 않게). 저절로 생긴 본은 이름을 얻는다
      if (d < bd && (g.name === f.name || !g.name || !f.name || d < MERGE_FORM)) (bd = d), (best = i);
    });
    if (best < 0) forms.push(f);
    else {
      const g = forms[best];
      const base = unflat(g.p);
      const al = alignTo(base, p);
      const w = f.n / (f.n + g.n);
      forms[best] = { ...g, name: g.name || f.name, n: g.n + f.n, p: flat(normal(base.map(([x, y], i): P2 => [x + (al[i][0] - x) * w, y + (al[i][1] - y) * w])).p), dev: round3(Math.max(g.dev, f.dev, bd * 0.5)) };
    }
  }
  const jamo = new Map(old.jamo.map((j) => [j.jamo, j]));
  for (const j of add.jamo) jamo.set(j.jamo, { ...j, n: j.n + (jamo.get(j.jamo)?.n ?? 0) });
  const at = (j: string) => (JAMO_ORDER.includes(j) ? JAMO_ORDER.indexOf(j) : 100 + j.codePointAt(0)!);
  return { v: 1, forms: forms.sort((a, b) => b.n - a.n).slice(0, FORMS_MAX), jamo: [...jamo.values()].sort((a, b) => at(a.jamo) - at(b.jamo)), size: old.size ?? add.size };
}

// ── 알아보기 ──

export interface Recognized {
  form: StrokeForm;
  /** 그 본이 후보들 가운데 차지한 몫 0~1 · 섞은 본들의 (무게 준) 횟수 */
  share: number;
  n: number;
  /** 가장 가까운 본과의 어긋남 (크기 1에 대해) */
  off: number;
  /** 0~1 얼마나 뚜렷한가 */
  sure: number;
  /** 뜻한 모양: 후보 본들을 쓴 획의 자리·크기에 놓고 섞은 것 (FORM_POINTS점) */
  fit: P2[];
  /** 쓴 획을 고르게 찍은 점 (FORM_POINTS점) */
  even: P2[];
}

/** 이만큼까지는 내 글씨로 온전히 믿고, OFF_MAX에서 0이 된다 (크기 1에 대해) */
const OFF_FULL = 0.22;
const OFF_MAX = 0.42;
/** 같은 획을 쓸 때마다 흔들리는 정도의 어림: 후보를 섞는 무게에 쓴다 */
const SPREAD = 0.08;

/** 본 자신의 비율·기울기를 지키는 정도 (0이면 쓴 획의 비율·기울기를 그대로 따라가 고르게 되지 않는다) */
const KEEP_SHAPE = 1.5;

/** 본을 획에 맞추는 변환: 크기·자리는 그대로 두고, 가로세로 비율과 기울기는 조금만 따라간다 */
function placeForm(form: readonly P2[], target: readonly P2[]): P2[] {
  // 최소 제곱 아핀 (가로·세로 각각) + 원래 모양 쪽으로 잡아당기기
  let xx = 0;
  let xy = 0;
  let yy = 0;
  let xu = 0;
  let yu = 0;
  let xv = 0;
  let yv = 0;
  for (let i = 0; i < form.length; i++) {
    const [x, y] = form[i];
    const [u, v] = target[i];
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xu += x * u;
    yu += y * u;
    xv += x * v;
    yv += y * v;
  }
  const r = form.length * KEEP_SHAPE;
  const X = xx + r;
  const Y = yy + r;
  const det = X * Y - xy * xy || 1e-9;
  const a = ((xu + r) * Y - yu * xy) / det;
  const b = (yu * X - (xu + r) * xy) / det;
  const c = (xv * Y - (yv + r) * xy) / det;
  const d = ((yv + r) * X - xv * xy) / det;
  return form.map(([x, y]): P2 => [a * x + b * y, c * x + d * y]);
}

/**
 * 쓴 획(화면 px)이 배운 획 가운데 무엇인지. 뚜렷하지 않으면 null.
 * 비슷한 본이 여럿이면(받침 ㄴ과 ㄷ의 아래 획) 하나를 고르지 않고, 가까울수록·자주 쓴 획일수록 무겁게 섞은 모양을 뜻한 모양으로 본다
 * — 헷갈릴수록 섞인 모양이 쓴 획에 가까워 저절로 덜 옮긴다
 */
export function recognize(pts: readonly P2[], letters: HandLetters): Recognized | null {
  if (pts.length < 4) return null;
  const even = evenPoints(pts, FORM_POINTS);
  const nm = normal(even);
  const near: { form: StrokeForm; raw: number; al: P2[]; w: number }[] = [];
  let off = Infinity;
  for (const form of letters.forms) {
    // 저절로 생긴 본은 자리를 잡기 전까지 견주지 않는다
    if (!form.name && !ready(form)) continue;
    const p = unflat(form.p);
    // 처음·끝·가운데가 멀면 볼 것도 없다
    let quick = 0;
    for (const i of [0, 6, 12, 18, FORM_POINTS - 1]) quick += (p[i][0] - nm.p[i][0]) ** 2 + (p[i][1] - nm.p[i][1]) ** 2;
    if (quick > 5) continue;
    const al = alignTo(nm.p, p);
    const raw = apart(nm.p, al);
    if (raw >= OFF_MAX) continue;
    off = Math.min(off, raw);
    near.push({ form, raw, al, w: 0 });
  }
  if (!near.length) return null;
  let sum = 0;
  let n = 0;
  let best = near[0];
  for (const c of near) {
    c.w = Math.min(c.form.n, ABSORB_CAP) * Math.exp((off * off - c.raw * c.raw) / (2 * SPREAD * SPREAD));
    sum += c.w;
    if (c.w > best.w) best = c;
  }
  const mix = nm.p.map((): P2 => [0, 0]);
  for (const c of near) {
    const w = c.w / sum;
    if (w < 0.02) continue;
    n += c.form.n * w;
    placeForm(c.al, nm.p).forEach(([x, y], i) => {
      mix[i][0] += x * w;
      mix[i][1] += y * w;
    });
  }
  const sure = Math.max(0, Math.min(1, (OFF_MAX - off) / (OFF_MAX - OFF_FULL)));
  return { form: best.form, share: best.w / sum, n, off, sure, fit: mix.map(([x, y]): P2 => [x * nm.k + nm.cx, y * nm.k + nm.cy]), even };
}

/** 본이 이만큼은 쌓여야 다듬는 데 쓴다: 따라 쓴 문장에서 배운 것 · 평소 필기에서 저절로 생긴 것 */
const LEARNT_N = 2;
const FOUND_N = 3;
const ready = (f: StrokeForm) => f.n >= (f.name ? LEARNT_N : FOUND_N);

/** 이만큼 뚜렷하면 내 글씨의 획으로 본다 (도형으로 바꾸지 않는다) */
const GUARD_SURE = 0.75;
/** 글씨 획 크기의 이 배까지: 도형과 구별되는 획(ㄹ·ㅎ·ㅈ) · 도형처럼 생긴 획(ㅇ·ㅁ·ㅡ) */
const GUARD_WIDE = 4;
const GUARD_NEAR = 1.6;

/** 도형처럼 생긴 획: 처음과 끝이 만나는 고리이거나 곧은 줄 */
function shapeLike(p: readonly P2[]): boolean {
  const [a, b] = [p[0], p[p.length - 1]];
  return bulk(p) < STRAIGHT_BULK || Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.75;
}

/** 알아본 획이 정말 글씨인지: 글씨만 하면 모두, 그보다 크면 도형과 다르게 생기고 뚜렷한 것만 */
function asLetter(r: Recognized, long: number, size: number): boolean {
  if (!ready(r.form)) return false;
  if (long <= size * GUARD_NEAR) return true;
  return r.sure >= GUARD_SURE && long <= size * GUARD_WIDE && !shapeLike(unflat(r.form.p)) && !shapeLike(normal(r.even).p);
}

/** 이 획(화면 px)이 내 글씨라 도형 보정이 바꾸면 안 되는지. 크게 그린 동그라미·네모·직선은 도형으로 둔다. size: letterSize */
export function isMyLetter(pts: readonly P2[], letters: HandLetters, size = letters.size ?? SIZE_DEFAULT): boolean {
  const long = longSide(pts);
  if (long > size * GUARD_WIDE) return false;
  const r = recognize(pts, letters);
  return !!r && r.sure >= GUARD_SURE && asLetter(r, long, size);
}

export interface TidyResult {
  points: P2[];
  name: string;
  /** 가장 많이 옮긴 거리 px */
  moved: number;
}

/**
 * 내 글씨로 다듬기: 쓴 획을 배운 평균 모양 쪽으로 조금 옮긴다. 알아보지 못하거나 글씨가 아니면(크게 그린 도형) null (쓴 그대로).
 * 점 수·차례는 그대로라 필압은 건드리지 않고, 처음과 끝은 덜 옮겨 다음 획·앞 획과의 사이가 벌어지지 않는다
 */
export function tidyStroke(pts: readonly P2[], letters: HandLetters, level: TidyLevel, size = letters.size ?? SIZE_DEFAULT): TidyResult | null {
  if (!level) return null;
  const long = longSide(pts);
  if (long > size * GUARD_WIDE) return null;
  const r = recognize(pts, letters);
  if (!r || r.sure <= 0 || !asLetter(r, long, size)) return null;
  const { cap, line, pull: bent } = TIDY[level];
  // 곧은 획은 휨이 없으니 기울기만 옮기는 셈이다
  const pull = bulk(unflat(r.form.p)) < STRAIGHT_BULK ? line : bent;
  if (!pull) return null;
  const maxMove = long * cap;
  // 몇 번 보지 못한 본은 그 평균도 흔들려 있다: n번 보았으면 n/(n+1)만큼만 믿는다
  const w = (pull * r.sure * r.n) / (r.n + 1);
  let move = r.even.map(([x, y], i): P2 => {
    const end = Math.min(i, FORM_POINTS - 1 - i);
    const k = w * (end === 0 ? 0.5 : end === 1 ? 0.75 : 1);
    return [(r.fit[i][0] - x) * k, (r.fit[i][1] - y) * k];
  });
  // 이웃과 고르게 (꺾이는 곳이 뭉개지지 않게 한 번만)
  move = move.map((_, i): P2 => {
    const a = move[Math.max(0, i - 1)];
    const b = move[i];
    const c = move[Math.min(FORM_POINTS - 1, i + 1)];
    return [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
  });
  let far = 0;
  for (const [x, y] of move) far = Math.max(far, Math.hypot(x, y));
  if (far < 0.2) return null;
  // 너무 많이 옮겨야 하면 그만큼 줄여서
  const shrink = far > maxMove ? maxMove / far : 1;
  const seg = [0];
  for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const L = seg[seg.length - 1] || 1;
  const points = pts.map(([x, y], i): P2 => {
    const [mx, my] = lerpAt(move, (seg[i] / L) * (FORM_POINTS - 1));
    return [x + mx * shrink, y + my * shrink];
  });
  return { points, name: r.form.name, moved: far * shrink };
}

// ── 평소 필기로 더 배우기 ──

/** 이만큼 뚜렷하게 알아본 획만 그 본의 평균에 더한다 */
const ABSORB_SURE = 0.8;
const ABSORB_SHARE = 0.6;
/** 평균에 새 획이 차지하는 몫의 아래 한계: 오래 써도 이만큼은 요즘 글씨를 따라간다 */
const ABSORB_CAP = 30;
/** 아직 자리 잡지 못한 본(한두 번 본 모양)은 이만큼만 둔다 */
const FOUND_MAX = 48;
/** 저절로 생긴 본에 넣을 가까움 */
const FOUND_SAME = 0.2;

/** 이만큼 많이 본 본이 있어야 보통으로 다듬기를 추천한다 (적으면 약하게) */
const GOOD_FORMS = 12;
/** 추천하는 다듬기 세기 */
export const suggestTidy = (l: HandLetters): TidyLevel => (l.forms.filter((f) => f.n >= 3).length >= GOOD_FORMS ? 2 : 1);

/**
 * 노트에 쓴 획 하나를 배운다 (letters를 바꾼다): 알아본 획은 그 본의 평균을 조금 옮기고, 처음 보는 모양은 따로 두었다가
 * 세 번 되풀이되면 새 본이 된다. 바뀌었으면 true
 */
export function absorbStroke(letters: HandLetters, pts: readonly P2[]): boolean {
  if (pts.length < 4) return false;
  const p = normal(evenPoints(pts, FORM_POINTS)).p;
  const r = recognize(pts, letters);
  let form = r && r.sure >= ABSORB_SURE && r.share >= ABSORB_SHARE ? r.form : null;
  if (!form && !r) {
    let bd = FOUND_SAME;
    for (const f of letters.forms) {
      if (f.name || ready(f)) continue;
      const base = unflat(f.p);
      const d = apart(base, alignTo(base, p));
      if (d < bd) (bd = d), (form = f);
    }
    if (!form) {
      const young = letters.forms.filter((f) => !f.name && !ready(f));
      if (young.length >= FOUND_MAX) letters.forms.splice(letters.forms.indexOf(young[0]), 1);
      if (letters.forms.length >= FORMS_MAX) return false;
      letters.forms.push({ name: "", n: 1, p: flat(p), dev: 0 });
      return true;
    }
  }
  if (!form) return false;
  const base = unflat(form.p);
  const al = alignTo(base, p);
  const w = 1 / (Math.min(form.n, ABSORB_CAP) + 1);
  form.dev = round3(Math.sqrt((1 - w) * form.dev ** 2 + w * apart(base, al) ** 2));
  form.p = flat(normal(base.map(([x, y], i): P2 => [x + (al[i][0] - x) * w, y + (al[i][1] - y) * w])).p);
  form.n++;
  return true;
}

// ── 기기에 기억 (SPEC 5장 `lessondeck.handLetters`) ──

export const HAND_LETTERS_KEY = "lessondeck.handLetters";

const numbers = (v: unknown, n?: number): v is number[] => Array.isArray(v) && (n === undefined ? v.length >= 4 && v.length % 2 === 0 : v.length === n) && v.every((q) => typeof q === "number" && Number.isFinite(q) && Math.abs(q) < 20);

export function parseLetters(raw: unknown): HandLetters | null {
  const o = raw as Partial<HandLetters> | null;
  if (!o || typeof o !== "object" || o.v !== 1 || !Array.isArray(o.forms) || !Array.isArray(o.jamo)) return null;
  const forms = o.forms.filter((f): f is StrokeForm => !!f && typeof f.name === "string" && typeof f.n === "number" && f.n >= 1 && typeof f.dev === "number" && numbers(f.p, FORM_POINTS * 2)).slice(0, FORMS_MAX);
  const jamo = o.jamo.filter((j): j is JamoForm => !!j && typeof j.jamo === "string" && typeof j.n === "number" && typeof j.strokes === "number" && Array.isArray(j.s) && j.s.length > 0 && j.s.every((q) => numbers(q)));
  const size = typeof o.size === "number" && o.size >= 8 && o.size <= 400 ? o.size : undefined;
  return forms.length ? { v: 1, forms, jamo, ...(size ? { size } : {}) } : null;
}

let cached: HandLetters | null | undefined;
const listeners = new Set<(l: HandLetters | null) => void>();

/** 배운 글씨가 새로 생기거나 지워질 때 (설정 창의 "내 글씨로 다듬기" 줄) */
export function onLetters(fn: (l: HandLetters | null) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function loadLetters(): HandLetters | null {
  if (cached !== undefined) return cached;
  try {
    const raw = localStorage.getItem(HAND_LETTERS_KEY);
    cached = raw ? parseLetters(JSON.parse(raw)) : null;
  } catch {
    cached = null;
  }
  return cached;
}

/** null이면 지운다 */
export function saveLetters(l: HandLetters | null) {
  cached = l;
  try {
    if (l) localStorage.setItem(HAND_LETTERS_KEY, JSON.stringify(l));
    else localStorage.removeItem(HAND_LETTERS_KEY);
  } catch {
    // 저장하지 못해도 이번에는 쓴다
  }
  for (const fn of listeners) fn(l);
}

/** 시험용: 다음에 다시 읽게 */
export function forgetLettersCache() {
  cached = undefined;
}
