import type { PageWord, Spot } from "../doc/pickWords";
import { wordKey } from "../doc/words";
import { baseForms, cleanLookup, entryOf, isPlainWord, lookup, meaningOf, type Dict } from "./dict";

// 본문에서 고른 낱말 (v1.14, SPEC 6장 "본문에서 낱말 고르기"). 담기 전까지는 메모리에만 있다

export interface Term {
  w: string;
  m: string;
  /** 다르게 담을 수도 있는 꼴: 사전에 따로 실린 활용형과 그 원형 (striking ↔ strike) */
  alt?: string;
}
export interface WordPick extends Term {
  key: string;
  pageId: string;
  spots: Spot[];
}
/** 방금 쓴 낱말들을 한 말로 바꿀 수 있을 때 */
export interface Joinable {
  text: string;
  pageId: string;
  spots: Spot[];
  /** 그때 더한 낱말들 (한 말로 바꾸면 이것들 대신) */
  keys: string[];
}
export interface PickState {
  picks: WordPick[];
  join: Joinable | null;
}

/** 사전에 따로 실린 활용형보다 원형이 이만큼 더 흔하면 원형으로 (challenged → challenge, 그러나 meaning은 그대로) */
const gapFor = (key: string) => (key.endsWith("ing") ? 8 : key.endsWith("est") ? 1 : 5);

/** 쪽에 적힌 꼴 → 단어장에 적을 꼴(원형)과 뜻. 사전에 없으면 적힌 그대로 */
export function termOf(d: Dict | null, text: string): Term {
  const hit = d && lookup(d, text);
  if (!d || !hit) return { w: text.replace(/['’]s$/, ""), m: "" };
  const term = (w: string, alt?: string): Term => {
    const e = entryOf(d, w.toLowerCase())!;
    return { w: e.w, m: meaningOf(e), ...(alt ? { alt } : {}) };
  };
  const key = cleanLookup(text);
  if (hit.from) return term(hit.entry.w, hit.also[0]);
  // -er는 ruler·writer처럼 다른 낱말이 많아 그대로 둔다
  const base = /(s|ed|ing|est)$/.test(key) || hit.also.length ? baseForms(d, key).map((b) => entryOf(d, b)!).find((e) => e.groups.length && (!key.endsWith("est") || e.groups.some((g) => g.pos === "a"))) : undefined;
  if (!base) return term(hit.entry.w);
  return /(s|ed|ing|est)$/.test(key) && base.rank - hit.entry.rank >= gapFor(key) ? term(base.w, hit.entry.w) : term(hit.entry.w, base.w);
}

/** 같은 말로 볼 키들: 담은 꼴과 바꿔 담을 수 있는 꼴 */
export const keysOf = (t: Term): string[] => (t.alt ? [wordKey(t.w), wordKey(t.alt)] : [wordKey(t.w)]);
const same = (a: Term, b: Term) => keysOf(a).some((k) => keysOf(b).includes(k));
const pickOf = (term: Term, pageId: string, spots: Spot[]): WordPick => ({ ...term, key: wordKey(term.w), pageId, spots });
const sameSpot = (a: Spot, b: Spot) => Math.abs(a.x0 - b.x0) < 1e-4 && Math.abs(a.y0 - b.y0) < 1e-4;
const holds = (p: WordPick, pageId: string, word: PageWord) => p.pageId === pageId && p.spots.some((s) => word.at.some((t) => sameSpot(s, t)));

/** 톡: 고르기 ↔ 빼기. 쪽의 다른 곳에 있는 같은 말을 눌러도 빠진다 */
export function tapWord(s: PickState, d: Dict | null, pageId: string, word: PageWord): PickState {
  const term = termOf(d, word.text);
  const was = s.picks.find((p) => holds(p, pageId, word)) ?? s.picks.find((p) => same(p, term));
  return { join: null, picks: was ? s.picks.filter((p) => p !== was) : [...s.picks, pickOf(term, pageId, word.at)] };
}

/** 사전에 한 말로 있는지: 쓴 그대로, 없으면 앞뒤의 아주 쉬운 말(the …)을 떼고 */
function phraseIn(d: Dict | null, words: readonly PageWord[]): { term: Term; from: number; to: number } | null {
  if (!d) return null;
  let from = 0;
  let to = words.length;
  while (from < to && isPlainWord(words[from].text)) from++;
  while (to > from && isPlainWord(words[to - 1].text)) to--;
  for (const [a, b] of [
    [0, words.length],
    [from, to],
  ]) {
    if (b - a < 2 || b - a > 5) continue;
    const text = words.slice(a, b).map((w) => w.text).join(" ");
    if (lookup(d, text)) return { term: termOf(d, text), from: a, to: b };
  }
  return null;
}

/** 쓸기: 지나간 낱말을 모두 더한다(빼지는 않는다). inOrder: 이어진 낱말들인지(한 말로 묶을 수 있는지) */
export function sweepWords(s: PickState, d: Dict | null, pageId: string, words: readonly PageWord[], inOrder: boolean): PickState {
  if (!words.length) return s;
  const add = (list: WordPick[]) => list.filter((p, i) => !s.picks.some((q) => same(q, p)) && list.findIndex((q) => same(q, p)) === i);
  const phrase = inOrder ? phraseIn(d, words) : null;
  if (phrase) {
    const spots = words.slice(phrase.from, phrase.to).flatMap((w) => w.at);
    return { join: null, picks: [...s.picks, ...add([pickOf(phrase.term, pageId, spots)])] };
  }
  const real = words.length === 1 ? words : words.filter((w) => !isPlainWord(w.text));
  const fresh = add(real.map((w) => pickOf(termOf(d, w.text), pageId, w.at)));
  const joinable = inOrder && words.length > 1 && words.length <= 5 && real.length > 0;
  return {
    picks: [...s.picks, ...fresh],
    join: joinable ? { text: words.map((w) => w.text).join(" "), pageId, spots: words.flatMap((w) => w.at), keys: fresh.map((p) => p.key) } : null,
  };
}

/** 방금 쓴 것을 한 말로 */
export function joinWords(s: PickState): PickState {
  const j = s.join;
  if (!j) return s;
  const rest = s.picks.filter((p) => !j.keys.includes(p.key));
  const pick = pickOf({ w: j.text, m: "" }, j.pageId, j.spots);
  return { join: null, picks: rest.some((p) => p.key === pick.key) ? rest : [...rest, pick] };
}

/** 다른 꼴로 (striking ↔ strike) */
export function swapPick(s: PickState, d: Dict | null, key: string): PickState {
  const at = s.picks.findIndex((p) => p.key === key);
  const was = s.picks[at];
  const e = was?.alt && d ? entryOf(d, was.alt.toLowerCase()) : null;
  if (!e) return s;
  const next = { ...was, w: e.w, m: meaningOf(e), alt: was.w, key: wordKey(e.w) };
  return { join: null, picks: s.picks.some((p) => p.key === next.key) ? s.picks.filter((p) => p !== was) : s.picks.with(at, next) };
}

export const dropPick = (s: PickState, key: string): PickState => ({ join: null, picks: s.picks.filter((p) => p.key !== key) });
