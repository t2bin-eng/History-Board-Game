import { parseBook, type Book } from "../doc/book";
import { parseWord, wordKey, type Words } from "../doc/words";
// 폴더 정리 (SPEC 5장 "폴더"). 저장·동기화와 무관한 순수 계산만 둔다.
// 폴더·배치 하나하나에 updatedAt을 두고, 기기 사이에서는 하나씩 더 최근 것을 고르는 식으로 합친다.

export interface Folder {
  id: string;
  name: string;
  /** 윗 폴더 (null = 맨 위 "내 문서") */
  parentId: string | null;
  /** 폴더 아이콘 색 (없으면 기본색) */
  color?: string;
  createdAt: number;
  /** 이름·색·위치·삭제가 바뀐 시각 (기기 사이 합치기 기준) */
  updatedAt: number;
  /** 지운 폴더. 다른 기기에 "지웠음"을 전하려고 남긴다 */
  deleted?: boolean;
}

/** 문서가 든 폴더 */
export interface Placement {
  folderId: string | null;
  updatedAt: number;
}

/** 문서 카드 표지 (v0.21): "auto" · "#rrggbb" · "page"(썸네일 그림을 통째로). page: 표지 아래 꽂을 페이지 id (v0.22) */
export interface CoverChoice {
  cover: string;
  page?: string;
  updatedAt: number;
}

/** 즐겨찾기 고정 (v0.60). 풀면 on: false로 남겨 합친다 */
export interface Pin {
  on: boolean;
  updatedAt: number;
}

/** 휴지통 (v0.60): at = 지운 시각, null = 되살림 */
export interface TrashMark {
  at: number | null;
  updatedAt: number;
}

/** 수업 시간표 한 칸 (v0.60): 키 "<요일 1~5>-<교시 1~>" */
export interface TimetableSlot {
  label?: string;
  target?: { type: "doc" | "folder"; id: string };
  updatedAt: number;
}

export interface Period {
  /** "HH:MM" (24시간) */
  start: string;
  end: string;
}

export interface Timetable {
  periods: { list: Period[]; updatedAt: number };
  slots: Record<string, TimetableSlot>;
}

/** 문서 태그 (v0.70): 목록을 통째로 바꾸고 문서마다 updatedAt이 큰 쪽으로 합친다. 모두 떼면 list: [] */
export interface TagMark {
  list: string[];
  updatedAt: number;
}

/** 학반 하나의 진도 (v0.81) */
export interface ClassProgress {
  /** 어디까지 했는지: 페이지 id */
  page?: string;
  note?: string;
  /** 진도를 마지막으로 적은 때 */
  at?: number;
  order: number;
  updatedAt: number;
  /** 뺀 학반 */
  deleted?: boolean;
}

/** 문서 정보 (v0.81): 짧은 메모와 학반별 진도. 메모·학반마다 따로 합친다 */
export interface DocInfo {
  memo?: { text: string; updatedAt: number };
  classes: Record<string, ClassProgress>;
}

/** 캘린더 일정 제목에 연결한 문서·폴더 (v0.81) */
export interface EventLink {
  target?: { type: "doc" | "folder"; id: string };
  updatedAt: number;
}

export interface Library {
  version: 1;
  folders: Record<string, Folder>;
  placements: Record<string, Placement>;
  covers: Record<string, CoverChoice>;
  /** v0.60 */
  pins: Record<string, Pin>;
  trash: Record<string, TrashMark>;
  timetable?: Timetable;
  /** v0.70 (없으면 빈 것 — 0.69까지 만든 정리) */
  tags?: Record<string, TagMark>;
  /** v0.81 (없으면 빈 것) */
  info?: Record<string, DocInfo>;
  events?: Record<string, EventLink>;
  /** 단권화 노트 v1.5 (없으면 빈 것) */
  books?: Record<string, Book>;
  /** 영어 단어장 v1.12 (없으면 빈 것). 키는 다듬은 낱말 */
  words?: Words;
}

