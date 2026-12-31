import type JSZip from "jszip";
import { GRID_CSS, gridSheets, type Grid, type GridCell } from "./grid";
import { formatCode, formatValue } from "./numberFormat";
import { printSheets, type Sheet } from "./sheets";
import { openStage } from "./stage";
import { ConvertError, MAX_PAGES, throwIfAborted, type Converted, type ConvertJob } from "./types";

// 엑셀(.xlsx) → 쪽 (v0.82): 값·숫자와 날짜 서식·폭·합친 칸·글자색·바탕색·테두리·맞춤까지. 그래프·그림·조건부 서식은 그리지 않는다

const MAX_ROWS = 6000;
const MAX_COLS = 200;

const INDEXED =
  "000000FFFFFFFF000000FF000000FFFFFF00FF00FF00FFFF000000FFFFFFFF000000FF000000FFFFFF00FF00FF00FFFF800000008000000080808000800080008080C0C0C08080809999FF993366FFFFCCCCFFFF660066FF80800066CCCCCCFF000080FF00FFFFFF0000FFFF8000808000000080800000FF00CCFFCCFFFFCCFFCCFFFF9999CCFFFF99CCCC99FFFFCC993366FF33CCCC99CC00FFCC00FF9900FF6600666699969696003366339966003300333300993300993366333399333333";
/** theme 번호 → 색 이름 (밝은 색·어두운 색이 서로 바뀐 순서) */
const THEME = ["lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6", "hlink", "folHlink"];

const tags = (e: Element | Document | null | undefined, name: string): Element[] => (e ? [...e.getElementsByTagNameNS("*", name)] : []);
const child = (e: Element | null | undefined, name: string): Element | undefined => (e ? [...e.children].find((c) => c.localName === name) : undefined);
const on = (e: Element | undefined) => !!e && !/^(?:0|false|none)$/.test(e.getAttribute("val") ?? "1");

/** "BC12" → [열, 행] (0부터) */
export function cellAt(ref: string): [number, number] {
  const m = ref.match(/^\$?([A-Z]+)\$?(\d+)$/);
  if (!m) return [0, 0];
  let c = 0;
  for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return [c - 1, +m[2] - 1];
}

/** 밝기 조절 (tint): 밝게는 흰색 쪽, 어둡게는 검정 쪽 */
export function tinted(hex: string, tint: number): string {
  if (!tint) return `#${hex}`;
  const ch = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `#${ch.map((v) => Math.round(tint > 0 ? v + (255 - v) * tint : v * (1 + tint)).toString(16).padStart(2, "0")).join("")}`;
}

interface Look {
  css: string;
  code: string;
  wrap: boolean;
  align: string;
  border: boolean;
  filled: boolean;
}

export async function xlsxToPdf(file: Blob, name: string, job: ConvertJob): Promise<Converted> {
  const { default: Zip } = await import("jszip");
  let zip: JSZip;
  try {
    zip = await Zip.loadAsync(file);
    if (!zip.file("xl/workbook.xml")) throw new Error("workbook 없음");
  } catch {
    throw new ConvertError("엑셀 문서를 읽지 못했습니다 (암호가 걸렸거나 깨진 파일일 수 있습니다). PDF로 저장해 넣어 주세요.");
  }
  const xml = async (path: string): Promise<Document | null> => {
    const text = await zip.file(path)?.async("string");
    return text ? new DOMParser().parseFromString(text, "application/xml") : null;
  };
  const book = (await xml("xl/workbook.xml"))!;
  const rels = new Map(tags(await xml("xl/_rels/workbook.xml.rels"), "Relationship").map((r) => [r.getAttribute("Id"), r.getAttribute("Target") ?? ""]));
  const strings = tags(await xml("xl/sharedStrings.xml"), "si").map(richText);
  const looks = readStyles(await xml("xl/styles.xml"), await xml("xl/theme/theme1.xml"));
  const base1904 = /^(?:1|true)$/.test(tags(book, "workbookPr")[0]?.getAttribute("date1904") ?? "");
  const shown = tags(book, "sheet").filter((s) => !/hidden/i.test(s.getAttribute("state") ?? ""));

  const stage = await openStage(1600, GRID_CSS);
  try {
    const sheets: Sheet[] = [];
    for (const s of shown) {
      throwIfAborted(job.signal);
      if (sheets.length > MAX_PAGES) break;
      const id = [...s.attributes].find((a) => a.localName === "id" && a.name !== "sheetId")?.value ?? "";
      const target = rels.get(id);
      if (!target) continue;
      const doc = await xml(target.startsWith("/") ? target.slice(1) : `xl/${target}`);
      const grid = doc && readSheet(doc, strings, looks, base1904);
      if (!grid) continue;
      if (shown.length > 1) grid.title = s.getAttribute("name") ?? undefined;
      sheets.push(...gridSheets(stage, grid));
    }
    if (!sheets.length) throw new ConvertError("내용이 없는 엑셀 문서입니다");
    return await printSheets(stage, sheets, GRID_CSS, name, job);
  } finally {
    stage.close();
  }
}

