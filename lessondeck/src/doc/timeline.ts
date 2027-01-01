import { arrowsOf } from "./arrows";
import { findPlace } from "./places";
import type { Area } from "./stickerFn";
import { REF, REF_NAMES, refsNamed, squeeze, type RefEvent, type Region } from "./timelineRef";
import { cleanTitle, okYear, ownKey, type EventFix, type TimelinePrefs, type When } from "./timelinePrefs";
import type { DocState, Page } from "./types";

// 살아 있는 연표 (v1.13, SPEC 5장 "살아 있는 연표"): 글줄에서 연도와 사건을 찾아 한 연표로 묶는다.
// 찾은 것은 저장하지 않고 볼 때마다 찾는다. 문서에는 손댄 것(TimelinePrefs)만 적는다

export type { RefEvent, Region } from "./timelineRef";
export * from "./timelinePrefs";

export interface RegionInfo {
  id: Region;
  name: string;
  color: string;
}
export const REGIONS: readonly RegionInfo[] = [
  { id: "kr", name: "한국", color: "#1c7ed6" },
  { id: "cn", name: "중국", color: "#d9480f" },
  { id: "jp", name: "일본", color: "#9c36b5" },
  { id: "as", name: "아시아", color: "#2b8a3e" },
  { id: "eu", name: "유럽", color: "#a61e4d" },
  { id: "am", name: "아메리카", color: "#0c8599" },
  { id: "af", name: "아프리카", color: "#8f6a00" },
];
export const regionInfo = (id: Region | undefined): RegionInfo | undefined => REGIONS.find((r) => r.id === id);
export const NO_REGION = "#6b7684";
export const regionColor = (r: readonly Region[]) => regionInfo(r[0])?.color ?? NO_REGION;

// ── 연도 ──

interface YearHit extends When {
  /** 줄에서 차지하는 자리 */
  a: number;
  b: number;
  /** 괄호 안: 이름이 앞에 있다 */
  paren: boolean;
  /** 1840년처럼 "년"이나 기원전이 붙었거나 날짜꼴이라 연도가 분명한 것 */
  sure: boolean;
  /** 괄호 안에 함께 있던 이름: (난징 조약, 1842) */
  inner?: string;
}

const BC = "(기원전|서기전|B\\.?\\s?C\\.?|서기|기원후|A\\.?\\s?D\\.?)";
const TIL = "[~∼～〜\\-–—]";
const isBC = (s: string | undefined) => !!s && /^(기원전|서기전|B)/i.test(s);
/** 괄호: (1840) · (1840~1842) · (기원전 221) · (1919. 3. 1.) · (1894년 1월) */
const PAREN = new RegExp(`[(（]\\s*(?:${BC}\\s*)?(\\d{1,4})\\s*(년)?(?:\\s*${TIL}\\s*(?:${BC}\\s*)?(\\d{1,4})?\\s*년?|\\s*[.년]?\\s*(\\d{1,2})\\s*(?:\\.|월)?(?:\\s*(\\d{1,2})\\s*(?:\\.|일)?)?)?\\s*[)）]`, "giu");
const PAREN_NAMED = /[(（]\s*([^()（）,，]*[가-힣]{2}[^()（）,，]*?)\s*[,，:]\s*(\d{3,4})\s*년?\s*[)）]/gu;
/** 1840년 · 기원전 221년 · 1592~1598년 · 1919년 3월 1일 */
const PLAIN = new RegExp(`(?<![\\d.,])(?:${BC}\\s*)?(\\d{1,4})\\s*(?:년\\s*)?(?:(?:${TIL}|부터)\\s*(?:${BC}\\s*)?(\\d{1,4})\\s*)?년(?!\\s?(?:간|동안|여(?![가-힣]*(?:성|진))|째|차(?!티)|생|도(?![가-힣])|넘|이상|이내|가까이|마다|남짓|주기|주년|전통|역사|만에|단위))(?!전에|전부터|후에|뒤|만에)(대)?(?:\\s*(\\d{1,2})\\s*월(?:\\s*(\\d{1,2})\\s*일)?)?`, "giu");
/** 1919. 3. 1. · 1910.8.29 */
const DOTTED = /(?<![\d.])(\d{4})\s?\.\s?(\d{1,2})(?:\s?\.\s?(\d{1,2}))?\s?\.?(?!\d)/gu;
/** 줄 앞의 1840 · 1592~1598 (앞에 번호·점이 있어도) */
const LEAD = new RegExp(`^[\\s\\-–—•·▶▷►■□◆◇○●◎★☆※✓✔*\\[<〈【]*(?:${BC}\\s*)?([1-9]\\d{2,3})(?:\\s*${TIL}\\s*(\\d{2,4})(?![-\\d]))?(?=\\s|[:：|│→▶,，·\\]>〉】\\-–—]|\\.\\s|$)(?!\\s*(?:명|개|원|쪽|권|만|여|kg|km|m|%|회|건|호|번|점|장|척|석|결|섬|냥|리))`, "iu");

/** 월까지 적은 기간: 1894. 7.~1894. 11. · 1894.7~12 */
const MONTHS = /[(（]?\s*(?<![\d.])(\d{4})\s?\.\s?(\d{1,2})(?:\s?\.\s?\d{1,2})?\s?\.?\s*[~∼～〜\-–—]\s*(?:(\d{4})\s?\.\s?)?\d{1,2}(?:\s?\.\s?\d{1,2})?\s?\.?\s*[)）]?(?!\d)/gu;
/** 글 가운데의 기원전 221 ("년" 없이) */
const BC_BARE = /(기원전|서기전|B\.?\s?C\.?)\s*(\d{1,4})(?:\s*[~∼～〜\-–—]\s*(\d{1,4}))?(?!\s*(?:\d|세기|년))/giu;

const okMD = (m: number, d: number) => m >= 1 && m <= 12 && d <= 31;

/** 끝 연도: 1592~98 → 1598, 기원전 264~146은 둘 다 기원전 */
function endYear(y: number, raw: string | undefined, bc: string | undefined): number | undefined | null {
  if (!raw) return undefined;
  let n = Number(raw);
  if (raw.length <= 2 && y >= 100 && !isBC(bc)) n = Math.floor(y / 100) * 100 + n;
  if (y < 0 && !(bc && !isBC(bc))) n = -n;
  return n > y && okYear(n) ? n : null;
}

