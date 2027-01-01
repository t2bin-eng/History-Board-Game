// 앱에 든 영어사전 (v1.12, SPEC 5장 "영어사전 자료"). 인터넷 없이 찾고, 찾은 말은 저장하거나 보내지 않는다.
// 파일은 처음 쓸 때 읽어 앱을 켜 둔 동안 기억한다. 줄은 낱말(소문자) 차례라 반씩 나눠 찾는다

export type Pos = "n" | "v" | "a" | "r" | "p" | "c" | "o";
export const POS_NAMES: Record<Pos, string> = { n: "명사", v: "동사", a: "형용사", r: "부사", p: "전치사", c: "접속사", o: "그 밖" };

export interface DictEntry {
  w: string;
  /** 잦기 0~80 */
  rank: number;
  ipa: string;
  groups: { pos: Pos; list: string[] }[];
  /** 더 있는 뜻 (검수되지 않은 자료) */
  more: string[];
}

export interface DictDetail {
  senses: { pos: Pos; text: string; example: string; similar: string[] }[];
  /** 우리말 뜻마다의 풀이 */
  korean: Map<string, string>;
}

interface Table {
  keys: string[];
  lines: string[];
}

export interface Dict {
  main: Table;
  more: Table;
  forms: Map<string, string>;
}

function table(text: string): Table {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return { lines, keys: lines.map((l) => l.slice(0, l.indexOf("\t")).toLowerCase()) };
}

export function buildDict(ko: string, more: string, forms: string): Dict {
  return { main: table(ko), more: table(more), forms: new Map(forms.split("\n").flatMap((l) => (l.includes("\t") ? [l.split("\t") as [string, string]] : []))) };
}