/** 시간표 기본 교시 (v0.60, SPEC 5장) */
export const DEFAULT_PERIODS: Period[] = [
  { start: "09:00", end: "09:50" },
  { start: "10:00", end: "10:50" },
  { start: "11:00", end: "11:50" },
  { start: "12:00", end: "12:50" },
  { start: "13:50", end: "14:40" },
  { start: "14:50", end: "15:40" },
  { start: "15:50", end: "16:40" },
];
export const MAX_PERIODS = 10;
export const SLOT_LABEL_MAX = 40;
/** 휴지통에 두는 기간 */
export const TRASH_DAYS = 30;
/** 태그 이름 길이 · 문서 하나의 태그 수 (v0.70) */
export const TAG_MAX_LEN = 20;
export const TAGS_PER_DOC = 10;

/** 태그 이름 다듬기: 앞뒤 빈칸·맨 앞 #을 떼고 사이 빈칸은 하나로, 20자까지. 남는 것이 없으면 "" */
export function cleanTag(raw: string): string {
  return [...raw.replace(/^[\s#]+/, "").replace(/\s+/g, " ").trim()].slice(0, TAG_MAX_LEN).join("").trim();
}

/** 태그 목록 다듬기: 이름마다 cleanTag, 빈 것·같은 것 빼고(처음 것), 10개까지 */
export function cleanTags(raw: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const t of raw) {
    if (typeof t !== "string") continue;
    const c = cleanTag(t);
    if (c && !out.includes(c)) out.push(c);
    if (out.length >= TAGS_PER_DOC) break;
  }
  return out;
}

/** 문서 정보 (v0.81) */
export const MEMO_MAX = 1000;
export const CLASS_NAME_MAX = 12;
export const CLASS_NOTE_MAX = 80;
export const CLASSES_PER_DOC = 30;
export const EVENT_TITLE_MAX = 80;

const oneLine = (raw: string, max: number) => [...raw.replace(/\s+/g, " ").trim()].slice(0, max).join("").trim();
export const cleanClassName = (raw: string) => oneLine(raw, CLASS_NAME_MAX);
export const cleanClassNote = (raw: string) => oneLine(raw, CLASS_NOTE_MAX);
/** 일정 제목 → 연결을 찾는 키 */
export const eventKey = (title: string) => oneLine(title, EVENT_TITLE_MAX);

export const FOLDER_COLORS = ["#4dabf7", "#ff6b6b", "#ffa94d", "#ffd43b", "#69db7c", "#38d9a9", "#b197fc", "#f783ac"];
export const DEFAULT_FOLDER_COLOR = "#8fa3b8";

export function emptyLibrary(): Library {
  return { version: 1, folders: {}, placements: {}, covers: {}, pins: {}, trash: {}, tags: {} };
}

/** 드라이브·저장소에서 읽은 값을 믿을 수 있는 모양으로 */
export function parseLibrary(raw: unknown): Library {
  const lib = emptyLibrary();
  if (!raw || typeof raw !== "object") return lib;
  const r = raw as {
    folders?: Record<string, Partial<Folder>>;
    placements?: Record<string, Partial<Placement>>;
    covers?: Record<string, Partial<CoverChoice>>;
    pins?: Record<string, Partial<Pin>>;
    trash?: Record<string, Partial<TrashMark>>;
    timetable?: unknown;
    tags?: Record<string, Partial<TagMark>>;
    info?: Record<string, unknown>;
    events?: Record<string, unknown>;
    books?: Record<string, unknown>;
    words?: Record<string, unknown>;
  };
  for (const [id, f] of Object.entries(r.folders ?? {})) {
    if (!f || typeof f.name !== "string") continue;
    lib.folders[id] = {
      id,
      name: f.name,
      parentId: typeof f.parentId === "string" ? f.parentId : null,
      ...(typeof f.color === "string" ? { color: f.color } : {}),
      createdAt: Number(f.createdAt) || 0,
      updatedAt: Number(f.updatedAt) || 0,
      ...(f.deleted ? { deleted: true } : {}),
    };
  }
  for (const [docId, p] of Object.entries(r.placements ?? {})) {
    if (!p) continue;
    lib.placements[docId] = { folderId: typeof p.folderId === "string" ? p.folderId : null, updatedAt: Number(p.updatedAt) || 0 };
  }
  for (const [docId, c] of Object.entries(r.covers ?? {})) {
    if (!c || typeof c.cover !== "string" || !isCoverValue(c.cover)) continue;
    lib.covers[docId] = { cover: c.cover, ...(typeof c.page === "string" && c.page ? { page: c.page } : {}), updatedAt: Number(c.updatedAt) || 0 };
  }
  for (const [docId, p] of Object.entries(r.pins ?? {})) {
    if (!p || typeof p !== "object") continue;
    lib.pins[docId] = { on: p.on === true, updatedAt: Number(p.updatedAt) || 0 };
  }
  for (const [docId, t] of Object.entries(r.trash ?? {})) {
    if (!t || typeof t !== "object") continue;
    const at = typeof t.at === "number" && Number.isFinite(t.at) ? t.at : null;
    lib.trash[docId] = { at, updatedAt: Number(t.updatedAt) || 0 };
  }
  const tt = parseTimetable(r.timetable);
  if (tt) lib.timetable = tt;
  for (const [docId, t] of Object.entries(r.tags ?? {})) {
    if (!t || typeof t !== "object" || !Array.isArray(t.list)) continue;
    lib.tags![docId] = { list: cleanTags(t.list), updatedAt: Number(t.updatedAt) || 0 };
  }
  for (const [docId, v] of Object.entries(r.info ?? {})) {
    const info = parseDocInfo(v);
    if (info) (lib.info ??= {})[docId] = info;
  }
  for (const [title, v] of Object.entries(r.events ?? {})) {
    const key = eventKey(title);
    if (!key || !v || typeof v !== "object") continue;
    const target = parseTarget((v as EventLink).target);
    (lib.events ??= {})[key] = { ...(target ? { target } : {}), updatedAt: Number((v as EventLink).updatedAt) || 0 };
  }
  for (const [id, v] of Object.entries(r.books ?? {})) {
    const book = parseBook(id, v);
    if (book) (lib.books ??= {})[id] = book;
  }
  for (const [key, v] of Object.entries(r.words ?? {})) {
    const word = key === wordKey(key) ? parseWord(key, v) : null;
    if (word) (lib.words ??= {})[key] = word;
  }
  return lib;
}

function parseTarget(raw: unknown): EventLink["target"] {
  const t = raw as { type?: unknown; id?: unknown } | undefined;
  return t && (t.type === "doc" || t.type === "folder") && typeof t.id === "string" && t.id ? { type: t.type, id: t.id } : undefined;
}

/** 문서 정보 읽기: 틀린 값은 버리고, 남는 것이 없으면 undefined */
export function parseDocInfo(raw: unknown): DocInfo | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as { memo?: { text?: unknown; updatedAt?: unknown }; classes?: Record<string, unknown> };
  const out: DocInfo = { classes: {} };
  if (typeof r.memo?.text === "string") out.memo = { text: [...r.memo.text].slice(0, MEMO_MAX).join(""), updatedAt: Number(r.memo.updatedAt) || 0 };
  for (const [name, v] of Object.entries(r.classes ?? {})) {
    const key = cleanClassName(name);
    if (!key || !v || typeof v !== "object") continue;
    const c = v as Partial<ClassProgress>;
    const note = typeof c.note === "string" ? cleanClassNote(c.note) : "";
    out.classes[key] = {
      ...(typeof c.page === "string" && c.page ? { page: c.page } : {}),
      ...(note ? { note } : {}),
      ...(Number(c.at) > 0 ? { at: Number(c.at) } : {}),
      order: Number(c.order) || 0,
      updatedAt: Number(c.updatedAt) || 0,
      ...(c.deleted ? { deleted: true } : {}),
    };
  }
  return out.memo || Object.keys(out.classes).length ? out : undefined;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLOT_KEY = /^[1-5]-([1-9]|10)$/;

/** 시간표 읽기: 틀린 교시·칸은 버린다 (교시가 하나도 맞지 않으면 기본 교시) */
export function parseTimetable(raw: unknown): Timetable | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as { periods?: { list?: unknown; updatedAt?: unknown }; slots?: Record<string, unknown> };
  const list = Array.isArray(r.periods?.list)
    ? (r.periods!.list as Partial<Period>[])
        .filter((p) => p && typeof p.start === "string" && typeof p.end === "string" && HHMM.test(p.start) && HHMM.test(p.end) && p.start < p.end)
        .slice(0, MAX_PERIODS)
        .map((p) => ({ start: p.start!, end: p.end! }))
    : [];
  const out: Timetable = { periods: { list: list.length ? list : DEFAULT_PERIODS.map((p) => ({ ...p })), updatedAt: Number(r.periods?.updatedAt) || 0 }, slots: {} };
  for (const [key, v] of Object.entries(r.slots ?? {})) {
    if (!SLOT_KEY.test(key) || !v || typeof v !== "object") continue;
    const s = v as Partial<TimetableSlot>;
    const slot: TimetableSlot = { updatedAt: Number(s.updatedAt) || 0 };
    if (typeof s.label === "string" && s.label.trim()) slot.label = s.label.trim().slice(0, SLOT_LABEL_MAX);
    const t = s.target as { type?: unknown; id?: unknown } | undefined;
    if (t && (t.type === "doc" || t.type === "folder") && typeof t.id === "string" && t.id) slot.target = { type: t.type, id: t.id };
    out.slots[key] = slot;
  }
  return out;
}

const folderKey = (f: Folder) => JSON.stringify([f.id, f.name, f.parentId, f.color ?? null, f.createdAt, f.updatedAt, !!f.deleted]);

/** 같은 내용이면 같은 문자열 (키 순서와 무관). 드라이브 것과 같은지 비교할 때 */
export function libraryKey(lib: Library): string {
  const folders = Object.keys(lib.folders)
    .sort()
    .map((id) => folderKey(lib.folders[id]));
  const placements = Object.keys(lib.placements)
    .sort()
    .map((id) => [id, lib.placements[id].folderId, lib.placements[id].updatedAt]);
  const covers = Object.keys(lib.covers)
    .sort()
    .map((id) => {
      const c = lib.covers[id];
      return c.page ? [id, c.cover, c.updatedAt, c.page] : [id, c.cover, c.updatedAt];
    });
  const pins = Object.keys(lib.pins)
    .sort()
    .map((id) => [id, lib.pins[id].on, lib.pins[id].updatedAt]);
  const trash = Object.keys(lib.trash)
    .sort()
    .map((id) => [id, lib.trash[id].at, lib.trash[id].updatedAt]);
  const tt = lib.timetable;
  const timetable = tt
    ? [
        tt.periods.list.map((p) => [p.start, p.end]),
        tt.periods.updatedAt,
        Object.keys(tt.slots)
          .sort()
          .map((k) => {
            const s = tt.slots[k];
            return [k, s.label ?? null, s.target ? [s.target.type, s.target.id] : null, s.updatedAt];
          }),
      ]
    : null;
  const tagMap = lib.tags ?? {};
  const tags = Object.keys(tagMap)
    .sort()
    .map((id) => [id, tagMap[id].list, tagMap[id].updatedAt]);
  const sorted = <T>(map: Record<string, T> | undefined) =>
    Object.keys(map ?? {})
      .sort()
      .map((id): [string, T] => [id, map![id]]);
  const info = sorted(lib.info).map(([id, v]) => [
    id,
    v.memo ? [v.memo.text, v.memo.updatedAt] : null,
    sorted(v.classes).map(([name, c]) => [name, c.page ?? null, c.note ?? null, c.at ?? 0, c.order, c.updatedAt, !!c.deleted]),
  ]);
  const events = sorted(lib.events).map(([title, e]) => [title, e.target ? [e.target.type, e.target.id] : null, e.updatedAt]);
  const books = sorted(lib.books).map(([id, b]) => [
    id,
    b.name,
    b.docs,
    b.order ?? null,
    b.out ?? null,
    sorted(b.labels),
    b.createdAt,
    b.updatedAt,
    !!b.deleted,
  ]);
  const words = sorted(lib.words).map(([key, x]) => [key, x.w, x.m, x.at, x.done ?? 0, x.from ? [x.from.doc, x.from.page] : null, x.updatedAt, !!x.deleted]);
  if (words.length) return JSON.stringify([folders, placements, covers, pins, trash, timetable, tags, info, events, books, words]);
  if (books.length) return JSON.stringify([folders, placements, covers, pins, trash, timetable, tags, info, events, books]);
  if (info.length || events.length) return JSON.stringify([folders, placements, covers, pins, trash, timetable, tags, info, events]);
  // 새 것(표지 v0.21, 고정·휴지통·시간표 v0.60, 태그 v0.70, 문서 정보·일정 연결 v0.81)이 없으면 그 전과 같은 키 (괜히 다시 올리지 않게)
  if (tags.length) return JSON.stringify([folders, placements, covers, pins, trash, timetable, tags]);
  if (pins.length || trash.length || timetable) return JSON.stringify([folders, placements, covers, pins, trash, timetable]);
  return JSON.stringify(covers.length ? [folders, placements, covers] : [folders, placements]);
}

export function isCoverValue(v: string): boolean {
  return v === "auto" || v === "page" || /^#[0-9a-f]{6}$/i.test(v) || /^art:[a-z-]{1,40}$/.test(v);
}

function pickCover(a: CoverChoice | undefined, b: CoverChoice | undefined): CoverChoice {
  if (!a) return b!;
  if (!b) return a;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  const ka = `${a.cover}\u0000${a.page ?? ""}`;
  const kb = `${b.cover}\u0000${b.page ?? ""}`;
  return ka >= kb ? a : b;
}

function pickFolder(a: Folder | undefined, b: Folder | undefined): Folder {
  if (!a) return b!;
  if (!b) return a;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  // 같은 시각이면 지운 쪽, 그래도 같으면 어느 기기에서 합쳐도 같은 결과가 되게 글자 순으로
  if (!!a.deleted !== !!b.deleted) return a.deleted ? a : b;
  return folderKey(a) >= folderKey(b) ? a : b;
}

function pickPlacement(a: Placement | undefined, b: Placement | undefined): Placement {
  if (!a) return b!;
  if (!b) return a;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return String(a.folderId) >= String(b.folderId) ? a : b;
}

/** updatedAt이 큰 쪽, 같으면 내용 글자 순 (어느 기기에서 합쳐도 같은 결과) */
function pickLatest<T extends { updatedAt: number }>(a: T | undefined, b: T | undefined): T {
  if (!a) return b!;
  if (!b) return a;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

function mergeTimetable(a: Timetable | undefined, b: Timetable | undefined): Timetable | undefined {
  if (!a || !b) return a ?? b;
  const out: Timetable = { periods: pickLatest(a.periods, b.periods), slots: {} };
  for (const k of new Set([...Object.keys(a.slots), ...Object.keys(b.slots)])) out.slots[k] = pickLatest(a.slots[k], b.slots[k]);
  return out;
}

/** 두 기기의 정리를 합친다 (순서와 무관하게 같은 결과) */
export function mergeLibrary(a: Library, b: Library): Library {
  const out = emptyLibrary();
  for (const id of new Set([...Object.keys(a.folders), ...Object.keys(b.folders)])) out.folders[id] = pickFolder(a.folders[id], b.folders[id]);
  for (const id of new Set([...Object.keys(a.placements), ...Object.keys(b.placements)]))
    out.placements[id] = pickPlacement(a.placements[id], b.placements[id]);
  for (const id of new Set([...Object.keys(a.covers), ...Object.keys(b.covers)])) out.covers[id] = pickCover(a.covers[id], b.covers[id]);
  for (const id of new Set([...Object.keys(a.pins), ...Object.keys(b.pins)])) out.pins[id] = pickLatest(a.pins[id], b.pins[id]);
  for (const id of new Set([...Object.keys(a.trash), ...Object.keys(b.trash)])) out.trash[id] = pickLatest(a.trash[id], b.trash[id]);
  const tt = mergeTimetable(a.timetable, b.timetable);
  if (tt) out.timetable = tt;
  // 0.69까지 만든 정리(테스트·옛 값)에는 tags가 없을 수 있다
  const at = a.tags ?? {};
  const bt = b.tags ?? {};
  const tags: Record<string, TagMark> = {};
  for (const id of new Set([...Object.keys(at), ...Object.keys(bt)])) tags[id] = pickLatest(at[id], bt[id]);
  out.tags = tags;
  for (const id of new Set([...Object.keys(a.info ?? {}), ...Object.keys(b.info ?? {})])) (out.info ??= {})[id] = mergeInfo(a.info?.[id], b.info?.[id]);
  for (const key of new Set([...Object.keys(a.events ?? {}), ...Object.keys(b.events ?? {})])) (out.events ??= {})[key] = pickLatest(a.events?.[key], b.events?.[key]);
  for (const id of new Set([...Object.keys(a.books ?? {}), ...Object.keys(b.books ?? {})])) (out.books ??= {})[id] = pickLatest(a.books?.[id], b.books?.[id]);
  for (const key of new Set([...Object.keys(a.words ?? {}), ...Object.keys(b.words ?? {})])) (out.words ??= {})[key] = pickLatest(a.words?.[key], b.words?.[key]);
  return out;
}

/** 메모 하나·학반 하나마다 더 최근 것 */
function mergeInfo(a: DocInfo | undefined, b: DocInfo | undefined): DocInfo {
  if (!a || !b) return (a ?? b)!;
  const out: DocInfo = { classes: {} };
  if (a.memo || b.memo) out.memo = pickLatest(a.memo, b.memo);
  for (const name of new Set([...Object.keys(a.classes), ...Object.keys(b.classes)])) out.classes[name] = pickLatest(a.classes[name], b.classes[name]);
  return out;
}

/** 드라이브에 올릴 정리가 있나 (폴더를 만들었거나 표지를 고친 적이 있음) */
export function hasOrganization(lib: Library): boolean {
  return Object.keys(lib.folders).length > 0 || Object.keys(lib.covers).length > 0 || Object.keys(lib.pins).length > 0 || Object.keys(lib.trash).length > 0 || !!lib.timetable || [lib.tags, lib.info, lib.events, lib.books, lib.words].some((m) => Object.keys(m ?? {}).length > 0);
}

/** 휴지통에 있는 문서인가 (v0.60) */
export const isTrashed = (lib: Library, docId: string) => lib.trash[docId]?.at != null;
/** 즐겨찾기로 고정했나 (v0.60) */
export const isPinned = (lib: Library, docId: string) => lib.pins[docId]?.on === true;
/** 문서의 태그 (v0.70) */
export const tagsOf = (lib: Library, docId: string): string[] => lib.tags?.[docId]?.list ?? [];

/** 태그 붙이고 떼기 (v0.70): 붙일 것은 뒤에 더하고(10개까지), 뗄 것은 뺀다. 바뀌지 않으면 null */
export function editTagList(list: readonly string[], add: readonly string[], remove: readonly string[]): string[] | null {
  const gone = new Set(remove.map(cleanTag));
  const next = cleanTags([...list.filter((t) => !gone.has(t)), ...add]);
  return next.length === list.length && next.every((t, i) => t === list[i]) ? null : next;
}

/** 쓰는 태그 모두 (휴지통 문서 빼고), 단 문서 수와 함께 — 많이 쓴 것부터, 같으면 이름 순 */
export function allTags(lib: Library, docIds: Iterable<string>): { tag: string; count: number }[] {
  const n = new Map<string, number>();
  for (const id of docIds) for (const t of tagsOf(lib, id)) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "ko"));
}