/** 글줄에 든 연도들 (앞에서부터) */
export function yearsIn(line: string): YearHit[] {
  const out: YearHit[] = [];
  const free = (a: number, b: number) => out.every((h) => b <= h.a || a >= h.b);
  const push = (h: YearHit) => {
    if (okYear(h.y) && free(h.a, h.b)) out.push(h);
  };
  for (const m of line.matchAll(PAREN_NAMED)) if (m[1].length <= 26) push({ y: Number(m[2]), a: m.index, b: m.index + m[0].length, paren: true, sure: true, inner: m[1].trim() });
  for (const m of line.matchAll(MONTHS)) {
    const [y, month, y2] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
    if (month > 12 || month < 1 || (y2 && y2 < y)) continue;
    push({ y, ...(y2 > y ? { y2 } : { m: month }), a: m.index, b: m.index + m[0].length, paren: /^[(（]/.test(m[0]), sure: true });
  }
  for (const m of line.matchAll(PAREN)) {
    const [all, bc, ys, nyeon, bc2, ys2, ms, ds] = m;
    const y = Number(ys) * (isBC(bc) ? -1 : 1);
    // (1)·(12) 같은 번호와 (2.5) 같은 수는 아니다
    if (!bc && !nyeon && ys.length < 3) continue;
    if (!bc && !nyeon && ys.length === 3 && ms) continue;
    const y2 = endYear(y, ys2, bc2);
    if (y2 === null) continue;
    const month = Number(ms ?? 0);
    const day = Number(ds ?? 0);
    if (ms && !okMD(month, day)) continue;
    push({ y, ...(y2 ? { y2 } : {}), ...(month ? { m: month } : {}), ...(day ? { d: day } : {}), a: m.index, b: m.index + all.length, paren: true, sure: !!bc || !!nyeon || ys.length === 4 });
  }
  for (const m of line.matchAll(PLAIN)) {
    const [all, bc, ys, bc2, ys2, decade, ms, ds] = m;
    const y = Number(ys) * (isBC(bc) ? -1 : 1);
    // 7년 전쟁·30년 전쟁·10년 뒤: 두 자리 아래는 기원전·서기가 붙어야
    if (!bc && ys.length < 3) continue;
    // 1840년 전 · 500년 뒤 (전쟁·전주·전국은 아니다)
    if (/^\s*(뒤|후(?!\s?[가-힣]*(백제|고구려|한|금|삼국))|전(?![쟁투국주봉시태라]))(에|의|부터|까지|\s|$)/u.test(line.slice(m.index + all.length)) && (ys.length < 4 || /^\s/.test(line.slice(m.index + all.length)))) continue;
    if (decade && (Math.abs(y) % 10 || ys2)) continue;
    const y2 = decade ? y + 9 : endYear(y, ys2, bc2);
    if (y2 === null) continue;
    const month = Number(ms ?? 0);
    const day = Number(ds ?? 0);
    if (ms && !okMD(month, day)) continue;
    push({ y, ...(y2 ? { y2 } : {}), ...(month ? { m: month } : {}), ...(day ? { d: day } : {}), a: m.index, b: m.index + all.length, paren: false, sure: true });
  }
  for (const m of line.matchAll(DOTTED)) {
    const [month, day] = [Number(m[2]), Number(m[3] ?? 0)];
    if (Number(m[1]) < 1000 || !okMD(month, day)) continue;
    push({ y: Number(m[1]), m: month, ...(day ? { d: day } : {}), a: m.index, b: m.index + m[0].length, paren: false, sure: true });
  }
  for (const m of line.matchAll(BC_BARE)) {
    const y2 = endYear(-Number(m[2]), m[3], undefined);
    if (y2 !== null) push({ y: -Number(m[2]), ...(y2 ? { y2 } : {}), a: m.index, b: m.index + m[0].length, paren: false, sure: true });
  }
  const lead = LEAD.exec(line);
  if (lead) {
    const y = Number(lead[2]) * (isBC(lead[1]) ? -1 : 1);
    const y2 = endYear(y, lead[3], undefined);
    if (y2 !== null) push({ y, ...(y2 ? { y2 } : {}), a: 0, b: lead[0].length, paren: false, sure: !!lead[1] });
  }
  return out.sort((a, b) => a.a - b.a);
}

// ── 사건 이름 ──

const QUOTES = /[『』「」《》〈〉"“”'‘’<>]/g;
/** 사건임을 알려 주는 말 */
const EVENT_WORDS =
  "전쟁|대전|조약|협약|협정|혁명|유신|운동|사건|사변|정변|개혁|개신|왜란|호란|양란|봉기|항쟁|선언|회담|회의|전투|대첩|해전|통일|건국|멸망|반포|창제|즉위|천도|환도|회군|침입|침략|침공|개항|개국|수립|성립|해방|광복|독립|폐지|시행|실시|발견|발명|설립|설치|창설|창립|창당|창건|창간|조직|결성|체결|발표|공포|선포|합병|병합|동맹|파견|점령|함락|분열|붕괴|등장|출범|가입|개최|개통|개시|시작|종결|해체|해산|정벌|원정|순교|박해|교안|반란|내전|내란|냉전|대공황|공황|합작|북벌|수교|조인|서명|통과|제정|개정|개헌|선거|당선|취임|서거|암살|처형|의거|시위|파동|파업|쟁의|대회|간행|편찬|저술|완공|완성|건립|건설|축조|철폐|철거|철수|철병|상륙|진군|진압|학살|참변|양요|사화|환국|반정|예송|칙령|헌장|대장정|올림픽|월드컵|박람회|사절단|의정서|맹약|강화|화약|화의|공황|탄생|도입|전래|수용|공인|금지|허용|승인|발발|폭발|투하|귀국|망명|퇴위|폐위|옹립|집권|천명|개편|정비|분할|할양|반환|이양|양위|축출|격퇴|격파|승리|패배|항복|휴전|정전|종전|참전|파병|파천|피탈|늑약|찬탈|정난|거병|봉쇄|통상|수호|개설|폐교|개교|출간|창시|대관|반포|간도 참변|독립 선언|주조|발행|몰수|단행|부활|재건|이전|개방|개간|탄핵|테러|지진|유행|기근";
const EV = new RegExp(`(?:${EVENT_WORDS})`, "u");
/** 낱말 끝이 사건 말이고 그 뒤에 토씨·~하다·~되다가 붙을 수 있다. "난"은 혼자 쓰인 것만 */
const EV_WORD = new RegExp(`^(.*?(?:${EVENT_WORDS})|난|변|봄)(?=(?:하였|했|하여|하면|하고|하자|한|함|됨|되|된|시키|시킨|이다|이|가|을|를|은|는|의|에|로|으로|과|와|도|부터|까지|에서|에게|당|받|[,.:：]|$))`, "u");
export const isEventful = (t: string) => t.split(/[\s·]+/).some((w) => EV_WORD.test(w.replace(QUOTES, ""))) || (EV.test(t) && !/(위원회|학회|연구원)$/.test(t) && EV.test(t.slice(-4)));

/** 이름의 앞뒤에서 부호·번호를 벗긴다 */
function trimName(s: string): string {
  let t = s.replace(/[\p{C}\s]+/gu, " ").trim();
  t = t.replace(/^(?:[-–—•▶▷►■□◆◇○●★☆※✓✔*→⇒:：|│,.，·)\]】]|[①-⑳❶-❿➊-➓]|\(?\d{1,2}\)|\d{1,2}\.(?!\d)|[가-하]\.\s)+\s*/u, "").trim();
  return t.replace(/[\s,.;:：|│·→⇒\-–—(（\[【]+$/u, "").trim();
}

const plain = (w: string) => w.replace(QUOTES, "");
/** 토씨가 붙은 낱말인가: 주어·목적어·부사어·꾸밈말. 짧은 명사(국가·결과·마을)와 ~주의·회의는 아니다 */
function josa(word: string): "subject" | "object" | "of" | "to" | "other" | null {
  const w = plain(word);
  if (/[,，;:]$/.test(w)) return "other";
  if (w.length < 2) return null;
  if (/(주의|회의|합의|논의|강의|정의|결의|협의|거의|의의|항의)$/.test(w)) return null;
  if (/(에게|부터|까지|하여|하고|하며|하자|되어|되자|했고|였고|으며|면서|지만|이후|위해|위한|따라|통해|인해|맞서|에도|에는|보내|앞세워|내세워|빼앗아|몰아|와서|가서|여서|어서|이르러)$/.test(w) || (w.length >= 3 && /고$/.test(w)) || /^(그리고|또한|당시|때|및|또는|이후|이어|직접|모두|함께|다시|결국|마침내|드디어|이듬해|이에|그해)$/.test(w)) return "other";
  if (/(한|된|던|킨|할|될)$/.test(w) && !/^(대한|신한|북한|남한|후한|전한|제한|권한|무한|기한|상한|하한|동한|서한|한|마한|변한|진한|삼한|원한|잔한)$/.test(w)) return "other";
  if (/(은|는)$/.test(w)) return "subject";
  if (/의$/.test(w)) return "of";
  if (/(을|를)$/.test(w) && !/(마을|가을|고을|노을)$/.test(w)) return "object";
  if (w.length >= 3 ? /(이|가)$/.test(w) && !/(정치가|사상가|음악가|미술가|혁명가|자본가|건축가|탐험가|어린이|고양이)$/.test(w) : /^(왕|청|명|당|송|원|금|요|일)이$/.test(w)) return "subject";
  if (/(으로|에서)$/.test(w) || /^[청명송당원금요일미영]에$/.test(w)) return "to";
  if (w.length >= 3 && /(에|로)$/.test(w) && !/(대로|수로|항로|도로|경로|통로|포로)$/.test(w)) return "to";
  if (w.length >= 3 && /(와|과)$/.test(w) && !/(효과|성과|결과|경과|교과)$/.test(w)) return "other";
  return null;
}
const bare = (w: string) => plain(w).replace(/(은|는|이|가|을|를)$/u, "");

/** 움직임말 → 이름: 습격하였다 → 습격, 세웠다 → 세움. 아니면 null */
const VERBS: [RegExp, string][] = [
  [/^세[우웠워]/, "세움"],
  [/^맺/, "맺음"],
  [/^무너(뜨|트)/, "무너뜨림"],
  [/^무너/, "무너짐"],
  [/^옮[기겼겨]/, "옮김"],
  [/^바[꾸꿨꿔]/, "바꿈"],
  [/^빼앗/, "빼앗음"],
  [/^물리[치쳤쳐]/, "물리침"],
  [/^몰아[내냈]/, "몰아냄"],
  [/^막(았|고|아)/, "막음"],
  [/^일으[키켰켜]/, "일으킴"],
  [/^일어[나났]/, "일어남"],
  [/^벌[어였이]/, "벌임"],
  [/^잡[히혔]/, "잡힘"],
  [/^열[리렸려]/, "열림"],
  [/^돌려[주줬]/, "돌려줌"],
  [/^끝[나났]/, "끝남"],
  [/^펴[냈낸내]/, "펴냄"],
];
const WEAK = new Set(["일으킴", "일어남", "벌임", "발생", "발발", "시작"]);
function verbNoun(word: string): string | null {
  const w = plain(word).replace(/[.,!?。，]+$/u, "");
  if (!/(다|고|며|여|어|음|함|됨)$/.test(w)) return null;
  const m = /^([가-힣]{2,})(?:하였|했|하|되었|됐|되|당하였|당했|당하|시켰|시키|함|됨)(?:다|고|며|여|어)?$/u.exec(w);
  if (m) return /^(통|위|의|관|대|이|그|이용|반발|이끌|추구|구실|계기|요구받|시도|결심|주장|반대|비판|노력|생각|이용당)$/.test(m[1]) ? null : m[1];
  return VERBS.find(([re]) => re.test(w))?.[1] ?? null;
}

/** 끝 낱말에서 거슬러 올라가며 이름을 모은다: 유신 헌법을 제정하였다 → 유신 헌법 제정 */
function walkBack(words: readonly string[], end: number, last: string, most = 5): string {
  const got = [last];
  let linked = false;
  for (let i = end - 1; i >= 0 && got.length < most; i--) {
    const w = words[i];
    if (/[.!?。;:：|│→⇒)）]$/.test(w) || /^[-–—•▶■□○●※→]+$/.test(w)) break;
    // ~에 대한 제국주의 / 대한 제국
    if (plain(w) === "대한" && /에$/.test(words[i - 1] ?? "")) break;
    const j = josa(w);
    if (j === null) got.unshift(plain(w));
    else if (j === "of") {
      if (got.length > 3 || (got.length === 1 && last.length < 2)) break;
      got.unshift(plain(w));
      linked = true;
    } else if (j === "object" && got.length === 2 && /^(바꿈|변경|개칭)$/.test(last)) {
      // 국호를 원으로 바꿈
      got.unshift(plain(w));
      break;
    } else if ((j === "object" || j === "subject") && got.length === 1 && !linked && (j === "object" || bare(w).length > 1)) {
      got.unshift(bare(w));
      linked = true;
    } else if (j === "to" && got.length === 1 && !linked) {
      // 평양으로 천도 → 평양 천도, 칭기즈 칸으로 추대는 그대로
      got.unshift(/천도|환도|이전|상륙|파견|원정$/.test(last) ? plain(w).replace(/(으로|에서|에|로)$/u, "") : plain(w));
      linked = true;
    } else break;
  }
  // 갑신정변을 일으킴 → 갑신정변
  if (got.length > 1 && WEAK.has(last) && isEventful(got.slice(0, -1).join(" "))) got.pop();
  return trimName(got.join(" "));
}

/** 다듬은 글에서 찾은 자리를 원래 글의 자리로 */
function squeezeMap(s: string): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = squeeze(s[i]);
    for (const x of c) {
      text += x;
      at.push(i);
    }
  }
  return { text, at };
}

