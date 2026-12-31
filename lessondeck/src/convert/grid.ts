import { layOut, type Sheet } from "./sheets";
import { el, KOREAN_SANS, type Stage } from "./stage";

// 표(엑셀·CSV)를 종이에 놓기 (v0.82): 폭에 맞춰 세로·가로 종이를 고르고, 넓으면 줄이고, 그래도 넓으면 열을 나눈다

export interface GridCell {
  text: string;
  /** 칸 모양 (안전한 CSS 조각) */
  style?: string;
  /** 넘친 글을 옆의 빈칸으로 흘리지 않고 자른다 */
  clip?: boolean;
  colSpan?: number;
  rowSpan?: number;
}

export interface Grid {
  title?: string;
  /** 열 폭 (px) */
  cols: number[];
  /** 칸이 없으면 null (합친 칸에 덮인 곳은 undefined) */
  rows: { height?: number; cells: (GridCell | null | undefined)[] }[];
  lines: boolean;
}

const A4 = { short: 794, long: 1123 };
const MARGIN = 44;
/** 이보다 작게 줄이지 않고, 작은 표는 이만큼까지 키운다 */
const MIN_SCALE = 0.55;
const MAX_SCALE = 1.35;
const CHUNK = 30;

export const GRID_CSS = `
section { box-sizing: border-box; background: #fff; color: #111; font: 14.6px/1.35 ${KOREAN_SANS}; }
table { border-collapse: collapse; table-layout: fixed; margin: 0; }
td { box-sizing: border-box; padding: 1px 4px; vertical-align: bottom; overflow: hidden; white-space: pre; border: 0 solid #000; }
td.over { overflow: visible; }
.lines td { border: 1px solid #d5d9dd; }
h2 { margin: 0 0 10px; font-size: 18px; font-weight: 700; color: #234; }
`;

/** 열을 종이 폭에 맞춰 묶는다. 합친 칸은 갈라질 수 있다 */
export function groupColumns(cols: number[], room: number): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  let sum = 0;
  cols.forEach((w, i) => {
    if (i > from && sum + w > room) {
      out.push([from, i]);
      from = i;
      sum = 0;
    }
    sum += w;
  });
  out.push([from, cols.length]);
  return out;
}

/** 합친 칸이 걸치지 않는 행에서 표를 나눈다 (쪽마다 긴 표를 통째로 옮기지 않게) */
export function rowChunks(rows: Grid["rows"], size = CHUNK): [number, number][] {
  const out: [number, number][] = [];
  let from = 0;
  let busy = 0;
  rows.forEach((r, i) => {
    if (i - from >= size && i >= busy) {
      out.push([from, i]);
      from = i;
    }
    for (const c of r.cells) if (c?.rowSpan && c.rowSpan > 1) busy = Math.max(busy, i + c.rowSpan);
  });
  if (from < rows.length) out.push([from, rows.length]);
  return out;
}

export function gridSheets(stage: Stage, grid: Grid): Sheet[] {
  const { doc } = stage;
  const total = grid.cols.reduce((a, b) => a + b, 0);
  const portrait = total <= (A4.short - MARGIN * 2) / 0.85;
  const paper = portrait ? { width: A4.short, height: A4.long } : { width: A4.long, height: A4.short };
  const room = paper.width - MARGIN * 2;
  const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, room / total));
  const width = paper.width / scale;
  const sheets: Sheet[] = [];
  for (const [a, b] of groupColumns(grid.cols, room / scale + 1)) {
    const article = el(doc, "article");
    if (grid.title && a === 0) article.append(el(doc, "h2", `font-size:${18 / scale}px;margin-bottom:${10 / scale}px`, grid.title));
    const span = grid.cols.slice(a, b).reduce((x, y) => x + y, 0);
    rowChunks(grid.rows).forEach(([r0, r1], n) => {
      const table = el(doc, "table", `width:${span}px${n ? ";margin-top:-1px" : ""}`);
      if (grid.lines) table.className = "lines";
      table.append(el(doc, "colgroup", "", ...grid.cols.slice(a, b).map((w) => el(doc, "col", `width:${w}px`))));
      const tbody = el(doc, "tbody");
      for (let r = r0; r < r1; r++) tbody.append(rowOf(doc, grid.rows[r], a, b));
      table.append(tbody);
      article.append(table);
    });
    const section = el(doc, "section", `width:${width}px;min-height:${paper.height / scale}px;padding:${MARGIN / scale}px`, article);
    stage.body.append(section);
    sheets.push(...layOut(stage, section, 1, paper));
  }
  return sheets;
}

function rowOf(doc: Document, row: Grid["rows"][number], a: number, b: number): HTMLElement {
  const tr = el(doc, "tr", row.height ? `height:${row.height}px` : "height:20px");
  for (let c = a; c < b; c++) {
    const cell = row.cells[c];
    if (cell === undefined) {
      // 왼쪽에서 합친 칸이 앞 종이에 있으면 자리를 채운다
      if (c === a && coveredFromLeft(row, a)) tr.append(el(doc, "td"));
      continue;
    }
    const td = el(doc, "td", cell?.style ?? "") as HTMLTableCellElement;
    if (cell) {
      td.textContent = cell.text;
      if (!cell.clip) td.className = "over";
      if (cell.colSpan && cell.colSpan > 1) td.colSpan = Math.min(cell.colSpan, b - c);
      if (cell.rowSpan && cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
    }
    tr.append(td);
  }
  return tr;
}

function coveredFromLeft(row: Grid["rows"][number], at: number): boolean {
  for (let c = at - 1; c >= 0; c--) {
    const cell = row.cells[c];
    if (cell) return (cell.colSpan ?? 1) > at - c;
    if (cell === null) return false;
  }
  return false;
}
