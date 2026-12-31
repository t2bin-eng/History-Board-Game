// 엑셀 칸 값 → 보이는 글자 (v0.82): 자주 쓰는 숫자·날짜 서식만

const BUILT_IN: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  5: "₩#,##0;-₩#,##0",
  6: "₩#,##0;-₩#,##0",
  7: "₩#,##0.00;-₩#,##0.00",
  8: "₩#,##0.00;-₩#,##0.00",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  14: "yyyy-mm-dd",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "yyyy-mm-dd h:mm",
  31: 'yyyy"년" m"월" d"일"',
  32: 'h"시" mm"분"',
  33: 'h"시" mm"분" ss"초"',
  37: "#,##0;-#,##0",
  38: "#,##0;-#,##0",
  39: "#,##0.00;-#,##0.00",
  40: "#,##0.00;-#,##0.00",
  41: "#,##0;-#,##0;-",
  42: "₩#,##0;-₩#,##0;-",
  43: "#,##0.00;-#,##0.00;-",
  44: "₩#,##0.00;-₩#,##0.00;-",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mm:ss.0",
  49: "@",
  57: 'm"월" d"일"',
};

export function formatCode(id: number, custom: Map<number, string>): string {
  return custom.get(id) ?? BUILT_IN[id] ?? "General";
}

function general(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return String(+v.toPrecision(10));
}

/** 서식을 낱말로: 따옴표 글자·역슬래시 글자·빈칸(_x)·채움(*x) */
function tokens(code: string): { text: string; literal: boolean }[] {
  const out: { text: string; literal: boolean }[] = [];
  for (const m of code.matchAll(/"([^"]*)"|\\(.)|_(.)|\*.|\[[^\]]*\]|AM\/PM|오전\/오후|General|G\/표준|yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|aaaa|aaa|hh|h|ss|s|./gi)) {
    if (m[1] !== undefined) out.push({ text: m[1], literal: true });
    else if (m[2] !== undefined) out.push({ text: m[2], literal: true });
    else if (m[3] !== undefined) out.push({ text: " ", literal: true });
    else if (m[0][0] === "*") continue;
    else out.push({ text: m[0], literal: false });
  }
  return out;
}

const DAYS = "일월화수목금토";

/** 엑셀 날짜(1899-12-30부터 센 날수) */
function dateText(v: number, toks: { text: string; literal: boolean }[], base1904: boolean): string {
  const total = Math.round((v + (base1904 ? 1462 : 0)) * 86400);
  const d = new Date(Date.UTC(1899, 11, 30) + total * 1000);
  const half = toks.some((t) => !t.literal && /AM\/PM|오전/i.test(t.text));
  const h24 = d.getUTCHours();
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return toks
    .map((t, i) => {
      if (t.literal) return t.text;
      const k = t.text.toLowerCase();
      // m은 시 다음이나 초 앞이면 분, 아니면 월
      if (/^m+$/.test(k)) {
        const near = (dir: 1 | -1) => {
          for (let j = i + dir; j >= 0 && j < toks.length; j += dir) if (!toks[j].literal && /^[ymdhsa[]/i.test(toks[j].text)) return toks[j].text.toLowerCase();
          return "";
        };
        if (/^\[?h/.test(near(-1)) || near(1).startsWith("s")) return k.length > 1 ? pad(d.getUTCMinutes()) : String(d.getUTCMinutes());
        const mon = d.getUTCMonth() + 1;
        return k.length >= 3 ? `${mon}월` : k.length === 2 ? pad(mon) : String(mon);
      }
      switch (k) {
        case "yyyy":
          return String(d.getUTCFullYear());
        case "yy":
          return pad(d.getUTCFullYear() % 100);
        case "dd":
          return pad(d.getUTCDate());
        case "d":
          return String(d.getUTCDate());
        case "ddd":
        case "aaa":
          return DAYS[d.getUTCDay()];
        case "dddd":
        case "aaaa":
          return `${DAYS[d.getUTCDay()]}요일`;
        case "hh":
          return pad(half ? h24 % 12 || 12 : h24);
        case "h":
          return String(half ? h24 % 12 || 12 : h24);
        case "[h]":
        case "[hh]":
          return String(Math.floor(total / 3600));
        case "ss":
          return pad(d.getUTCSeconds());
        case "s":
          return String(d.getUTCSeconds());
        case "am/pm":
        case "오전/오후":
          return h24 < 12 ? "오전" : "오후";
        default:
          return k.startsWith("[") ? "" : t.text;
      }
    })
    .join("");
}

export function formatValue(v: number, code: string, base1904 = false): string {
  if (!Number.isFinite(v)) return String(v);
  if (/^(?:General|G\/표준)$/i.test(code.trim())) return general(v);
  const parts = code.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/);
  let part = parts[0];
  let n = v;
  if (v < 0 && parts.length > 1) {
    part = parts[1];
    n = -v;
  } else if (v === 0 && parts.length > 2) part = parts[2];
  const toks = tokens(part);
  const plain = toks.filter((t) => !t.literal && (!t.text.startsWith("[") || /^\[h/i.test(t.text)));
  if (!plain.some((t) => /[0#?]/.test(t.text)) && plain.some((t) => /^(?:y|m|d|a{3}|h|s|\[h)/i.test(t.text))) return dateText(v, toks, base1904);
  if (plain.some((t) => /^(?:General|G\/표준)$/i.test(t.text))) return toks.map((t) => (t.literal ? t.text : /^(?:General|G)/i.test(t.text) ? general(n) : t.text.startsWith("[") ? "" : t.text)).join("");
  if (part.includes("@")) return toks.map((t) => (!t.literal && t.text === "@" ? general(n) : t.text)).join("");
  const pattern = plain.map((t) => t.text).join("");
  if (!/[0#?]/.test(pattern)) return toks.map((t) => (t.literal ? t.text : t.text.startsWith("[") ? "" : t.text)).join("");
  if (/e[+-]/i.test(pattern)) return n.toExponential((pattern.match(/\.([0#]+)/)?.[1] ?? "").length).toUpperCase().replace(/E([+-])(\d)$/, "E$10$2");
  if (pattern.includes("%")) n *= 100;
  const digits = pattern.match(/[0#?,]*[0#?](?:,+(?![0#?]))?(?:\.[0#?]*)?|\.[0#?]+/)?.[0] ?? "0";
  n /= 1000 ** (digits.match(/,+(?=\.|$)/)?.[0].length ?? 0);
  const [int, frac = ""] = digits.split(".");
  const must = (frac.match(/0/g) ?? []).length;
  let text = Math.abs(n).toFixed(Math.min(20, frac.length));
  if (frac.length > must) text = text.replace(new RegExp(`0{1,${frac.length - must}}$`), "").replace(/\.$/, "");
  let [whole, rest] = text.split(".") as [string, string | undefined];
  whole = whole.padStart((int.match(/0/g) ?? []).length, "0");
  if (whole === "0" && !int.includes("0")) whole = "";
  if (/[0#?],+[0#?]/.test(int)) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const shown = (n < 0 && Number(text) !== 0 ? "-" : "") + whole + (rest ? `.${rest}` : "");
  let used = false;
  return toks
    .map((t) => {
      if (t.literal) return t.text;
      if (t.text.startsWith("[")) return t.text.match(/^\[\$([^-\]]*)/)?.[1] ?? "";
      if (/^[0#?,.]$/.test(t.text)) {
        if (used) return "";
        used = true;
        return shown;
      }
      return t.text;
    })
    .join("");
}