interface Known {
  ref: RefEvent;
  a: number;
  b: number;
}
const near = (e: RefEvent, w: When) => w.y === e.y || (w.y2 !== undefined && w.y <= e.y && e.y <= w.y2 && e.y2 === w.y2);
/** 아는 사건 이름들 (긴 이름이 먼저, 겹치지 않게) */
function knownIn(s: string): Known[] {
  const { text, at } = squeezeMap(s);
  const out: Known[] = [];
  if (text.length < 2) return out;
  const used = new Array<boolean>(text.length).fill(false);
  for (const n of REF_NAMES) {
    for (let i = text.indexOf(n); i >= 0; i = text.indexOf(n, i + 1)) {
      if (used.slice(i, i + n.length).some(Boolean)) continue;
      used.fill(true, i, i + n.length);
      for (const ref of refsNamed(n)) out.push({ ref, a: at[i], b: at[i + n.length - 1] + 1 });
    }
  }
  return out.sort((a, b) => a.a - b.a);
}

interface Named {
  t: string;
  ref?: RefEvent;
  /** 문장의 움직임말에서 온 이름 (한강 유역을 차지하였다 → 한강 유역 차지) */
  act?: true;
}
const uniq = (list: Known[]): Named[] => [...new Set(list.map((k) => k.ref))].slice(0, 4).map((ref) => ({ t: ref.t, ref }));

