import { veilLabel } from "./boxAnim";
import { pageAspect, type DocState, type Page, type TextBox } from "./types";

// 베일 형성평가 (v1.1, SPEC 6장 "베일 형성평가"): 문서의 베일을 모아 문제로 바꾼다. 화면·저장소와 무관한 순수 함수만 둔다.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface QuizItem {
  /** 베일(글상자) id */
  id: string;
  pageId: string;
  /** 문서에서 몇 쪽 (1부터, 숨긴 페이지는 세지 않음) */
  pageNo: number;
  /** 베일 자리 (페이지 0~1) */
  rect: Rect;
  color: string;
  label: string;
}

/** 베일이 걷힌 그림을 만들 수 있는 페이지 (웹앱·동영상은 그 화면을 그림으로 꺼낼 수 없다) */
export function canQuiz(page: Page): boolean {
  return page.kind === "pdf" || page.kind === "image" || page.kind === "blank";
}

const rectOf = (b: TextBox): Rect => ({ x: b.x, y: b.y, w: b.w ?? 0.16, h: b.h ?? 0.05 });

/**
 * 읽는 차례로: 세로로 반 넘게 겹치면 같은 줄, 줄 안에서는 왼쪽부터.
 * 두 단으로 나뉜 학습지에서는 왼쪽 단을 다 읽은 뒤 오른쪽 단 (단을 가로지르는 베일이 없고 양쪽에 둘 이상씩 있을 때)
 */
export function readingOrder<T extends { rect: Rect }>(items: readonly T[], aspect: number): T[] {
  const byRow = (list: readonly T[]): T[] => {
    const rest = [...list].sort((a, b) => a.rect.y + a.rect.h / 2 - (b.rect.y + b.rect.h / 2));
    const out: T[] = [];
    while (rest.length) {
      const head = rest[0].rect;
      const row = rest.filter(({ rect: r }) => r === head || Math.min(r.y + r.h, head.y + head.h) - Math.max(r.y, head.y) > 0.5 * Math.min(r.h, head.h));
      out.push(...row.sort((a, b) => a.rect.x - b.rect.x));
      for (const it of row) rest.splice(rest.indexOf(it), 1);
    }
    return out;
  };
  // 가로 페이지(두 쪽 펼침·2단 학습지)만 단을 나눈다. 세로 페이지의 한 줄에 빈칸이 둘 있는 것과 헷갈리지 않게
  if (aspect > 1.15) {
    const left = items.filter(({ rect: r }) => r.x + r.w <= 0.51);
    const right = items.filter(({ rect: r }) => r.x >= 0.49);
    if (left.length >= 2 && right.length >= 2 && left.length + right.length === items.length) return [...byRow(left), ...byRow(right)];
  }
  return byRow(items);
}