/** 휴지통에서 지울 날이 지난 문서 (v0.60) */
export function expiredTrash(lib: Library, now: number): string[] {
  const limit = now - TRASH_DAYS * 24 * 60 * 60 * 1000;
  return Object.entries(lib.trash)
    .filter(([, t]) => t.at != null && t.at <= limit)
    .map(([id]) => id);
}

/** 휴지통에서 남은 날 (올림, 0 이상) */
export function trashDaysLeft(mark: TrashMark, now: number): number {
  if (mark.at == null) return TRASH_DAYS;
  return Math.max(0, Math.ceil((mark.at + TRASH_DAYS * 86_400_000 - now) / 86_400_000));
}

// ── 화면에 보일 모양 ───────────────────────────────────────

export interface LibraryView {
  lib: Library;
  /** 살아 있는 폴더 */
  folders: Map<string, Folder>;
  /** 살아 있는 폴더가 실제로 보일 윗 폴더 */
  parentOf(folderId: string): string | null;
  /** 문서가 실제로 보일 폴더 */
  folderOfDoc(docId: string): string | null;
  /** 이 폴더 바로 안의 폴더 (이름 순) */
  children(parentId: string | null): Folder[];
  /** 맨 위부터 이 폴더까지 (내 문서 제외) */
  path(folderId: string | null): Folder[];
  /** 이 폴더와 그 안의 모든 폴더 id */
  subtree(folderId: string): Set<string>;
  isLive(folderId: string | null): boolean;
}