/** 연도 뒤의 말에서 사건 이름 (아는 사건이면 여럿일 수 있다: 1866 병인박해, 병인양요) */
function nameAfter(rest: string, w: When): Named[] {
  let s = rest.replace(/^(에는|에서|에도|에|의|부터|까지|경에|경|이|은|대에는|대에|대)(?=[\s,])/u, "");
  s = s.replace(/^[\s.:：]*(초반|후반|중반|초|말|봄|여름|가을|겨울)(에|에는)?(?=[\s,])/u, "").replace(/^[\s.:：\]>〉】|│–—-]+/u, "");
  // 1689년(숙종 15) 기사환국 · 진(秦) 통일
  s = s.replace(/[(（][\u3400-\u9fff\s·]+[)）]/gu, "").replace(/^[(（][^()（）]{1,14}[)）]\s*/u, "");
  const sentence = /^.*?(?:다\.|[。;!?→⇒]|\s\/\s|$)/u.exec(s)?.[0] ?? s;
  const all = knownIn(s.slice(0, Math.max(40, Math.min(120, sentence.length))));
  const hits = all.filter((k) => near(k.ref, w));
  if (hits.length) return uniq(hits);
  // "1876년에 맺은 조약은?" 같은 물음은 사건이 아니다
  if (/\?$/.test(sentence)) return [];
  const words = sentence.replace(/[→⇒]$/u, "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  // 다른 해에 일어난 아는 사건은 이름으로 삼지 않는다: "1842년 아편 전쟁에서 패한"
  const others = new Set(all.flatMap((k) => s.slice(k.a, k.b).split(/\s+/)));
  let best = "";
  for (let i = 0; i < Math.min(words.length, 16); i++) {
    const clean = plain(words[i]);
    const m = EV_WORD.exec(clean);
    if (!m || others.has(clean.slice(0, m[0].length))) continue;
    const name = walkBack(words, i, m[0]);
    if (squeeze(name).length < 3) continue;
    best = name;
    // 여러 말이 이어지면(전쟁 발발, 조약 체결) 끝까지
    if (m[0].length === clean.length && words[i + 1] && EV_WORD.test(plain(words[i + 1]))) continue;
    break;
  }
  if (!best)
    for (let i = 1; i < Math.min(words.length, 12) && !best; i++) {
      const v = verbNoun(words[i]);
      const name = v ? walkBack(words, i, v) : "";
      if (name && name !== v && squeeze(name).length >= 4) best = name;
    }
  if (best) return [{ t: cleanTitle(best) }];
  // 짧은 메모(1839 임칙서 파견길)는 그대로, 긴 문장은 버린다
  const first = trimName(sentence.replace(/[(（].*$/u, ""));
  return squeeze(first).length >= 2 && first.length <= 18 && !/[다요죠]$/.test(first) ? [{ t: cleanTitle(first) }] : [];
}

/** 괄호 연도 앞의 말에서 사건 이름 */
function nameBefore(prev: string, w: When): Named | null {
  // 강화도 조약(조·일 수호 조규)을 체결하였다(1876): 덧붙인 괄호는 빼고 본다
  const s = prev.replace(/[(（][^()（）]*[)）]/gu, "").replace(/[\s'"’”」』》〉>]+$/u, "").slice(-70);
  if (!s) return null;
  // 이름 바로 뒤이거나, "을 일으켰다"처럼 짧은 말만 뒤따를 때
  const hit = knownIn(s).filter((k) => near(k.ref, w) && s.length - k.b <= 14 && !/[.。]\s/.test(s.slice(k.b))).at(-1);
  if (hit) return { t: hit.ref.t, ref: hit.ref };
  const quoted = /[「『《〈<"“‘']([^「『《〈<"“‘'」』》〉>”’]{2,24})$/u.exec(s);
  if (quoted) return { t: cleanTitle(quoted[1]) };
  const words = s.trim().split(/\s+/).filter(Boolean);
  const last = words.at(-1);
  if (!last || /[.!?。,，]$/.test(last)) return null;
  const tail = last.replace(/^.*[)）\]】:：→]/u, "");
  let core = tail;
  let act = false;
  // 창제하였다(1443) → 창제
  if (/(다|며|고|여|어|함|됨)$/.test(plain(tail))) {
    const ev = EV_WORD.exec(plain(tail))?.[0] ?? verbNoun(tail);
    if (!ev && josa(tail) === "other") return null;
    if (!ev && /다$/.test(tail)) return null;
    core = ev ?? tail;
    act = !!ev;
  } else if (josa(tail) === "other") return null;
  const t = cleanTitle(walkBack(words, words.length - 1, core));
  return squeeze(t).length >= 2 && !/^\d+$/.test(squeeze(t)) ? { t, ...(act ? { act } : {}) } : null;
}

/** 이름은 있지만 사건이 아닌 것: 사람의 나고 죽은 때, 요즘 책의 출판 연도 */
function plausible(h: YearHit, n: Named): boolean {
  if (n.ref) return true;
  const ev = n.act || isEventful(n.t);
  if (h.y2 !== undefined && h.y2 - h.y >= 20 && !ev) return false;
  if (h.y >= 1990 && !ev) return false;
  if (!h.sure && !ev) return false;
  if (Math.abs(h.y) < 1000 && h.y > 0 && !ev) return h.paren && h.sure;
  return /[가-힣A-Za-z]/.test(n.t);
}

export interface Found extends When {
  t: string;
  ref?: RefEvent;
  /** 줄에서 차지하는 자리 */
  a: number;
  b: number;
}

/**
 * 글줄 하나에 든 사건들. before·after는 바로 앞·뒤 글줄 (줄이 바뀐 이름을 잇는 데만 쓴다)
 */
export function eventsInLine(line: string, before = "", after = ""): Found[] {
  const years = yearsIn(line);
  const out: Found[] = [];
  years.forEach((h, i) => {
    const when: When = { y: h.y, ...(h.y2 ? { y2: h.y2 } : {}), ...(h.m ? { m: h.m } : {}), ...(h.d ? { d: h.d } : {}) };
    let got: Named[] = [];
    if (h.inner) {
      const ref = refsNamed(h.inner).find((r) => near(r, h));
      got = [ref ? { t: ref.t, ref } : { t: cleanTitle(h.inner) }];
    } else if (h.paren) {
      const prev = line.slice(years[i - 1]?.b ?? 0, h.a);
      // 효종 4년(1653) 하멜 일행이: 연도를 풀어 적은 것이라 이름은 뒤에
      if (/\d\s?년$/.test(prev)) {
        const found = nameAfter(line.slice(h.b, years[i + 1]?.a), h);
        for (const n of found) if (plausible(h, n)) out.push({ ...when, ...(n.ref ? refWhen(n.ref, when) : {}), t: n.t, ...(n.ref ? { ref: n.ref } : {}), a: h.a, b: h.b });
        return;
      }
      let one = nameBefore(prev, h);
      if (!one?.ref && before && prev.trim().length < 12 && i === 0) {
        const joined = nameBefore(before + prev, h);
        if (joined?.ref) one = joined;
        else if (!one || squeeze(one.t).length < 4) one = nameBefore(`${before} ${prev}`, h) ?? one;
      }
      if (one) got = [one];
    } else {
      const next = years[i + 1];
      const rest = line.slice(h.b, next ? (next.paren ? next.b : next.a) : undefined);
      got = nameAfter(rest, h);
      // 아편 전 / 쟁이 일어났다
      if (!got[0]?.ref && after && !next && !/[다요][.]?\s*$/.test(rest)) {
        const more = after.slice(0, yearsIn(after)[0]?.a ?? 60);
        const joined = nameAfter(rest + more, h);
        if (joined[0]?.ref) got = joined;
        else if (!(got[0] && isEventful(got[0].t)) && rest.trim().length > 6) {
          const spaced = nameAfter(`${rest} ${more}`, h);
          if (spaced.length) got = spaced;
        }
      }
    }
    for (const n of got) if (plausible(h, n)) out.push({ ...when, ...(n.ref ? refWhen(n.ref, when) : {}), t: n.t, ...(n.ref ? { ref: n.ref } : {}), a: h.a, b: h.b });
  });
  // "1842년 난징 조약(1842)"처럼 한 줄에 같은 것이 두 번이면 하나로
  return out.filter((e, i) => out.findIndex((o) => o.y === e.y && squeeze(o.t) === squeeze(e.t)) === i);
}

/** 노트에 적힌 때를 따르되, 끝 연도와 월·일이 없으면 아는 것으로 채운다 */
const refWhen = (r: RefEvent, w: When): Partial<When> => ({
  ...(w.y2 === undefined && r.y2 !== undefined && r.y === w.y ? { y2: r.y2 } : {}),
  ...(w.m === undefined && w.y2 === undefined && r.m !== undefined && r.y === w.y ? { m: r.m, ...(r.d ? { d: r.d } : {}) } : {}),
});

// ── 쪽의 글 → 사건 ──

/** 글 토막: 한 줄에서 이어진 글. 자리는 쪽 0~1 (세로는 쪽 높이 대비) */
export interface Chunk {
  text: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** 글상자면 그 id. 같은 상자의 줄끼리만 앞뒤로 잇는다 */
  box?: string;
}

/** PDF 글자 토막들을 줄로, 줄 안에서 멀리 떨어진 것은 다른 칸으로 */
export function chunksOf(runs: readonly Omit<Chunk, "box">[], aspect: number): Chunk[] {
  const lines: Omit<Chunk, "box">[][] = [];
  // 띄어쓰기를 제어 문자로 적는 PDF가 있다
  const clean = runs.map((r) => ({ ...r, text: r.text.replace(/[\p{Cc}\u00a0]+/gu, " ") }));
  for (const r of clean.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1 || a.x0 - b.x0)) {
    const mid = (r.y0 + r.y1) / 2;
    const line = lines.findLast((l) => {
      const f = l[0];
      return mid > f.y0 + (f.y1 - f.y0) * 0.2 && mid < f.y1 - (f.y1 - f.y0) * 0.2;
    });
    if (line) line.push(r);
    else lines.push([r]);
  }
  const out: Chunk[] = [];
  for (const l of lines) {
    let cur: Chunk | null = null;
    for (const r of l.sort((a, b) => a.x0 - b.x0)) {
      // 글자 크기 (가로 대비)
      const em = (r.y1 - r.y0) / aspect;
      const gap = cur ? r.x0 - cur.x1 : 0;
      if (cur && gap < em * 1.1) {
        cur.text += (gap > em * 0.18 && !/\s$/.test(cur.text) && !/^\s/.test(r.text) ? " " : "") + r.text;
        cur.x1 = Math.max(cur.x1, r.x1);
        cur.y0 = Math.min(cur.y0, r.y0);
        cur.y1 = Math.max(cur.y1, r.y1);
      } else if (r.text.trim()) out.push((cur = { ...r }));
    }
  }
  return out;
}

const YEAR_ONLY = /^[\s()（）\[\]<>〈〉【】•·■□○●▶-]*$/u;
/** 연도만 적힌 토막 */
function loneYear(text: string): YearHit | null {
  const hits = yearsIn(text);
  if (hits.length !== 1) return null;
  const h = hits[0];
  return YEAR_ONLY.test(text.slice(0, h.a) + text.slice(h.b).replace(/^[.:년경]+/u, "")) ? h : null;
}

export interface PageFound extends Found {
  area: Area;
  box?: string;
  /** 그 줄의 글 (나라·지명을 짐작하는 데만) */
  line: string;
}

const union = (list: readonly Chunk[]): Area => {
  const x0 = Math.min(...list.map((c) => c.x0));
  const y0 = Math.min(...list.map((c) => c.y0));
  return { x: x0, y: y0, w: Math.max(...list.map((c) => c.x1)) - x0, h: Math.max(...list.map((c) => c.y1)) - y0 };
};

/** 한 쪽의 글 토막들에서 사건 찾기 */
export function eventsOnPage(chunks: readonly Chunk[]): PageFound[] {
  const out: PageFound[] = [];
  const lone = chunks.map((c) => loneYear(c.text));
  const h = (c: Chunk) => c.y1 - c.y0;
  /** 바로 아래(위) 글줄: 같은 상자이거나, 왼쪽이 비슷하고 가까운 것 */
  const beside = (c: Chunk, dir: 1 | -1) => {
    let best: Chunk | null = null;
    let far = Infinity;
    for (const o of chunks) {
      if (o === c || o.box !== c.box) continue;
      const gap = dir > 0 ? o.y0 - c.y1 : c.y0 - o.y1;
      if (gap < -h(c) * 0.4 || gap > h(c) * 1.1 || o.x1 < c.x0 || o.x0 > c.x1 || h(o) > h(c) * 1.4 || h(o) < h(c) * 0.7) continue;
      if (gap < far) [best, far] = [o, gap];
    }
    return best;
  };
  chunks.forEach((c, i) => {
    const year = lone[i];
    if (!year) {
      if (!/\d{3}|\d년/.test(c.text)) return;
      const prev = beside(c, -1);
      const next = beside(c, 1);
      for (const e of eventsInLine(c.text, prev?.text ?? "", next?.text ?? "")) out.push({ ...e, area: union([c]), ...(c.box ? { box: c.box } : {}), line: c.text });
      return;
    }
    // 표의 연도 칸: 같은 줄 오른쪽 칸, 없으면 바로 아래(가로 연표), 그다음 위
    // 괄호 연도는 바로 왼쪽 말의 것: 강화도 조약 (1876)
    if (year.paren) {
      const left = chunks.filter((o, k) => o !== c && !lone[k] && o.box === c.box && o.x1 <= c.x0 + 0.01 && c.x0 - o.x1 < 0.12 && Math.abs((o.y0 + o.y1) / 2 - (c.y0 + c.y1) / 2) < h(c) * 0.9).sort((a, b) => b.x1 - a.x1)[0];
      const n = left && nameBefore(left.text, year);
      if (n && plausible(year, n)) {
        const { a: _a, b: _b, paren: _p, sure: _s, inner: _i, ...w } = year;
        out.push({ ...w, ...(n.ref ? refWhen(n.ref, w) : {}), t: n.t, ...(n.ref ? { ref: n.ref } : {}), a: 0, b: 0, area: union([left, c]), ...(c.box ? { box: c.box } : {}), line: `${left.text} ${c.text}` });
        return;
      }
    }
    let mate: Chunk | null = null;
    let score = Infinity;
    const cx = (c.x0 + c.x1) / 2;
    const cy = (c.y0 + c.y1) / 2;
    chunks.forEach((o, k) => {
      if (o === c || lone[k] || !/[가-힣A-Za-z]{2}/.test(o.text)) return;
      const right = o.x0 >= c.x1 - 0.005 && Math.abs((o.y0 + o.y1) / 2 - cy) < h(c) * 0.9;
      const over = o.x0 < c.x1 && o.x1 > c.x0 && Math.abs((o.x0 + o.x1) / 2 - cx) < Math.max(o.x1 - o.x0, c.x1 - c.x0);
      const below = over && o.y0 >= cy && o.y0 - c.y1 < h(c) * 2;
      const above = over && o.y1 <= cy && c.y0 - o.y1 < h(c) * 1.5;
      const s = right ? o.x0 - c.x1 : below ? 2 + o.y0 - c.y1 : above ? 4 + c.y0 - o.y1 : Infinity;
      if (s < score) [mate, score] = [o, s];
    });
    if (!mate) return;
    const m = mate as Chunk;
    // 오른쪽 칸과의 사이에 다른 연도 칸이 있으면 그 칸의 것이다
    if (score < 2 && chunks.some((o, k) => lone[k] && o !== c && o.x0 > c.x1 && o.x1 < m.x0 && Math.abs((o.y0 + o.y1) / 2 - cy) < h(c) * 0.9)) return;
    const more = beside(m, 1)?.text ?? "";
    const when: YearHit = { ...year, sure: true, paren: false };
    let got = nameAfter(` ${m.text}`, when);
    if (!got[0]?.ref) {
      const joined = nameAfter(` ${m.text}${more}`, when);
      if (joined[0]?.ref) got = joined;
    }
    const { a: _a, b: _b, paren: _p, sure: _s, inner: _i, ...w } = year;
    for (const n of got) if (plausible(when, n)) out.push({ ...w, ...(n.ref ? refWhen(n.ref, w) : {}), t: n.t, ...(n.ref ? { ref: n.ref } : {}), a: 0, b: 0, area: union([c, m]), ...(c.box ? { box: c.box } : {}), line: `${c.text} ${m.text}` });
  });
  return out;
}

// ── 나라 짐작 ──

const REGION_WORDS: [Region, RegExp][] = [
  ["kr", /조선|고려(?![하해할한])|신라|백제|고구려|발해|(?<![가-힣])가야|대한 ?(제국|민국)|한국|고종|세종|영조|정조|흥선|동학|의병|독립군|임시 ?정부|광복군|한반도|삼국 ?(통일|사기|유사)|독립 협회|훈민정음|실학|남북(?!조| ?전쟁)|한양|서울|평양|이순신|이성계|왕건|묘청|홍경래/],
  ["cn", /중국|청나라|명나라|송나라|당나라|수나라|원나라|(?<![가-힣])[청명송당원](?=[은이의에과] | 태종| 말기| 왕조)|(?<![가-힣])[청명]군|한족|만주(?!사변)|쑨원|위안스카이|장제스|마오쩌둥|공산당|국민당|베이징|상하이|난징|광저우|태평천국|양무|변법|의화단|신해|진시황|한 무제|강희제|건륭제|홍무제|영락제|정화의|타이완/],
  ["jp", /일본|(?<![가-힣])왜(?=[군구는의가]|관)|막부|메이지|(?<![가-힣])에도(?=\s)|도쿄|쇼군|도요토미|도쿠가와|다이쇼|쇼와|천황|이토 히로부미|오사카|교토|총독부/],
  ["as", /베트남|월남|몽골|(?<![가-힣])인도(?![적주차하])|인도차이나|오스만|튀르크|이슬람|페르시아|(?<![가-힣])이란|이라크|(?<![가-힣])타이(?!완|틀|밍)|필리핀|미얀마|호찌민|판보이쩌우|간디|티베트|아랍|이스라엘|팔레스타인|무굴|칭기즈 칸/],
  ["eu", /유럽|영국|프랑스|독일|이탈리아|러시아|소련|에스파냐|스페인|포르투갈|네덜란드|로마(?!자)|그리스(?!도)|비잔티움|교황|나폴레옹|히틀러|레닌|스탈린|(?<![가-힣])빈 (?=회의|체제)|오스트리아|프로이센|폴란드|스위스|잉글랜드|십자군|루터|산업 ?혁명/],
  ["am", /미국|아메리카|워싱턴|링컨|루스벨트|멕시코|쿠바|브라질|아르헨티나|칠레|캐나다|잉카|아스테카|볼리바르|뉴욕|(?<![가-힣])페리(?= )/],
  ["af", /아프리카|이집트|에티오피아|알제리|만델라|콩고|오스트레일리아|뉴질랜드/],
];
const RIVALS: [RegExp, Region[]][] = [
  [/청\s?[·⋅・ㆍ-]?\s?일/, ["cn", "jp"]],
  [/러\s?[·⋅・ㆍ-]\s?일/, ["jp", "eu"]],
  [/한\s?[·⋅・ㆍ-]\s?일/, ["kr", "jp"]],
  [/조\s?[·⋅・ㆍ-]\s?일/, ["kr", "jp"]],
  [/조\s?[·⋅・ㆍ-]\s?청/, ["kr", "cn"]],
  [/조\s?[·⋅・ㆍ-]\s?(미)/, ["kr", "am"]],
  [/조\s?[·⋅・ㆍ-]\s?(영|프|독|러)/, ["kr", "eu"]],
  [/한\s?[·⋅・ㆍ-]\s?미/, ["kr", "am"]],
  [/한\s?[·⋅・ㆍ-]\s?중/, ["kr", "cn"]],
  [/중\s?[·⋅・ㆍ-]\s?일/, ["cn", "jp"]],
  [/미\s?[·⋅・ㆍ-]\s?중/, ["cn", "am"]],
  [/미\s?[·⋅・ㆍ-]\s?일/, ["jp", "am"]],
  [/청\s?[·⋅・ㆍ-]\s?프/, ["cn", "eu", "as"]],
];
/** 이름, 없으면 그 줄에서 나라 짐작 (세 곳까지, 먼저 나온 것부터) */
export function guessRegions(title: string, line = ""): Region[] {
  for (const s of [title, line]) {
    const pair = RIVALS.find(([re]) => re.test(s));
    if (pair) return pair[1];
    const hits = REGION_WORDS.flatMap(([r, re]) => {
      const m = re.exec(s);
      return m ? [{ r, at: m.index }] : [];
    }).sort((a, b) => a.at - b.at);
    if (s === title && hits.length) return hits.slice(0, 3).map((h) => h.r);
    // 줄에서는 임자말(일본은)이거나 한 나라만 나올 때만
    const lead = hits.find((h) => /^[가-힣]{0,6}(?:\s?(?:정부|왕|황제))?(?:은|는|이|가)(?=\s)/u.test(s.slice(h.at + 1)));
    if (lead) return [lead.r];
    if (hits.length === 1) return [hits[0].r];
  }
  return [];
}

// ── 연표로 묶기 ──

/** 사건이 적힌 자리 */
export interface Spot {
  docId: string;
  title: string;
  pageId: string;
  /** 보이는 쪽 번호. 숨긴 쪽이면 null */
  pageNo: number | null;
  area?: Area;
  box?: string;
}
export interface TimeEvent extends When {
  key: string;
  t: string;
  r: Region[];
  p?: string;
  spots: Spot[];
  /** 직접 넣은 것이면 그 문서와 id */
  own?: { docId: string; id: string };
  ref?: RefEvent;
  /** 참고 사건 (노트에 없음) */
  ghost?: true;
}
export interface TimeLink {
  from: string;
  to: string;
  /** 노트의 글상자 화살표에서 온 것 (연표에서 지울 수 없다) */
  drawn?: true;
  /** 적어 둔 문서들 */
  docs?: string[];
}
export interface Timeline {
  events: TimeEvent[];
  links: TimeLink[];
  /** 뺀 사건들 (되돌릴 수 있게) */
  out: { key: string; t: string; y: number; docs: string[] }[];
}

export interface TimeSource {
  doc: Pick<DocState, "id" | "title" | "pages" | "hidden"> & { timeline?: TimelinePrefs };
  /** 쪽 id → 거기서 찾은 것 */
  found: ReadonlyMap<string, readonly PageFound[]>;
}

export const keyOf = (y: number, t: string) => `${y}:${squeeze(t)}`;
export const sortKey = (w: When) => w.y * 10000 + (w.m ?? 0) * 100 + (w.d ?? 0);
export const byTime = (a: When, b: When) => sortKey(a) - sortKey(b) || (a.y2 ?? a.y) - (b.y2 ?? b.y);

function applyFix(e: TimeEvent, f: EventFix | undefined): TimeEvent {
  if (!f) return e;
  const out: TimeEvent = { ...e };
  if (f.t) out.t = f.t;
  if (f.y !== undefined) out.y = f.y;
  for (const k of ["y2", "m", "d"] as const) {
    if (f[k] === undefined) continue;
    if (f[k]) out[k] = f[k];
    else delete out[k];
  }
  if (f.r) out.r = f.r;
  if (f.p !== undefined) {
    if (f.p) out.p = f.p;
    else delete out.p;
  }
  return out;
}

/** 문서들의 연표. 같은 해의 같은 이름은 하나로 */
export function buildTimeline(sources: readonly TimeSource[]): Timeline {
  const events: TimeEvent[] = [];
  const links: TimeLink[] = [];
  const outs = new Map<string, Timeline["out"][number]>();
  /** 찾은 이름표 → 묶인 사건의 이름표 */
  const alias = new Map<string, string>();
  const addLink = (from: string, to: string, extra: Partial<TimeLink>) => {
    const a = alias.get(from) ?? from;
    const b = alias.get(to) ?? to;
    if (a === b) return;
    const old = links.find((l) => l.from === a && l.to === b);
    if (!old) links.push({ from: a, to: b, ...extra });
    else {
      if (extra.drawn) old.drawn = true;
      if (extra.docs) old.docs = [...new Set([...(old.docs ?? []), ...extra.docs])];
    }
  };
  for (const { doc, found } of sources) {
    const prefs = doc.timeline ?? {};
    const hidden = new Set(doc.hidden);
    const out = new Set(prefs.out);
    const mine: TimeEvent[] = [];
    const numbers = new Map<string, number | null>();
    let no = 0;
    for (const p of doc.pages) numbers.set(p.id, hidden.has(p.id) ? null : ++no);
    const spotOf = (pageId: string, area?: Area, box?: string): Spot => ({ docId: doc.id, title: doc.title, pageId, pageNo: numbers.get(pageId) ?? null, ...(area ? { area } : {}), ...(box ? { box } : {}) });
    for (const p of doc.pages) {
      for (const f of found.get(p.id) ?? []) {
        const spot = spotOf(p.id, f.area, f.box);
        const name = squeeze(f.t);
        const same = mine.find((e) => {
          if (e.own || e.y !== f.y) return false;
          if (f.ref || e.ref) return e.ref === f.ref || (!e.ref !== !f.ref && [f.ref ?? e.ref!].some((r) => r.names.some((n) => (f.ref ? squeeze(e.t) : name).includes(n))));
          const o = squeeze(e.t);
          return o === name || (Math.min(o.length, name.length) >= 4 && (o.includes(name) || name.includes(o)));
        });
        const own = keyOf(f.y, f.t);
        if (same) {
          alias.set(own, same.key);
          // 아는 이름이면 그것으로, 아니면 더 짧은 이름으로
          if (f.ref && !same.ref) {
            same.ref = f.ref;
            same.t = f.t;
          } else if (!same.ref && f.t.length < same.t.length) same.t = f.t;
          same.y2 ??= f.y2;
          if (same.m === undefined && f.m !== undefined) [same.m, same.d] = [f.m, f.d];
          if (!same.spots.some((s) => s.pageId === spot.pageId && s.box === spot.box && Math.abs((s.area?.y ?? 0) - (spot.area?.y ?? 0)) < 0.01)) same.spots.push(spot);
          continue;
        }
        const r = f.ref ? f.ref.r : guessRegions(f.t, f.line);
        const place = f.ref ? f.ref.p : findPlace(f.t);
        mine.push({ key: own, y: f.y, ...(f.y2 ? { y2: f.y2 } : {}), ...(f.m ? { m: f.m } : {}), ...(f.d ? { d: f.d } : {}), t: f.t, r, ...(place ? { p: place } : {}), spots: [spot], ...(f.ref ? { ref: f.ref } : {}) });
      }
    }
    // 나라를 모르는 것: 이 문서의 아는 사건이 거의 한 나라 것이면 그 나라로
    const tally = new Map<Region, number>();
    const sure = mine.filter((e) => e.r.length);
    for (const e of sure) tally.set(e.r[0], (tally.get(e.r[0]) ?? 0) + 1);
    const top = [...tally].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 3 && top[1] / sure.length >= 0.7) for (const e of mine) if (!e.r.length) e.r = [top[0]];

    const kept: TimeEvent[] = [];
    for (const e of mine) {
      const keys = [e.key, ...[...alias].filter(([, v]) => v === e.key).map(([k]) => k)];
      if (keys.some((k) => out.has(k))) {
        const was = outs.get(e.key);
        outs.set(e.key, { key: e.key, t: e.t, y: e.y, docs: [...new Set([...(was?.docs ?? []), doc.id])] });
        continue;
      }
      const f = keys.map((k) => prefs.fix?.[k]).find(Boolean);
      kept.push(applyFix(e, f));
    }
    for (const o of prefs.own ?? []) {
      const { id, page, area, ...rest } = o;
      const ref = refsNamed(o.t).find((x) => near(x, o));
      kept.push({ ...rest, key: ownKey(id), r: o.r ?? ref?.r ?? [], ...(o.p ? { p: o.p } : {}), spots: page && numbers.has(page) ? [spotOf(page, area)] : [], own: { docId: doc.id, id }, ...(ref ? { ref } : {}) });
    }
    // 다른 문서의 같은 사건과 묶는다 (직접 넣은 것은 그대로)
    for (const e of kept) {
      const same = e.own ? undefined : events.find((o) => !o.own && o.y === e.y && (o.ref ? o.ref === e.ref : !e.ref && squeeze(o.t) === squeeze(e.t)));
      if (!same) events.push(e);
      else {
        for (const [k, v] of alias) if (v === e.key) alias.set(k, same.key);
        if (e.key !== same.key) alias.set(e.key, same.key);
        same.spots = [...same.spots, ...e.spots];
      }
    }
    for (const [a, b] of prefs.links ?? []) addLink(a, b, { docs: [doc.id] });
    // 글상자 화살표: 두 상자에 사건이 있으면 인과로
    for (const p of doc.pages) {
      const arrows = arrowsOf(p).filter((a) => a.to);
      if (!arrows.length) continue;
      const inBox = (id: string) => events.filter((e) => e.spots.some((s) => s.docId === doc.id && s.pageId === p.id && s.box === id)).sort(byTime);
      for (const a of arrows) {
        const from = inBox(a.from);
        const to = inBox(a.to!);
        if (!from.length || !to.length) continue;
        const [x, y] = a.rev && !a.both ? [to, from] : [from, to];
        addLink(x.at(-1)!.key, y[0].key, { drawn: true });
      }
    }
  }
  const keys = new Set(events.map((e) => e.key));
  return { events: events.sort(byTime), links: links.filter((l) => keys.has(l.from) && keys.has(l.to)), out: [...outs.values()].filter((o) => !keys.has(o.key)) };
}