/** 문서의 베일들을 문제로 (숨긴 페이지는 뺀다). skipped: 웹앱·동영상 위라 뺀 베일 수 */
export function collectVeils(doc: Pick<DocState, "pages" | "hidden" | "assets">): { items: QuizItem[]; skipped: number } {
  const items: QuizItem[] = [];
  let skipped = 0;
  let no = 0;
  for (const page of doc.pages) {
    if (doc.hidden.includes(page.id)) continue;
    no++;
    const veils = (page.boxes ?? []).filter((b) => b.veil);
    if (!veils.length) continue;
    if (!canQuiz(page)) {
      skipped += veils.length;
      continue;
    }
    const here = veils.map((b): QuizItem => ({ id: b.id, pageId: page.id, pageNo: no, rect: rectOf(b), color: b.veil!.color, label: veilLabel(b) }));
    items.push(...readingOrder(here, pageAspect(page, doc.assets)));
  }
  return { items, skipped };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * 문제에 보여 줄 부분 (페이지 0~1): 베일이 가운데 오게, 화면 비율(가로÷세로) want로.
 * near: 가까이 보기. 세로 페이지는 줄이 끊기지 않게 폭 전체, 가로 페이지는 단 하나쯤
 */
export function quizView(rect: Rect, aspect: number, want: number, near: boolean): Rect {
  const base = aspect < 1.15 ? 1 : 0.62;
  const w = clamp(Math.max(near ? base * 0.55 : base, rect.w * (near ? 1.25 : 1.6)), 0.05, 1);
  // 세로 길이: 화면 비율에 맞추되 베일이 다 들어가고, 페이지보다 길지 않게
  const h = clamp(Math.max((w * aspect) / want, rect.h * 1.5), 0.02, 1);
  return {
    x: clamp(rect.x + rect.w / 2 - w / 2, 0, 1 - w),
    y: clamp(rect.y + rect.h / 2 - h / 2, 0, 1 - h),
    w,
    h,
  };
}

/** b가 a 안에서 차지하는 자리 (0~1, 넘칠 수 있다). 겹치지 않으면 null */
export function rectIn(a: Rect, b: Rect): Rect | null {
  if (b.x >= a.x + a.w || b.y >= a.y + a.h || b.x + b.w <= a.x || b.y + b.h <= a.y) return null;
  return { x: (b.x - a.x) / a.w, y: (b.y - a.y) / a.h, w: b.w / a.w, h: b.h / a.h };
}

/** 섞기 (Fisher–Yates) */
export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ── 지난 결과 (5장 `quiz:<docId>`) ──

export interface QuizRecord {
  at: number;
  total: number;
  wrong: string[];
}

export function readRecord(v: unknown): QuizRecord | null {
  const r = v as Partial<QuizRecord> | null | undefined;
  if (!r || typeof r !== "object" || typeof r.at !== "number" || typeof r.total !== "number" || !Array.isArray(r.wrong)) return null;
  return { at: r.at, total: r.total, wrong: r.wrong.filter((x): x is string => typeof x === "string") };
}

// ── 시험지 (PDF) ──

export interface PaperFigure {
  pageId: string;
  /** 페이지에서 오려 낼 띠 (0~1, 폭 전체 또는 단 하나) */
  view: Rect;
  /** 띠 안의 빈칸들: 문제 번호는 1부터 이어진다 */
  blanks: { no: number; item: QuizItem }[];
}

/**
 * 시험지에 실을 그림들: 베일이 가까이 모여 있으면 한 그림에 번호를 매겨 함께, 멀면 따로.
 * 베일 위아래로 문맥이 보이게 넉넉히 두른다
 */
export function paperFigures(items: readonly QuizItem[], aspectOf: (pageId: string) => number): PaperFigure[] {
  const out: PaperFigure[] = [];
  let no = 1;
  for (const item of items) {
    const aspect = aspectOf(item.pageId);
    // 문맥: 위로 페이지 가로의 14%, 아래로 7% (줄 서너 개)
    const up = 0.14 * aspect;
    const down = 0.07 * aspect;
    const r = item.rect;
    const col = aspect > 1.15 ? (r.x + r.w <= 0.51 ? { x: 0, w: 0.5 } : r.x >= 0.49 ? { x: 0.5, w: 0.5 } : { x: 0, w: 1 }) : { x: 0, w: 1 };
    // 쪽의 맨 위·맨 아래가 가까우면 거기까지 (제목이 잘리지 않게)
    const near = 0.09;
    const y0 = r.y - up < near ? 0 : r.y - up;
    const y1 = r.y + r.h + down > 1 - near / 2 ? 1 : r.y + r.h + down;
    const last = out[out.length - 1];
    if (last && last.pageId === item.pageId && last.view.x === col.x && last.view.w === col.w && y0 <= last.view.y + last.view.h && y1 >= last.view.y) {
      const top = Math.min(last.view.y, y0);
      last.view = { ...col, y: top, h: Math.max(last.view.y + last.view.h, y1) - top };
      last.blanks.push({ no: no++, item });
    } else out.push({ pageId: item.pageId, view: { ...col, y: y0, h: y1 - y0 }, blanks: [{ no: no++, item }] });
  }
  return out;
}
