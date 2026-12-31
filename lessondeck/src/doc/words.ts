// 영어 단어장 (v1.12, SPEC 5장 words): 외우고 싶어 직접 담은 낱말. 저장·화면과 무관한 순수 계산만

export interface Word {
  w: string;
  /** 뜻 (빌 수 있음) */
  m: string;
  at: number;
  /** 외운 때. 없으면 외울 단어 */
  done?: number;
  /** 담은 자리 */
  from?: { doc: string; page: string };
  updatedAt: number;
  deleted?: boolean;
}

export type Words = Record<string, Word>;

export const WORD_MAX = 60;
export const MEANING_MAX = 200;
export const WORDS_MAX = 5000;

const squash = (s: string) => s.replace(/[\p{C}\s]+/gu, " ").trim();
export const cleanWord = (s: string) => squash(s).slice(0, WORD_MAX).trim();
export const cleanMeaning = (s: string) => squash(s).slice(0, MEANING_MAX).trim();
export const wordKey = (w: string) => cleanWord(w).toLowerCase();

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function parseWord(key: string, raw: unknown): Word | null {
  const r = raw as Partial<Word> | null;
  if (!r || typeof r !== "object") return null;
  const updatedAt = num(r.updatedAt);
  if (r.deleted === true) return { w: "", m: "", at: 0, updatedAt, deleted: true };
  const w = typeof r.w === "string" ? cleanWord(r.w) : "";
  if (!w || wordKey(w) !== key) return null;
  const from = r.from as { doc?: unknown; page?: unknown } | undefined;
  return {
    w,
    m: typeof r.m === "string" ? cleanMeaning(r.m) : "",
    at: num(r.at),
    ...(num(r.done) ? { done: num(r.done) } : {}),
    ...(from && typeof from.doc === "string" && from.doc && typeof from.page === "string" && from.page ? { from: { doc: from.doc, page: from.page } } : {}),
    updatedAt,
  };
}

export interface NewWord {
  w: string;
  m: string;
  from?: Word["from"];
}

export interface AddResult {
  added: string[];
  /** 이미 있던 말 (외운 단어였으면 외울 단어로 되돌림) */
  again: string[];
}

/** 담기. 이미 있으면 뜻은 그대로 두고(비어 있을 때만 채움), 외운 단어였으면 다시 외울 단어로. words를 고친다 */
export function addWords(words: Words, list: readonly NewWord[], now: number): AddResult {
  const out: AddResult = { added: [], again: [] };
  let room = WORDS_MAX - Object.values(words).filter((x) => !x.deleted).length;
  list.forEach((n, i) => {
    const w = cleanWord(n.w);
    const key = wordKey(w);
    if (!key || out.added.includes(key) || out.again.includes(key)) return;
    const old = words[key];
    if (old && !old.deleted) {
      out.again.push(key);
      const m = old.m || cleanMeaning(n.m);
      if (old.done == null && m === old.m) return;
      const { done: _done, ...rest } = old;
      words[key] = { ...rest, m, updatedAt: now };
      return;
    }
    if (room <= 0) return;
    room--;
    out.added.push(key);
    // 한꺼번에 담은 것은 적힌 차례대로 (먼저 적힌 것이 위에)
    words[key] = { w, m: cleanMeaning(n.m), at: now + (list.length - i), ...(n.from ? { from: n.from } : {}), updatedAt: now };
  });
  return out;
}

/** 낱말·뜻 고치기. 낱말이 바뀌면 새 키로 옮긴다. 옮긴 뒤의 키, 고칠 수 없으면 null */
export function editWord(words: Words, key: string, next: { w: string; m: string }, now: number): string | null {
  const old = words[key];
  const w = cleanWord(next.w);
  const to = wordKey(w);
  if (!old || old.deleted || !to) return null;
  if (to !== key && words[to] && !words[to].deleted) return null;
  const m = cleanMeaning(next.m);
  if (to === key && w === old.w && m === old.m) return key;
  if (to !== key) words[key] = { w: "", m: "", at: 0, updatedAt: now, deleted: true };
  words[to] = { ...old, w, m, updatedAt: now };
  return to;
}