/** 노트의 사건들과 같은 때 다른 나라에서 있던 참고 사건 (노트에 이미 있는 것은 빼고) */
export function ghosts(events: readonly TimeEvent[], within = 5): TimeEvent[] {
  if (!events.length) return [];
  const have = new Set(events.flatMap((e) => (e.ref ? [e.ref] : [])));
  const names = new Set(events.map((e) => squeeze(e.t)));
  return REF.filter((r) => !have.has(r) && !r.names.some((n) => names.has(n)) && events.some((e) => r.y >= e.y - within && r.y <= (e.y2 ?? e.y) + within && r.r[0] !== e.r[0])).map((r) => ({
    key: `ref:${keyOf(r.y, r.t)}`,
    y: r.y,
    ...(r.y2 ? { y2: r.y2 } : {}),
    ...(r.m ? { m: r.m } : {}),
    ...(r.d ? { d: r.d } : {}),
    t: r.t,
    r: r.r,
    ...(r.p ? { p: r.p } : {}),
    spots: [],
    ref: r,
    ghost: true as const,
  }));
}

/** 이름을 치면 채워 줄 참고 사건 (앞이 맞는 것 먼저) */
export function suggest(text: string, n = 5): RefEvent[] {
  const q = squeeze(text);
  if (q.length < 2) return [];
  const hit = REF.flatMap((r) => {
    const at = Math.min(...r.names.map((x) => (x.includes(q) ? x.indexOf(q) : Infinity)));
    return at === Infinity ? [] : [{ r, at }];
  });
  return hit
    .sort((a, b) => a.at - b.at || a.r.names[0].length - b.r.names[0].length)
    .slice(0, n)
    .map((x) => x.r);
}