/** 글 (서식이 나뉜 조각은 잇고, 읽는 법은 뺀다) */
function richText(si: Element): string {
  return tags(si, "t")
    .filter((t) => t.parentElement?.localName !== "rPh")
    .map((t) => t.textContent ?? "")
    .join("")
    .replace(/_x([\dA-F]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
}

function readStyles(doc: Document | null, theme: Document | null): Look[] {
  const scheme = tags(theme, "clrScheme")[0];
  const themeColors = THEME.map((n) => {
    const c = child(scheme, n)?.firstElementChild;
    return c?.getAttribute("lastClr") ?? c?.getAttribute("val") ?? (n === "lt1" || n === "lt2" ? "FFFFFF" : "000000");
  });
  const color = (e: Element | undefined): string | null => {
    if (!e) return null;
    const tint = Number(e.getAttribute("tint") ?? 0);
    const rgb = e.getAttribute("rgb");
    if (rgb && /^[\da-f]{6,8}$/i.test(rgb)) return tinted(rgb.slice(-6), tint);
    const t = e.getAttribute("theme");
    if (t !== null) return tinted(themeColors[+t] ?? "000000", tint);
    const i = Number(e.getAttribute("indexed") ?? NaN);
    return i >= 0 && i < 64 ? tinted(INDEXED.slice(i * 6, i * 6 + 6), tint) : null;
  };
  const custom = new Map(tags(doc, "numFmt").map((n) => [Number(n.getAttribute("numFmtId")), n.getAttribute("formatCode") ?? "General"]));
  const top = doc?.documentElement;
  const fonts = [...(child(top, "fonts")?.children ?? [])].map((f) => {
    const size = Number(child(f, "sz")?.getAttribute("val") ?? 11);
    const c = color(child(f, "color"));
    const under = on(child(f, "u")) ? " underline" : "";
    const strike = on(child(f, "strike")) ? " line-through" : "";
    return `font-size:${Math.round((size * 96) / 72 * 10) / 10}px;${on(child(f, "b")) ? "font-weight:700;" : ""}${on(child(f, "i")) ? "font-style:italic;" : ""}${under || strike ? `text-decoration:${under}${strike};` : ""}${c && c !== "#000000" ? `color:${c};` : ""}`;
  });
  const fills = [...(child(top, "fills")?.children ?? [])].map((f) => {
    const p = child(f, "patternFill");
    return p && p.getAttribute("patternType") === "solid" ? color(child(p, "fgColor")) : null;
  });
  const LINE: Record<string, string> = { medium: "2px solid", thick: "3px solid", dashed: "1px dashed", dotted: "1px dotted", double: "3px double", mediumDashed: "2px dashed", hair: "1px dotted" };
  const borders = [...(child(top, "borders")?.children ?? [])].map((b) =>
    (["left", "right", "top", "bottom"] as const)
      .map((side) => {
        const s = child(b, side) ?? child(b, side === "left" ? "start" : side === "right" ? "end" : side);
        const style = s?.getAttribute("style");
        return style && style !== "none" ? `border-${side}:${LINE[style] ?? "1px solid"} ${color(child(s, "color")) ?? "#000"};` : "";
      })
      .join(""),
  );
  return [...(child(top, "cellXfs")?.children ?? [])].map((xf) => {
    const a = child(xf, "alignment");
    const h = a?.getAttribute("horizontal") ?? "general";
    const v = a?.getAttribute("vertical");
    const wrap = /^(?:1|true)$/.test(a?.getAttribute("wrapText") ?? "") || h === "justify" || h === "distributed";
    const indent = Number(a?.getAttribute("indent") ?? 0);
    const fill = fills[Number(xf.getAttribute("fillId") ?? 0)] ?? null;
    const border = borders[Number(xf.getAttribute("borderId") ?? 0)] ?? "";
    const align = h === "center" || h === "centerContinuous" || h === "distributed" ? "center" : h === "right" ? "right" : h === "left" || h === "justify" || h === "fill" ? "left" : "";
    const turned = a?.getAttribute("textRotation");
    return {
      css:
        (fonts[Number(xf.getAttribute("fontId") ?? 0)] ?? "") +
        (fill ? `background:${fill};` : "") +
        border +
        (align ? `text-align:${align};` : "") +
        `vertical-align:${v === "top" ? "top" : v === "center" || v === "distributed" || v === "justify" ? "middle" : "bottom"};` +
        (wrap ? "white-space:pre-wrap;overflow-wrap:anywhere;" : "") +
        (indent ? `padding-left:${4 + indent * 9}px;` : "") +
        (turned === "255" ? "writing-mode:vertical-rl;text-orientation:upright;" : ""),
      code: formatCode(Number(xf.getAttribute("numFmtId") ?? 0), custom),
      wrap,
      align,
      border: !!border,
      filled: !!fill,
    };
  });
}

export function readSheet(doc: Document, strings: string[], looks: Look[], base1904: boolean): Grid | null {
  interface Raw {
    text: string;
    look?: Look;
    number: boolean;
  }
  const rows: { height?: number; hidden: boolean; cells: Map<number, Raw> }[] = [];
  let lastRow = -1;
  let lastCol = -1;
  let edgeRow = -1;
  let edgeCol = -1;
  let r = -1;
  for (const row of tags(tags(doc, "sheetData")[0], "row")) {
    r = row.hasAttribute("r") ? Number(row.getAttribute("r")) - 1 : r + 1;
    if (r >= MAX_ROWS) break;
    const ht = Number(row.getAttribute("ht") ?? 0);
    const cells = new Map<number, Raw>();
    let c = -1;
    for (const cell of row.children) {
      if (cell.localName !== "c") continue;
      c = cell.hasAttribute("r") ? cellAt(cell.getAttribute("r")!)[0] : c + 1;
      if (c >= MAX_COLS) break;
      const look = looks[Number(cell.getAttribute("s") ?? 0)];
      const t = cell.getAttribute("t") ?? "n";
      const v = child(cell, "v")?.textContent ?? "";
      let text = "";
      let number = false;
      if (t === "s") text = strings[Number(v)] ?? "";
      else if (t === "inlineStr") text = richText(child(cell, "is") ?? cell);
      else if (t === "b") text = v === "1" ? "TRUE" : "FALSE";
      else if (t === "n" && v !== "") {
        number = true;
        text = formatValue(Number(v), look?.code ?? "General", base1904);
      } else text = v;
      cells.set(c, { text, look, number });
      if (text !== "") {
        lastRow = Math.max(lastRow, r);
        lastCol = Math.max(lastCol, c);
      }
      if (look?.border || look?.filled) {
        edgeRow = Math.max(edgeRow, r);
        edgeCol = Math.max(edgeCol, c);
      }
    }
    rows[r] = { height: ht ? (ht * 96) / 72 : undefined, hidden: /^(?:1|true)$/.test(row.getAttribute("hidden") ?? ""), cells };
  }
  const merges = tags(doc, "mergeCell").map((m) => {
    const [a, b = a] = (m.getAttribute("ref") ?? "A1").split(":");
    return [...cellAt(a), ...cellAt(b)] as [number, number, number, number];
  });
  if (lastRow < 0 && edgeRow < 0) return null;
  // 빈 양식(테두리만 있는 칸)도 보이게, 다만 끝없이 이어지는 빈 서식은 자른다
  lastRow = Math.max(lastRow, Math.min(edgeRow, Math.max(lastRow, 0) + 60));
  lastCol = Math.max(lastCol, Math.min(edgeCol, Math.max(lastCol, 0) + 20));
  for (const [c0, r0, c1, r1] of merges) if (r0 <= lastRow && c0 <= lastCol) (lastRow = Math.max(lastRow, Math.min(r1, MAX_ROWS))), (lastCol = Math.max(lastCol, Math.min(c1, MAX_COLS)));

  // 열 폭 (글자 수 → px), 숨긴 행·열은 뺀다
  const fmt = tags(doc, "sheetFormatPr")[0];
  const base = Number(fmt?.getAttribute("defaultColWidth") ?? 8.43);
  const width = new Array<number>(lastCol + 1).fill(Math.round(base * 7 + 5));
  const hiddenCol = new Set<number>();
  for (const col of tags(tags(doc, "cols")[0], "col")) {
    const [a, b] = [Number(col.getAttribute("min")) - 1, Number(col.getAttribute("max")) - 1];
    for (let c = a; c <= Math.min(b, lastCol); c++) {
      if (/^(?:1|true)$/.test(col.getAttribute("hidden") ?? "")) hiddenCol.add(c);
      else if (col.hasAttribute("width")) width[c] = Math.max(8, Math.round(Number(col.getAttribute("width")) * 7 + 5));
    }
  }
  const defaultHeight = (Number(fmt?.getAttribute("defaultRowHeight") ?? 15) * 96) / 72;
  const keepCols = width.map((_, c) => c).filter((c) => !hiddenCol.has(c));
  const keepRows: number[] = [];
  for (let i = 0; i <= lastRow; i++) if (!rows[i]?.hidden) keepRows.push(i);

  const covered = new Map<string, [number, number, number, number]>();
  for (const m of merges) for (let y = m[1]; y <= Math.min(m[3], lastRow); y++) for (let x = m[0]; x <= Math.min(m[2], lastCol); x++) covered.set(`${x},${y}`, m);

  const empty = (x: number, y: number) => !rows[y]?.cells.get(x)?.text && !covered.has(`${x},${y}`);
  const out: Grid["rows"] = keepRows.map((y) => ({
    height: rows[y]?.height ?? defaultHeight,
    cells: keepCols.map((x, i): GridCell | null | undefined => {
      const m = covered.get(`${x},${y}`);
      const first = m && keepCols.find((c) => c >= m[0]) === x && keepRows.find((k) => k >= m[1]) === y;
      if (m && !first) return undefined;
      const raw = m ? rows[m[1]]?.cells.get(m[0]) : rows[y]?.cells.get(x);
      if (!raw && !m) return null;
      const look = raw?.look;
      const align = look?.align || (raw?.number ? "right" : "");
      let css = look?.css ?? "";
      if (raw?.number && !look?.align) css += "text-align:right;";
      if (m) {
        // 합친 칸의 오른쪽·아래 테두리는 끝 칸에 적혀 있다
        const end = rows[Math.min(m[3], lastRow)]?.cells.get(Math.min(m[2], lastCol))?.look?.css ?? "";
        css += [...end.matchAll(/border-(?:right|bottom):[^;]+;/g)].map((b) => b[0]).join("");
      }
      const next = keepCols[i + 1];
      const spill = !m && !look?.wrap && !raw?.number && align !== "center" && align !== "right" && (next === undefined || empty(next, y));
      return {
        text: raw?.text ?? "",
        style: css,
        clip: !spill,
        ...(m ? { colSpan: keepCols.filter((c) => c >= m[0] && c <= m[2]).length, rowSpan: keepRows.filter((k) => k >= m[1] && k <= m[3]).length } : {}),
      };
    }),
  }));
  // 숫자·날짜가 폭을 넘으면(엑셀은 ####) 다 보이게 넓힌다
  for (const row of rows)
    row?.cells.forEach((raw, c) => {
      if (!raw.number || c > lastCol || covered.has(`${c},${rows.indexOf(row)}`)) return;
      const size = Number(raw.look?.css.match(/font-size:([\d.]+)/)?.[1] ?? 14.6);
      width[c] = Math.max(width[c], Math.ceil(raw.text.length * size * 0.58 + 10));
    });
  const lines = !/^(?:0|false)$/.test(tags(doc, "sheetView")[0]?.getAttribute("showGridLines") ?? "1");
  return { cols: keepCols.map((c) => width[c]), rows: out, lines };
}