export function markWords(words: Words, keys: readonly string[], done: boolean, now: number): number {
  let n = 0;
  for (const k of keys) {
    const x = words[k];
    if (!x || x.deleted || (x.done != null) === done) continue;
    const { done: _done, ...rest } = x;
    words[k] = { ...rest, ...(done ? { done: now } : {}), updatedAt: now };
    n++;
  }
  return n;
}

export type WordSort = "new" | "abc" | "mix";
export interface WordRow extends Word {
  key: string;
}

/** 섞는 차례: 씨앗이 같으면 늘 같은 차례 (고치거나 외웠다고 해도 자리가 흔들리지 않게) */
function mixOf(key: string, seed: number): number {
  let h = seed ^ 0x9e3779b9;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return (h ^ (h >>> 15)) >>> 0;
}

export function listWords(words: Words | undefined, opt: { done: boolean; doc?: string; sort: WordSort; seed?: number }): WordRow[] {
  const rows = Object.entries(words ?? {}).flatMap(([key, x]) => (x.deleted || (x.done != null) !== opt.done || (opt.doc && x.from?.doc !== opt.doc) ? [] : [{ ...x, key }]));
  if (opt.sort === "abc") return rows.sort((a, b) => (a.key < b.key ? -1 : 1));
  if (opt.sort === "mix") return rows.sort((a, b) => mixOf(a.key, opt.seed ?? 1) - mixOf(b.key, opt.seed ?? 1) || (a.key < b.key ? -1 : 1));
  return rows.sort((a, b) => (opt.done ? b.done! - a.done! : b.at - a.at) || (a.key < b.key ? -1 : 1));
}

export function countWords(words: Words | undefined, doc?: string): { todo: number; done: number } {
  const out = { todo: 0, done: 0 };
  for (const x of Object.values(words ?? {})) if (!x.deleted && (!doc || x.from?.doc === doc)) out[x.done == null ? "todo" : "done"]++;
  return out;
}

/**
 * 붙여넣은 글 → 낱말과 뜻. 엑셀(탭으로 나뉜 줄), "word - 뜻" · "word: 뜻" · "word 뜻", 낱말만 적은 줄이나 쉼표로 이은 낱말들.
 * 번호("1." "①")는 뗀다. 영어가 없는 줄은 건너뛴다
 */
export function parsePaste(text: string): { w: string; m: string }[] {
  const out: { w: string; m: string }[] = [];
  for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
    // 엑셀이 따옴표로 감싼 칸
    const cells = raw.split("\t").map((c) => squash(c.replace(/^"([\s\S]*)"$/, "$1").replace(/""/g, '"')));
    if (cells.length > 1) {
      const at = cells.findIndex((c) => /^[A-Za-z]/.test(c));
      if (at < 0) continue;
      const m = cells.slice(at + 1).filter((c) => /[가-힣]/.test(c));
      // 뜻이 낱말 앞에 있는 표
      out.push({ w: cells[at], m: m.length ? m.join(", ") : (cells.slice(0, at).find((c) => /[가-힣]/.test(c)) ?? "") });
      continue;
    }
    const line = cells[0].replace(/^(\(?\d{1,4}[.)\]]?|[①-⑳•·*-])\s+/, "");
    if (!/^[A-Za-z]/.test(line)) continue;
    const m = /^([A-Za-z][A-Za-z .'’()-]*?)\s*(?:[-–—:=,]\s*)?((?:\[?[가-힣~(\[].*)?)$/.exec(line);
    if (m && m[2] && /[가-힣]/.test(m[2])) out.push({ w: m[1], m: m[2] });
    else if (!/[가-힣]/.test(line)) for (const w of line.split(/\s*[,;/]\s*/)) if (/^[A-Za-z]/.test(w) && w.split(" ").length <= 4) out.push({ w, m: "" });
  }
  return out.map((x) => ({ w: cleanWord(x.w), m: cleanMeaning(x.m) })).filter((x) => x.w);
}

/** 엑셀에 붙여넣을 글: 낱말 → 뜻 */
export const wordsAsTable = (rows: readonly Word[]) => rows.map((x) => `${x.w}\t${x.m}`).join("\n");