/** key 이상인 첫 자리 */
function lower(keys: string[], key: string): number {
  let lo = 0;
  let hi = keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const rowOf = (t: Table, key: string): string | undefined => {
  const i = lower(t.keys, key);
  return t.keys[i] === key ? t.lines[i] : undefined;
};

/** 그 글자 그대로의 표제어 */
export function entryOf(d: Dict, key: string): DictEntry | null {
  const a = rowOf(d.main, key)?.split("\t");
  const b = rowOf(d.more, key)?.split("\t");
  const row = a ?? b;
  if (!row) return null;
  return {
    w: row[0],
    rank: Number(row[1]) || 0,
    ipa: row[2],
    groups: a ? a[3].split(";").map((g) => ({ pos: g[0] as Pos, list: g.slice(2).split(",") })) : [],
    more: b ? b[3].split(",") : [],
  };
}

/** 찾을 말 다듬기: 앞뒤의 문장 부호를 떼고 소문자로 */
export function cleanLookup(q: string): string {
  return q
    .replace(/[’‘`]/g, "'")
    .replace(/\u00ad/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, "")
    .replace(/\.$/, "")
    .toLowerCase()
    .trim();
}

/** 활용형이면 원형일 수 있는 말들 (표제어에 있는 것만 쓴다) */
export function baseForms(d: Dict, key: string): string[] {
  const out: string[] = [];
  const add = (w: string | undefined) => {
    if (w && w.length > 1 && w !== key && !out.includes(w) && (rowOf(d.main, w) || rowOf(d.more, w))) out.push(w);
  };
  const w = key.replace(/'s?$/, "");
  add(w);
  add(d.forms.get(w));
  const cut = (n: number) => w.slice(0, -n);
  const inDict = (x: string) => !!rowOf(d.main, x) || !!rowOf(d.more, x);
  const isVerb = (x: string) => /\t(.*;)?v:/.test(rowOf(d.main, x) ?? "");
  /** 겹친 끝 글자(stopped)와 묵음 e(making). verb: -ed·-ing 앞은 동사이므로 동사인 것부터 (pasted → past가 아니라 paste) */
  const stem = (x: string, verb: boolean) => {
    // 짧은 홀소리 + 닿소리 하나로 끝나는 짧은 말은 끝 글자를 겹치므로(hop → hopping), 겹치지 않았으면 묵음 e가 빠진 것 (hoping → hope)
    if (/^[^aeiou]*[aeiou][^aeiouwxy]$/.test(x) || x.endsWith("th")) return [`${x}e`, x].forEach(add);
    const short = /([bdfgklmnprtvz])\1$/.test(x) && !isVerb(x) ? [x.slice(0, -1)] : [];
    const list = [...short, x, `${x}e`];
    if (verb) list.sort((a, b) => Number(isVerb(b)) - Number(isVerb(a)));
    list.forEach(add);
  };
  if (w.endsWith("ies")) add(`${cut(3)}y`);
  // rates → rate (rat이 아니라), boxes → box (boxe는 없는 말)
  if (w.endsWith("s") && !w.endsWith("ss")) add(cut(1));
  if (/(s|x|z|ch|sh|o|i)es$/.test(w) || (w.endsWith("es") && !inDict(cut(1)))) add(cut(2));
  if (/i(ed|er|est|ly)$/.test(w)) add(w.replace(/i(ed|er|est|ly)$/, "y"));
  if (w.endsWith("ed")) stem(cut(2), true);
  if (w.endsWith("ing")) stem(cut(3), true);
  if (w.endsWith("er")) stem(cut(2), false);
  if (w.endsWith("est")) stem(cut(3), false);
  if (w.endsWith("ly")) add(cut(2));
  // 영국식 철자 (organised → organized → organize)
  for (const us of [w.replace(/is(e[drs]?|ing|ations?)$/, "iz$1"), w.replace(/our/, "or")])
    if (us !== w) {
      add(us);
      baseForms(d, us).forEach(add);
    }
  if (w.endsWith("re")) add(`${cut(2)}er`);
  if (w.includes("-")) {
    add(w.replace(/-/g, " "));
    add(w.replace(/-/g, ""));
  }
  // 사람·땅 이름(Chang, Sat.)은 여느 낱말 뒤로
  const name = (x: string) => /^[^\t]*[A-Z]/.test(rowOf(d.main, x) ?? rowOf(d.more, x) ?? "");
  return out.sort((a, b) => Number(name(a)) - Number(name(b)));
}

export interface Lookup {
  entry: DictEntry;
  /** 찾은 말이 이 낱말의 활용형일 때 그 찾은 말 */
  from?: string;
  /** 찾은 말이 다른 낱말의 활용형이기도 할 때 (left → leave) */
  also: string[];
}

export function lookup(d: Dict, query: string): Lookup | null {
  const key = cleanLookup(query);
  if (!key) return null;
  const bases = baseForms(d, key);
  const exact = entryOf(d, key);
  // 작은 글자로 쓴 led·sat은 LED·Sat이 아니라 lead·sit의 활용형
  const own = exact && /[A-Z]/.test(exact.w) && !/[A-Z]/.test(query) && bases.some((b) => rowOf(d.main, b)) ? null : exact;
  // 보탠 자료에만 있는 활용형(treaties 따위)보다 뜻이 제대로 있는 원형을 먼저
  if (own && (own.groups.length || !bases.some((b) => rowOf(d.main, b)))) return { entry: own, also: bases.filter((b) => rowOf(d.main, b) && !sameFamily(d, key, b)) };
  const base = bases.find((b) => rowOf(d.main, b)) ?? bases[0];
  const entry = base && entryOf(d, base);
  return entry ? { entry, from: key, also: bases.filter((b) => b !== base && !!rowOf(d.main, b)).slice(0, 2) } : null;
}

/** 규칙으로 만든 파생어(slowly → slow)는 따로 알리지 않는다. 불규칙 활용(left → leave)만 */
const sameFamily = (d: Dict, key: string, base: string) => d.forms.get(key) !== base;

/** 앞부분이 같은 낱말들: 자주 쓰는 것부터 */
export function suggest(d: Dict, query: string, limit = 12): DictEntry[] {
  const key = cleanLookup(query);
  if (!key || !/^[a-z]/.test(key)) return [];
  const found = new Map<string, number>();
  for (const t of [d.main, d.more])
    for (let i = lower(t.keys, key); i < t.keys.length && t.keys[i].startsWith(key); i++) {
      const k = t.keys[i];
      if (found.has(k)) continue;
      const line = t.lines[i];
      const a = line.indexOf("\t") + 1;
      const rank = Number(line.slice(a, line.indexOf("\t", a))) || 0;
      // 여러 낱말로 된 말·보탠 자료는 조금 뒤로
      found.set(k, rank - (k.includes(" ") ? 14 : 0) - (t === d.more ? 6 : 0) + (k === key ? 200 : 0));
    }
  return [...found]
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .slice(0, limit)
    .flatMap(([k]) => entryOf(d, k) ?? []);
}

export const isKorean = (q: string) => /[가-힣]/.test(q);

/** 우리말로 찾기: 뜻이 꼭 그 말인 것부터 */
export function byKorean(d: Dict, query: string, limit = 24): DictEntry[] {
  const q = query.replace(/\s+/g, " ").trim();
  if (!isKorean(q)) return [];
  const found = new Map<string, number>();
  // 형용사 뜻은 꾸미는 꼴(중요한)로 적혀 있다
  const same = new Set([q, ...(q.endsWith("하다") && q.length > 2 ? [q.slice(0, -1).replace(/하$/, "한")] : [])]);
  const near = new Set([`${q}하다`, `${q}되다`, `${q}한`, `${q}의`, `${q}적인`]);
  const stem = q.endsWith("하다") && q.length > 3 ? q.slice(0, -2) : q;
  for (const t of [d.main, d.more])
    t.lines.forEach((line, i) => {
      if (!line.includes(stem)) return;
      const f = line.split("\t");
      const list = f[3].replace(/(^|;)[a-z]:/g, "$1").split(/[;,]/);
      let best = 0;
      list.forEach((m, at) => {
        const s = same.has(m) ? 100 : near.has(m) ? 80 : m.startsWith(q) ? 40 : m.includes(q) ? 25 : 0;
        if (s) best = Math.max(best, s - at * 4);
      });
      if (!best) return;
      const score = best + Number(f[1]) * 0.35 - (t.keys[i].includes(" ") ? 6 : 0) - (t === d.more ? 25 : 0);
      if (score > (found.get(t.keys[i]) ?? -1)) found.set(t.keys[i], score);
    });
  return [...found]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .flatMap(([k]) => entryOf(d, k) ?? []);
}

/** 단어장에 적을 뜻: 품사마다 앞의 몇 개. "조약, 협정" · 품사가 둘 이상이면 "[명] … [동] …" */
export function meaningOf(e: DictEntry): string {
  const short: Record<Pos, string> = { n: "명", v: "동", a: "형", r: "부", p: "전", c: "접", o: "" };
  const groups = e.groups.slice(0, 2);
  if (!groups.length) return e.more.slice(0, 3).join(", ");
  if (groups.length === 1) return groups[0].list.slice(0, 4).join(", ");
  return groups.map((g) => `${short[g.pos] ? `[${short[g.pos]}] ` : ""}${g.list.slice(0, 3).join(", ")}`).join(" ");
}

/** 글에서 찾아볼 만한 영어 낱말들 (나온 차례, 같은 말은 한 번) */
export function englishWords(text: string, limit = 40): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of text.replace(/[’‘]/g, "'").matchAll(/[A-Za-z][A-Za-z'-]*[A-Za-z]/g)) {
    const k = m[0].toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(m[0]);
    if (out.length >= limit) break;
  }
  return out;
}

const PLAIN = new Set(
  "the a an and or but nor so if of to in on at by for from with as is are was were be been being am do does did has have had not no it its he she his her him they them their we us our you your i my me this that these those there here then than who whom whose which what when where why how will would shall should can could may might must into onto up out over off about all any some each both also only very just too such".split(" "),
);
/** 사전에서 찾을 일이 드문 아주 쉬운 말 (the·of·is…) — 메뉴에 띄우지 않는다 */
export const isPlainWord = (w: string) => w.length < 2 || PLAIN.has(w.toLowerCase());

/** 형광펜으로 칠한 글들에서 외울 만한 낱말 (원형으로, 앞토씨·이음말 같은 것과 아주 쉬운 말은 빼고) */
export function wordsInMarks(d: Dict, texts: readonly string[]): string[] {
  const out: string[] = [];
  const add = (w: string) => {
    if (!out.some((x) => x.toLowerCase() === w.toLowerCase())) out.push(w);
  };
  for (const text of texts) {
    const list = englishWords(text);
    // 칠한 말 전체가 표제어면 그대로 (Industrial Revolution)
    const whole = list.length > 1 && list.length <= 4 ? entryOf(d, cleanLookup(text)) : null;
    if (whole) {
      add(whole.w);
      continue;
    }
    for (const w of list) {
      if (isPlainWord(w)) continue;
      const hit = lookup(d, w)?.entry;
      if (!hit) add(w);
      else if (hit.w.length > 2 && !(hit.groups.length && "pco".includes(hit.groups[0].pos)) && (hit.rank < 60 || list.length === 1)) add(hit.w);
    }
  }
  return out;
}

/** 사전으로 바로 찾을 만한 짧은 영어인가 (글상자 메뉴) */
export const isEnglishTerm = (text: string) => /^[A-Za-z][A-Za-z.'’-]*( [A-Za-z][A-Za-z.'’-]*){0,3}$/.test(text.replace(/\s+/g, " ").trim());

// ── 파일 읽기 ──

const url = (name: string) => `${import.meta.env.BASE_URL}dict/${name}`;
async function read(name: string): Promise<string> {
  const res = await fetch(url(name));
  if (!res.ok) throw new Error(`사전 파일 ${name}: ${res.status}`);
  const text = await res.text();
  // 없는 파일 대신 앱 화면(index.html)을 준 것
  if (text.startsWith("<!")) throw new Error(`사전 파일 ${name}이 없습니다`);
  return text;
}

let loading: Promise<Dict> | null = null;
let loaded: Dict | null = null;

export function loadDict(): Promise<Dict> {
  loading ??= Promise.all([read("ko.txt"), read("more.txt"), read("forms.txt")]).then(
    ([a, b, c]) => (loaded = buildDict(a, b, c)),
    (err) => {
      loading = null;
      throw err;
    },
  );
  return loading;
}
/** 이미 읽어 둔 사전 (없으면 null) */
export const readyDict = () => loaded;

const shards = new Map<string, Promise<string>>();

export function parseDetail(line: string): DictDetail {
  const [, en = "", ko = ""] = line.split("\t");
  return {
    senses: en
      ? en.split("¦").map((s) => {
          const [pos, text = "", example = "", similar = ""] = s.split("|");
          return { pos: pos as Pos, text, example, similar: similar ? similar.split(", ") : [] };
        })
      : [],
    korean: new Map(ko ? ko.split("¦").map((s) => s.split("|") as [string, string]) : []),
  };
}

export async function loadDetail(word: string): Promise<DictDetail | null> {
  const key = word.toLowerCase();
  const name = /^[a-z]/.test(key) ? key[0] : "_";
  let shard = shards.get(name);
  if (!shard) {
    shard = read(`en/${name}.txt`);
    shards.set(name, shard);
    shard.catch(() => shards.delete(name));
  }
  const text = `\n${await shard}`;
  const at = text.indexOf(`\n${key}\t`);
  if (at < 0) return null;
  const end = text.indexOf("\n", at + 1);
  return parseDetail(text.slice(at + 1, end < 0 ? undefined : end));
}
