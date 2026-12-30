import { cleanClassName, cleanClassNote, CLASSES_PER_DOC, MEMO_MAX, type ClassProgress, type DocInfo, type Library } from "./folders";

// 문서 정보 (v0.81, SPEC 5장 info · 6장 "문서 정보"): 짧은 메모와 학반별 진도. 순수 계산만 둔다

/** 창에서 고치는 한 줄 */
export interface ClassRow {
  name: string;
  /** 어디까지 했는지: 페이지 id */
  page?: string;
  note: string;
  at?: number;
}

export interface InfoDraft {
  memo: string;
  rows: ClassRow[];
}

/** 저장된 정보 → 보이는 모습 (뺀 학반 빼고, 적은 순서대로) */
export function infoOf(lib: Library, docId: string): InfoDraft {
  const info = lib.info?.[docId];
  const rows = Object.entries(info?.classes ?? {})
    .filter(([, c]) => !c.deleted)
    .sort(([an, a], [bn, b]) => a.order - b.order || an.localeCompare(bn, "ko", { numeric: true }))
    .map(([name, c]): ClassRow => ({ name, note: c.note ?? "", ...(c.page ? { page: c.page } : {}), ...(c.at ? { at: c.at } : {}) }));
  return { memo: info?.memo?.text ?? "", rows };
}

export const hasInfo = (d: InfoDraft) => !!d.memo.trim() || d.rows.length > 0;

/** 고친 것을 저장된 정보에: 바뀐 메모·학반만 updatedAt을 새로. 바뀐 것이 없으면 null */
export function applyInfo(prev: DocInfo | undefined, draft: InfoDraft, now: number): DocInfo | null {
  const next: DocInfo = { ...(prev?.memo ? { memo: prev.memo } : {}), classes: { ...prev?.classes } };
  let changed = false;
  const memo = [...draft.memo.trim()].slice(0, MEMO_MAX).join("");
  if (memo !== (prev?.memo?.text ?? "")) {
    next.memo = { text: memo, updatedAt: now };
    changed = true;
  }
  const seen = new Set<string>();
  for (const r of draft.rows) {
    const name = cleanClassName(r.name);
    if (!name || seen.has(name) || seen.size >= CLASSES_PER_DOC) continue;
    const order = seen.size;
    seen.add(name);
    const old = prev?.classes[name];
    const live = old && !old.deleted ? old : undefined;
    const note = cleanClassNote(r.note);
    const moved = !live ? !!(r.page || note) : (live.page ?? "") !== (r.page ?? "") || (live.note ?? "") !== note;
    if (live && !moved && live.order === order) continue;
    // 이름만 바꾼 줄은 적은 때를 그대로 (r.at), 쪽·내용을 바꾸면 지금
    const at = !live && moved ? (r.at ?? now) : moved ? now : live?.at;
    const c: ClassProgress = { ...(r.page ? { page: r.page } : {}), ...(note ? { note } : {}), ...(at ? { at } : {}), order, updatedAt: now };
    next.classes[name] = c;
    changed = true;
  }
  for (const [name, c] of Object.entries(prev?.classes ?? {})) {
    if (seen.has(name) || c.deleted) continue;
    next.classes[name] = { deleted: true, order: c.order, updatedAt: now };
    changed = true;
  }
  return changed ? next : null;
}

/** 복제한 문서에: 메모와 학반 이름만 */
export function copiedInfo(prev: DocInfo | undefined, now: number): DocInfo | undefined {
  if (!prev) return undefined;
  const classes: DocInfo["classes"] = {};
  for (const [name, c] of Object.entries(prev.classes)) if (!c.deleted) classes[name] = { order: c.order, updatedAt: now };
  const memo = prev.memo?.text ? { text: prev.memo.text, updatedAt: now } : undefined;
  return memo || Object.keys(classes).length ? { ...(memo ? { memo } : {}), classes } : undefined;
}

/** 다른 문서에서 쓰는 학반 이름 (많이 쓴 것부터, 같으면 이름 순) — 이미 있는 것은 빼고 */
export function knownClasses(lib: Library, docIds: Iterable<string>, except: readonly string[] = []): string[] {
  const n = new Map<string, number>();
  for (const id of docIds) for (const [name, c] of Object.entries(lib.info?.[id]?.classes ?? {})) if (!c.deleted) n.set(name, (n.get(name) ?? 0) + 1);
  const skip = new Set(except.map(cleanClassName));
  return [...n]
    .filter(([name]) => !skip.has(name))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko", { numeric: true }))
    .map(([name]) => name);
}

/** 번호가 있는 쪽들 (숨긴 쪽은 번호가 없다 — 페이지 바와 같게) */
export function numberedPages(manifest: { pages: readonly { id: string }[]; hidden?: readonly string[] }): string[] {
  const hidden = new Set(manifest.hidden ?? []);
  return manifest.pages.flatMap((p) => (hidden.has(p.id) ? [] : [p.id]));
}

/** 쪽 번호 (1~). 지우거나 숨긴 쪽이면 undefined */
export function pageNumber(pages: readonly string[], pageId: string | undefined): number | undefined {
  const i = pageId ? pages.indexOf(pageId) : -1;
  return i < 0 ? undefined : i + 1;
}

/** 한 줄 요약: "2-3 12쪽 · 2-4 임진왜란 배경까지". 진도를 적지 않은 학반은 빼고 */
export function progressLine(rows: readonly ClassRow[], pages: readonly string[]): string {
  return rows
    .map((r) => {
      const n = pageNumber(pages, r.page);
      const what = n ? `${n}쪽` : r.note;
      return what ? `${r.name} ${what}` : "";
    })
    .filter(Boolean)
    .join(" · ");
}

/** 일정 제목에 든 학반의 진도 (제목 "2-3 동아시아사" ↔ 학반 "2-3"). 숫자가 이어진 다른 반(12-3)은 아니다 */
export function rowForTitle(rows: readonly ClassRow[], title: string): ClassRow | undefined {
  const flat = title.replace(/\s+/g, "");
  return [...rows]
    .sort((a, b) => b.name.length - a.name.length)
    .find((r) => {
      const name = r.name.replace(/\s+/g, "");
      const i = flat.indexOf(name);
      return i >= 0 && !(/\d/.test(name[0]) && /\d/.test(flat[i - 1] ?? "")) && !(/\d$/.test(name) && /\d/.test(flat[i + name.length] ?? ""));
    });
}