// ── 보이는 글 ──

const yearText = (y: number) => (y < 0 ? `기원전 ${-y}` : String(y));
/** 1840 · 1840~1842 · 기원전 264~146 · 1930년대 */
export function yearLabel(w: When): string {
  if (w.y2 === undefined) return yearText(w.y);
  if (w.y > 0 && w.y % 10 === 0 && w.y2 === w.y + 9) return `${w.y}년대`;
  if (w.y < 0 && w.y2 < 0) return `기원전 ${-w.y}~${-w.y2}`;
  return `${yearText(w.y)}~${w.y < 0 ? `서기 ${w.y2}` : w.y2}`;
}
export const dayText = (w: When) => (w.m ? `${w.m}월${w.d ? ` ${w.d}일` : ""}` : "");
export const spotLabel = (s: Spot, showDoc: boolean) => `${showDoc ? `${s.title} · ` : ""}${s.pageNo === null ? "숨긴 쪽" : `${s.pageNo}쪽`}`;

/** 써 넣은 때를 읽는다: 1840 · 1840~1842 · 기원전 221 · -221 · 1919.3.1. 틀리면 null */
export function parseWhen(text: string): When | null {
  const s = text.replace(/년|서기\s?(?=\d)|기원후\s?/g, " ").replace(/월|일/g, ".").trim();
  const m = /^(기원전|서기전|BC|B\.C\.|-)?\s*(\d{1,4})\s*(?:[~∼～\-–—]\s*(기원전|서기전|BC|B\.C\.|-)?\s*(\d{1,4})?|[.\s]\s*(\d{1,2})\.?(?:\s*(\d{1,2})\.?)?)?\s*\.?$/i.exec(s);
  if (!m) return null;
  const y = Number(m[2]) * (m[1] ? -1 : 1);
  if (!okYear(y)) return null;
  if (m[4]) {
    const y2 = endYear(y, m[4], m[3] ?? (m[1] ? "기원전" : undefined));
    return y2 ? { y, y2 } : null;
  }
  const [month, day] = [Number(m[5] ?? 0), Number(m[6] ?? 0)];
  if (m[5] && !okMD(month, day)) return null;
  return { y, ...(month ? { m: month } : {}), ...(day ? { d: day } : {}) };
}
/** 고칠 때 칸에 넣을 글 */
export const whenText = (w: When) => (w.m && w.y2 === undefined ? `${yearText(w.y)}.${w.m}${w.d ? `.${w.d}` : ""}` : yearLabel(w).replace(/년대$/, `~${w.y2}`));