export const byName = (a: string, b: string) => a.localeCompare(b, "ko", { numeric: true, sensitivity: "base" });

export function viewLibrary(lib: Library): LibraryView {
  const live = new Map<string, Folder>();
  for (const f of Object.values(lib.folders)) if (!f.deleted) live.set(f.id, f);

  /** 지웠거나 없는 폴더를 건너 살아 있는 가장 가까운 윗 폴더 */
  const nearestLive = (start: string | null): string | null => {
    const seen = new Set<string>();
    let id = start;
    while (id != null && !seen.has(id)) {
      if (live.has(id)) return id;
      seen.add(id);
      id = lib.folders[id]?.parentId ?? null;
    }
    return null;
  };

  const parent = new Map<string, string | null>();
  for (const f of live.values()) parent.set(f.id, nearestLive(f.parentId));
  // 서로가 서로의 안에 든 고리 → 고리의 폴더들을 모두 맨 위로 (어느 기기에서나 같은 결과)
  const inCycle: string[] = [];
  for (const f of live.values()) {
    const seen = new Set<string>();
    let p = parent.get(f.id) ?? null;
    while (p != null && !seen.has(p)) {
      if (p === f.id) {
        inCycle.push(f.id);
        break;
      }
      seen.add(p);
      p = parent.get(p) ?? null;
    }
  }
  for (const id of inCycle) parent.set(id, null);

  const kids = new Map<string | null, Folder[]>();
  for (const f of live.values()) {
    const p = parent.get(f.id) ?? null;
    if (!kids.has(p)) kids.set(p, []);
    kids.get(p)!.push(f);
  }
  for (const list of kids.values()) list.sort((a, b) => byName(a.name, b.name) || a.createdAt - b.createdAt);

  return {
    lib,
    folders: live,
    parentOf: (id) => parent.get(id) ?? null,
    folderOfDoc: (docId) => nearestLive(lib.placements[docId]?.folderId ?? null),
    children: (p) => kids.get(p) ?? [],
    path(id) {
      const out: Folder[] = [];
      let cur = id != null && live.has(id) ? id : null;
      while (cur != null && out.length <= live.size) {
        out.unshift(live.get(cur)!);
        cur = parent.get(cur) ?? null;
      }
      return out;
    },
    subtree(id) {
      const out = new Set<string>([id]);
      const stack = [id];
      while (stack.length) {
        for (const c of kids.get(stack.pop()!) ?? []) {
          if (out.has(c.id)) continue;
          out.add(c.id);
          stack.push(c.id);
        }
      }
      return out;
    },
    isLive: (id) => id == null || live.has(id),
  };
}

/** 같은 곳에 같은 이름이 있으면 "이름 2", "이름 3" … */
export function uniqueName(view: LibraryView, parentId: string | null, base: string): string {
  const names = new Set(view.children(parentId).map((f) => f.name));
  if (!names.has(base)) return base;
  for (let i = 2; ; i++) if (!names.has(`${base} ${i}`)) return `${base} ${i}`;
}
