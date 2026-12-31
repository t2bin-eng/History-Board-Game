import { extOf } from "../doc/importKinds";
import { cleanHtml } from "./cleanHtml";
import { GRID_CSS, gridSheets, type Grid } from "./grid";
import { layOut, printSheets } from "./sheets";
import { el, KOREAN_SANS, openStage } from "./stage";
import { ConvertError, type Converted, type ConvertJob } from "./types";

// 글 파일(.txt·.md)과 표 글(.csv·.tsv) → 쪽 (v0.82)

const MAX_LINES = 20000;

/** 글자 방식: UTF-8이 아니면 한글 윈도우(euc-kr) */
export function decodeText(bytes: ArrayBuffer): string {
  const u = new Uint8Array(bytes);
  if (u[0] === 0xff && u[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (u[0] === 0xfe && u[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

export function parseCsv(text: string, delimiter?: string): string[][] {
  const head = text.slice(0, 4000).split(/\r?\n/)[0];
  const d = delimiter ?? [",", "\t", ";"].map((x) => [x, head.split(x).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === d) row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) rows.push([...row, cell]);
  while (rows.length && rows[rows.length - 1].every((x) => !x.trim())) rows.pop();
  return rows;
}

/** 글자 폭 (한글 1, 영문·숫자 0.55) */
const textWidth = (s: string) => Math.max(...s.split("\n").map((l) => [...l].reduce((n, c) => n + (c.charCodeAt(0) < 0x2000 ? 0.56 : 1), 0)));

export function csvGrid(rows: string[][]): Grid {
  const n = Math.max(1, ...rows.map((r) => r.length));
  const cols = Array.from({ length: n }, (_, c) => {
    const w = rows.slice(0, 400).map((r) => textWidth(r[c] ?? ""));
    return Math.round(Math.min(340, Math.max(44, Math.max(0, ...w) * 14.6 + 18)));
  });
  const numeric = (s: string) => /^-?[\d,]+(?:\.\d+)?%?$/.test(s.trim());
  // 첫 줄이 글자뿐이면 제목 줄
  const header = rows.length > 1 && rows[0].every((x) => x.trim() !== "" && !numeric(x));
  return {
    cols,
    lines: true,
    rows: rows.map((r, y) => ({
      height: 25,
      cells: Array.from({ length: n }, (_, c) => ({
        text: r[c] ?? "",
        clip: true,
        style: `vertical-align:middle;white-space:pre-wrap;overflow-wrap:anywhere;${header && y === 0 ? "font-weight:700;background:#eef3f7;text-align:center;" : numeric(r[c] ?? "") ? "text-align:right;" : ""}`,
      })),
    })),
  };
}

export async function csvToPdf(file: Blob, name: string, job: ConvertJob): Promise<Converted> {
  const text = decodeText(await file.arrayBuffer());
  const rows = parseCsv(text, extOf(name) === "tsv" ? "\t" : undefined).slice(0, MAX_LINES);
  if (!rows.length) throw new ConvertError("빈 파일입니다");
  const stage = await openStage(1600, GRID_CSS);
  try {
    return await printSheets(stage, gridSheets(stage, csvGrid(rows)), GRID_CSS, name, job);
  } finally {
    stage.close();
  }
}

const PAPER = "width:794px;min-height:1123px;padding:68px 72px";
const TEXT_CSS = `
section { box-sizing: border-box; background: #fff; color: #1c1c1e; font: 17px/1.75 ${KOREAN_SANS}; }
article > * { margin: 0; }
p.line { white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4; min-height: 1.75em; }
.code p.line { font: 14px/1.55 "D2Coding","Noto Sans Mono CJK KR",ui-monospace,Consolas,monospace; min-height: 1.55em; }
article > * + * { margin-top: 0; }
.md > * { margin: 0 0 14px; overflow-wrap: anywhere; }
h1,h2,h3,h4,h5,h6 { line-height: 1.35; font-weight: 700; }
.md > h1 { font-size: 30px; margin-bottom: 18px; }
.md > h2 { font-size: 24px; margin-top: 26px; padding-bottom: 6px; border-bottom: 1px solid #dfe4e8; }
.md > h3 { font-size: 20px; margin-top: 20px; }
.md > h4, .md > h5, .md > h6 { font-size: 17px; margin-top: 16px; }
ul, ol { padding-left: 1.5em; }
li { margin: 3px 0; }
li > ul, li > ol { margin: 0; }
li > p { margin: 0 0 6px; }
blockquote { margin-left: 0; padding: 4px 16px; border-left: 4px solid #c3ccd4; color: #4d5963; }
blockquote > p { margin: 4px 0; }
code { font: 0.88em "D2Coding","Noto Sans Mono CJK KR",ui-monospace,Consolas,monospace; background: #f0f3f5; padding: 1px 5px; border-radius: 4px; }
pre { background: #f4f6f8; border-radius: 8px; padding: 12px 16px; white-space: pre-wrap; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; }
td, th { border: 1px solid #c9d1d8; padding: 5px 11px; vertical-align: top; }
th { background: #eef3f7; font-weight: 700; }
hr { border: 0; border-top: 1px solid #cfd6dc; margin: 22px 0; }
img { max-width: 100%; }
a { color: #1a5fb4; }
`;
const CODE = new Set("json xml yaml yml ini py js ts java c h cpp cs css sql r log".split(" "));

export async function textToPdf(file: Blob, name: string, job: ConvertJob): Promise<Converted> {
  const text = decodeText(await file.arrayBuffer()).replace(/^﻿/, "");
  if (!text.trim()) throw new ConvertError("빈 파일입니다");
  return print(name, job, (doc) => {
    const article = el(doc, "article");
    if (CODE.has(extOf(name))) article.className = "code";
    for (const line of text.split(/\r\n|\n|\r|\f/).slice(0, MAX_LINES)) {
      const p = el(doc, "p", "", line);
      p.className = "line";
      article.append(p);
    }
    return article;
  });
}

export async function markdownToPdf(file: Blob, name: string, job: ConvertJob): Promise<Converted> {
  const { marked } = await import("marked");
  // 맨 위의 설정 묶음(--- … ---)은 뺀다
  const text = decodeText(await file.arrayBuffer()).replace(/^﻿/, "").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  if (!text.trim()) throw new ConvertError("빈 파일입니다");
  const html = marked.parse(text, { async: false, gfm: true, breaks: true });
  return print(name, job, (doc) => {
    const article = el(doc, "article");
    article.className = "md";
    article.append(cleanHtml(html, doc));
    return article;
  });
}

async function print(name: string, job: ConvertJob, build: (doc: Document) => HTMLElement): Promise<Converted> {
  const stage = await openStage(900, TEXT_CSS);
  try {
    const section = el(stage.doc, "section", PAPER, build(stage.doc));
    stage.body.append(section);
    return await printSheets(stage, layOut(stage, section), TEXT_CSS, name, job);
  } finally {
    stage.close();
  }
}