// ── 순서 맞추기 ──

/** 같은 때로 볼 것: 같은 해이고, 월·일은 둘 다 적혔을 때만 견준다 */
const sameTime = (a: When, b: When) => a.y === b.y && (!a.m || !b.m || (a.m === b.m && (!a.d || !b.d || a.d === b.d)));

/** 섞어서 낼 사건들. 해가 서로 다른 것부터, 가까운 때끼리 */
export function pickOrder(events: readonly TimeEvent[], n: number, rand: () => number = Math.random): TimeEvent[] {
  const pool = events.filter((e) => !e.ghost && e.t);
  const years = [...new Set(pool.map((e) => e.y))];
  const one = years.map((y) => {
    const list = pool.filter((e) => e.y === y);
    return list[Math.floor(rand() * list.length)];
  });
  const mix = <T,>(list: T[]) => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  // 이어진 구간에서 뽑아 너무 뻔하지 않게 (구간은 뽑을 수의 두 배쯤)
  const span = Math.min(one.length, n * 2);
  const from = Math.floor(rand() * (one.length - span + 1));
  const picked = mix(one.slice(from, from + span)).slice(0, n);
  if (picked.length < 2) return picked;
  const right = [...picked].sort(byTime);
  // 이미 맞는 차례로 섞이면 앞의 둘을 바꾼다
  if (picked.every((e, i) => e === right[i])) [picked[0], picked[1]] = [picked[1], picked[0]];
  return picked;
}
/** 고른 차례의 자리마다 맞았는지 (같은 때면 어느 쪽이 먼저든 맞다) */
export function checkOrder(chosen: readonly When[]): boolean[] {
  const right = [...chosen].sort(byTime);
  return chosen.map((e, i) => sameTime(e, right[i]));
}

/** 쪽이 바뀌어도 다시 읽지 않게: 이 쪽의 글상자에 든 글이 같은가 */
export const boxesSignature = (p: Page) => (p.boxes ?? []).map((b) => (b.veil ? "" : `${b.id}\u0001${b.text}\u0001${b.x},${b.y},${b.w ?? ""},${b.h ?? ""},${b.layer ?? ""}`)).join("\u0002");
