import {
  BookMarked,
  Languages,
  ChevronRight,
  Check,
  Clock,
  Copy,
  CloudAlert,
  CloudCheck,
  CloudOff,
  CloudUpload,
  RotateCcw,
  Star,
  StarOff,
  TextSearch,
  CircleCheck,
  EllipsisVertical,
  FileDown,
  FilePlus,
  FileText,
  Layers,
  Moon,
  NotebookPen,
  Sun,
  FolderInput,
  FolderOpen,
  Palette,
  Pencil,
  Search,
  Settings,
  Share2,
  SquareCheckBig,
  Tag,
  Trash2,
  X,
  GitCommitHorizontal,
} from "lucide-react";
import { Icon } from "./Icon";
import { art, subjectArt } from "./art";
import { setColorMode, useShownMode, useTheme } from "../lib/theme";
import { ThemeDialog } from "./ThemeDialog";
import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { safeFileName, shareOrDownload } from "../lib/files";
import { onBackPress } from "../lib/nativeShell";
import { josa } from "../lib/josa";
import { showToast } from "../lib/platform";
import type { DocRecord, SyncRecord } from "../store/db";
import { usesLayers } from "../doc/layers";
import { getDoc, listDocs, listSyncRecords, loadInk, onDocChange, renameDoc } from "../store/docStore";
import { createBlankDoc, createDocFromFiles, createSampleDoc, duplicateDoc, mergeDocs } from "../store/create";
import { buildStoredPdf, hasVeils } from "../view/pdfExport";
import { classifyFile } from "../doc/importKinds";
import type { ImportProgress as ImportProgressState } from "../doc/insertFiles";
import { ImportProgress, showImport } from "./ImportProgress";
import { HomeSettingsDialog, ImportDialog, MergeDialog, PdfExportDialog, TagDialog, type ImportChoice } from "./DocDialogs";
import { ActionCarousel, type CarouselItem } from "./ActionCarousel";
import { lastPageLabel, loadOpened, RECENT_COUNT, recentDocs, useHomeMenuStyle, workedAt } from "../lib/homePrefs";
import { collectFns, progressOf, reviewDue } from "../doc/stickerFn";
import type { FnKind } from "../doc/types";
import { goToPlace } from "../lib/goTo";
import { fnIcon } from "../view/FnLayer";
import { allTags, byName, emptyLibrary, isPinned, isTrashed, tagsOf, trashDaysLeft, uniqueName, viewLibrary, type Folder, type LibraryView } from "../store/folders";
import { createFolder, deleteFolders, editFolder, editTags, moveItems, placeDoc, purgeDocs, purgeExpiredTrash, restoreDocs, setDocCovers, setDocThumbPage, setPinned, trashDocs, useLibraryView } from "../store/library";
import { useSyncState } from "../sync/syncEngine";
import { SYNC_BADGE_LABEL, syncBadge, type SyncBadge } from "../lib/syncBadge";
import { loadTextCache, searchText, useTextIndexer, useTextIndexVersion } from "../lib/textSearch";
import { calendarAvailable, useCalendarPrefs } from "../lib/calendarSource";
import { hasInfo, infoOf, knownClasses, numberedPages, progressLine } from "../store/docInfo";
import { CalendarWidget } from "./CalendarWidget";
import { DocInfoDialog } from "./DocInfoDialog";
import { TEMPLATES, templateUrl } from "../doc/templates";
import { useThumbRebuild } from "../view/thumbJob";
import { exportProject, importProject, PROJECT_ACCEPT, PROJECT_EXT } from "../store/projectFile";
import { ContextMenu, type MenuGroups, type MenuRow } from "./ContextMenu";
import { beforeRow, beforeSelect } from "./menuModel";
import { CoverDialog, DocCover } from "./DocCover";
import { DeleteDialog, Dialog, FolderIcon, MoveDialog, NameDialog } from "./FolderDialogs";
import { itemKey, useCardDrag, type CardItem } from "./useCardDrag";
import { openUpdateDialog } from "../lib/appUpdate";

const CollectDialog = lazy(() => import("./CollectDialog"));
const TimelineDialog = lazy(() => import("./TimelineDialog"));
const BookDialog = lazy(() => import("./BookDialog"));
const WordBookDialog = lazy(() => import("./WordBookDialog"));

interface Props {
  onOpen: (docId: string) => void;
  /** 상단 바 오른쪽 (동기화 상태 버튼) */
  headerExtra?: ReactNode;
}

type Busy = string | null;
type Sort = "recent" | "name";

type DialogState =
  | { type: "newFolder" }
  | { type: "editFolder"; folder: Folder }
  | { type: "renameDoc"; doc: DocRecord }
  | { type: "move"; docIds: string[]; folderIds: string[] }
  | { type: "delete"; docIds: string[]; folderIds: string[] }
  | { type: "cover"; docIds: string[] }
  | { type: "pdf"; doc: DocRecord }
  | { type: "merge"; docIds: string[] }
  | { type: "tags"; docIds: string[] }
  | { type: "purge"; docIds: string[]; all?: boolean }
  | { type: "info"; docId: string; cls?: string }
  | { type: "import"; files: File[] };

/** 문서를 열었다 돌아오면 보던 폴더 (앱을 켜 둔 동안) */
let rememberedFolder: string | null = null;

const SORT_KEY = "lessondeck.homeSort";
function loadSort(): Sort {
  try {
    return localStorage.getItem(SORT_KEY) === "name" ? "name" : "recent";
  } catch {
    return "recent";
  }
}

// 문서 목록 (SPEC 6장: 홈) — 폴더로 정리, 찾기, 정렬, 여러 개 골라 옮기기·삭제
export function HomeScreen({ onOpen, headerExtra }: Props) {
  const theme = useTheme();
  /** 지금 보이는 화면 밝기 (v0.76) */
  const shown = useShownMode();
  const [themeOpen, setThemeOpen] = useState(false);
  /** 홈 설정 창 (v0.59) */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const menuStyle = useHomeMenuStyle();
  /** 홈 머리 그림 (그 테마에 있을 때만, v0.49) */
  const banner = art("backgrounds/garden-banner", theme);
  /** 기기의 모든 문서 (휴지통 포함) */
  const [allDocs, setAllDocs] = useState<DocRecord[] | null>(null);
  /** 휴지통 화면 (v0.60) */
  const [trashView, setTrashView] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [folderId, setFolderId] = useState<string | null>(rememberedFolder);
  const [query, setQuery] = useState("");
  /** 태그로 모아 보기 (v0.70): 이 태그를 단 문서만, 폴더와 상관없이 */
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>(loadSort);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [menu, setMenu] = useState<{ item: CardItem; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const pdfRef = useRef<HTMLInputElement>(null);
  const projectRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const loadedView = useLibraryView();
  const view = useMemo(() => loadedView ?? viewLibrary(emptyLibrary()), [loadedView]);
  /** 휴지통에 없는 문서 (홈 목록·최근 작업·찾기·합치기·캘린더 일정 연결) · 휴지통 문서 (v0.60) */
  const docs = useMemo(() => allDocs && allDocs.filter((d) => !isTrashed(view.lib, d.id)), [allDocs, view]);
  /** 오늘 복습할 것 (기능 스티커, v1.4): 문서마다 몇 곳 */
  const dueDocs = useMemo(() => {
    const by = new Map<string, { id: string; title: string; n: number }>();
    for (const it of collectFns((docs ?? []).map((d) => ({ id: d.id, title: d.title, pages: d.manifest.pages, hidden: d.manifest.hidden }))))
      if (reviewDue(it.fn)) by.set(it.docId, { id: it.docId, title: it.title, n: (by.get(it.docId)?.n ?? 0) + 1 });
    return [...by.values()];
  }, [docs]);
  const [collect, setCollect] = useState<{ start?: FnKind } | null>(null);
  const [bookOpen, setBookOpen] = useState(false);
  const [wordsOpen, setWordsOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);
  const trashedDocs = useMemo(() => (allDocs ?? []).filter((d) => isTrashed(view.lib, d.id)), [allDocs, view]);

  // 휴지통: 30일이 지난 문서를 영구 삭제 (홈을 열 때)
  const purgeChecked = useRef(false);
  useEffect(() => {
    if (!loadedView || purgeChecked.current) return;
    purgeChecked.current = true;
    void purgeExpiredTrash().then((n) => n && showToast(`휴지통에서 30일이 지난 문서 ${n}개를 영구 삭제했습니다`));
  }, [loadedView]);

  // 동기화 상태 표시 (v0.60): 문서마다 드라이브 기록
  const syncState = useSyncState();
  const [syncRecs, setSyncRecs] = useState<Map<string, SyncRecord>>(() => new Map());
  useEffect(() => {
    let alive = true;
    void listSyncRecords()
      .then((rs) => alive && setSyncRecs(new Map(rs.map((r) => [r.docId, r]))))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [allDocs, syncState.phase, syncState.lastSyncAt]);
  const badgeOf = useCallback((d: DocRecord) => syncBadge(d.updatedAt, syncRecs.get(d.id), syncState.phase), [syncRecs, syncState.phase]);

  // 문서 안 글자 찾기 (v0.60): PDF 글자를 천천히 읽어 둔다
  useTextIndexer(docs);
  const textIndexState = useTextIndexVersion();

  useEffect(() => {
    let alive = true;
    const refresh = () => listDocs().then((d) => alive && setAllDocs(d));
    refresh();
    // 드라이브에서 받은 문서 등 바뀌면 다시 읽는다
    const off = onDocChange(() => refresh());
    return () => {
      alive = false;
      off();
    };
  }, []);

  // 보던 폴더가 (다른 기기에서) 지워졌으면 살아 있는 윗 폴더로
  useEffect(() => {
    if (!loadedView || view.isLive(folderId)) return;
    let id = folderId;
    const seen = new Set<string>();
    while (id != null && !view.isLive(id) && !seen.has(id)) {
      seen.add(id);
      id = view.lib.folders[id]?.parentId ?? null;
    }
    setFolderId(view.isLive(id) ? id : null);
  }, [loadedView, view, folderId]);

  useEffect(() => {
    rememberedFolder = folderId;
  }, [folderId]);

  const go = useCallback((id: string | null) => {
    setFolderId(id);
    setQuery("");
    setTagFilter(null);
    setSelected(new Set());
    mainRef.current?.scrollTo({ top: 0 });
  }, []);

  const searching = query.trim().length > 0;

  // ── 지금 보이는 폴더·문서 ──
  const docFolderOf = useMemo(() => new Map((docs ?? []).map((d) => [d.id, view.folderOfDoc(d.id)])), [docs, view]);
  const counts = useMemo(() => {
    const m = new Map<string | null, number>();
    for (const f of docFolderOf.values()) m.set(f, (m.get(f) ?? 0) + 1);
    return m;
  }, [docFolderOf]);

  const sortDocs = useCallback(
    (list: DocRecord[]) => [...list].sort(sort === "name" ? (a, b) => byName(a.title, b.title) : (a, b) => b.updatedAt - a.updatedAt),
    [sort],
  );

  // 태그 (v0.70): 쓰는 태그 모두(휴지통 문서 빼고). 고른 태그가 없어지면 모아 보기를 끝낸다
  const tagList = useMemo(() => allTags(view.lib, (docs ?? []).map((d) => d.id)), [view, docs]);
  useEffect(() => {
    if (tagFilter && docs && !tagList.some((t) => t.tag === tagFilter)) setTagFilter(null);
  }, [tagFilter, tagList, docs]);

  const { shownFolders, shownDocs } = useMemo(() => {
    const tagged = (d: DocRecord) => !tagFilter || tagsOf(view.lib, d.id).includes(tagFilter);
    if (searching) {
      const q = query.trim().replace(/^#/, "").toLocaleLowerCase("ko");
      const hit = (s: string) => s.toLocaleLowerCase("ko").includes(q);
      return {
        shownFolders: tagFilter ? [] : [...view.folders.values()].filter((f) => hit(f.name)).sort((a, b) => byName(a.name, b.name)),
        // 제목 · 태그 (v0.70) · 문서 정보의 메모와 진도 (v0.81)
        shownDocs: sortDocs(
          (docs ?? []).filter((d) => {
            const info = infoOf(view.lib, d.id);
            return tagged(d) && (hit(d.title) || tagsOf(view.lib, d.id).some(hit) || hit(info.memo) || info.rows.some((r) => hit(r.name) || hit(r.note)));
          }),
        ),
      };
    }
    if (tagFilter) return { shownFolders: [], shownDocs: sortDocs((docs ?? []).filter(tagged)) };
    return {
      shownFolders: view.children(folderId),
      shownDocs: sortDocs((docs ?? []).filter((d) => docFolderOf.get(d.id) === folderId)),
    };
  }, [searching, query, view, folderId, docs, docFolderOf, sortDocs, tagFilter]);

  const deferredQuery = useDeferredValue(query);
  const [textIndex, setTextIndex] = useState<Map<string, string[]> | null>(null);
  useEffect(() => {
    if (searching && !textIndex) void loadTextCache().then(setTextIndex);
  }, [searching, textIndex]);
  const textHits = useMemo(
    () => (searching && textIndex && docs ? searchText(sortDocs(docs), deferredQuery.trim(), textIndex) : []),
    // textIndexState.version: 글자를 더 읽으면 다시
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searching, deferredQuery, docs, textIndex, textIndexState.version, sortDocs],
  );
  /** 찾은 쪽에서 열기 */
  const openAt = (docId: string, pageId: string) => {
    try {
      localStorage.setItem(`lessondeck.lastPage.${docId}`, pageId);
    } catch {
      // 기억 못 하면 마지막 쪽에서
    }
    onOpen(docId);
  };

  const path = view.path(folderId);
  const here = path.at(-1);
  const visibleItems: CardItem[] = useMemo(
    () => [...shownFolders.map((f) => ({ kind: "folder" as const, id: f.id })), ...shownDocs.map((d) => ({ kind: "doc" as const, id: d.id }))],
    [shownFolders, shownDocs],
  );

  // 선택은 지금 보이는 것만
  useEffect(() => {
    setSelected((s) => {
      const keys = new Set(visibleItems.map(itemKey));
      const next = new Set([...s].filter((k) => keys.has(k)));
      return next.size === s.size ? s : next;
    });
  }, [visibleItems]);

  // 안드로이드 뒤로 가기: 선택 끝내기 → 찾기 지우기 → 윗 폴더
  useEffect(() => {
    if (!selecting && !searching && !tagFilter && folderId == null) return;
    return onBackPress(() => {
      if (selecting) setSelecting(false);
      else if (searching) setQuery("");
      else if (tagFilter) setTagFilter(null);
      else go(view.parentOf(folderId!));
    });
  }, [selecting, searching, tagFilter, folderId, view, go]);

  useEffect(() => {
    if (!selecting) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !dialog && setSelecting(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selecting, dialog]);

  useEffect(() => {
    if (!selecting) setSelected(new Set());
  }, [selecting]);

  // ── 동작 ──
  const run = async (label: string, job: () => Promise<string | void>) => {
    setBusy(label);
    try {
      const id = await job();
      if (id) {
        // 보고 있던 폴더에 만든다
        if (folderId) await placeDoc(id, folderId);
        onOpen(id);
      }
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? err.message : `${label}에 실패했습니다`);
    } finally {
      setBusy(null);
    }
  };

  /**
   * 파일 불러오기 (v0.63 PDF, v0.82 한글·PPT·워드·엑셀·HTML·그림 등): 고른 파일들을 따로 문서 여러 개로, 또는 하나로 합쳐
   * 넣을 폴더에. 하나면 그 문서를 열고, 여러 개면 넣은 폴더를 보여 준다
   */
  const importFiles = (files: File[], c: ImportChoice) => {
    setDialog(null);
    const byKey = new Map(files.map((f, i) => [String(i), f]));
    const ordered = c.order.map((k) => byKey.get(k)).filter((f): f is File => !!f);
    const stop = new AbortController();
    const job = (i: number, n: number) => ({
      signal: stop.signal,
      progress: (p: ImportProgressState | null) => p && showImport(n > 1 ? { ...p, file: i + 1, files: n } : p, () => stop.abort()),
    });
    void (async () => {
      try {
        const ids: string[] = [];
        const failed: { name: string; why: string }[] = [];
        const notes: string[] = [];
        let canceled = false;
        const groups = c.merge && ordered.length > 1 ? [ordered] : ordered.map((f) => [f]);
        for (const [i, group] of groups.entries()) {
          if (stop.signal.aborted) break;
          let id: string | null;
          if (group.length === 1 && classifyFile(group[0]).kind === "project") id = await importProject(group[0]);
          else {
            const got = await createDocFromFiles(group, groups.length === 1 && ordered.length > 1 ? c.title : null, job(i, groups.length));
            id = got.id;
            failed.push(...got.result.failed);
            notes.push(...got.result.notes);
            canceled ||= got.result.canceled;
          }
          if (!id) continue;
          if (c.target) await placeDoc(id, c.target);
          ids.push(id);
        }
        const why = failed.length ? `${failed.length > 1 ? `${failed.length}개는 ` : ""}못 불러옴 — ${failed[0].name}: ${failed[0].why}` : "";
        if (ids.length === 1) onOpen(ids[0]);
        else if (ids.length) go(c.target);
        const parts = [canceled ? "취소했습니다" : "", ids.length > 1 ? `문서 ${ids.length}개를 ‘${folderName(c.target)}’에 불러왔습니다` : "", why, ...notes].filter(Boolean);
        if (parts.length) showToast(parts.join(" · "));
      } catch (err) {
        console.error(err);
        showToast(err instanceof Error ? err.message : "파일을 불러오지 못했습니다");
      } finally {
        showImport(null);
      }
    })();
  };

  const docById = useMemo(() => new Map((docs ?? []).map((d) => [d.id, d])), [docs]);
  /** 새 문서 메뉴 (3D 회전 · 카드 모두 같은 항목) */
  const newDocItems: CarouselItem[] = [
    { id: "pdf", art: art("home-actions/pdf-new", theme), title: "파일로 새 수업", desc: "PDF·한글·PPT·워드 등", onSelect: () => pdfRef.current?.click() },
    { id: "blank", art: art("home-actions/note-blank", theme), title: "빈 노트", desc: "백지 한 장에서 시작", onSelect: () => void run("빈 노트", () => createBlankDoc()) },
    // 템플릿으로 새 노트 (v0.60): 줄 · 모눈 · 점 · 코넬
    ...TEMPLATES.filter((t) => t.id !== "plain").map(
      (t): CarouselItem => ({
        id: `tpl-${t.id}`,
        art: templateUrl(t.id, 0.75, { stroke: 7, spacing: 2 }) ?? "",
        paper: true,
        title: t.label.replace("페이지", "노트"),
        desc: `${t.short} 무늬 한 장에서 시작`,
        onSelect: () => void run("새 노트", () => createBlankDoc("새 노트", t.id)),
      }),
    ),
    { id: "import", art: art("home-actions/file-import", theme), title: "파일 가져오기", desc: `다른 기기에서 내보낸 ${PROJECT_EXT}`, onSelect: () => projectRef.current?.click() },
    { id: "sample", art: art("home-actions/pen-practice", theme), title: "필기감 시험지", desc: "샘플 문서", onSelect: () => void run("샘플", createSampleDoc) },
  ];
  // 다른 기기에서 고른 썸네일 페이지 등: 이 기기에 그림이 없으면 문서를 열어 만든다 (v0.22)
  useThumbRebuild(docs, view.lib.covers);

  const openItem = (item: CardItem) => {
    if (item.kind === "folder") go(item.id);
    else onOpen(item.id);
  };

  const toggle = (item: CardItem) =>
    setSelected((s) => {
      const next = new Set(s);
      const k = itemKey(item);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const activate = (item: CardItem) => (selecting ? toggle(item) : openItem(item));

  const split = (items: CardItem[]) => ({
    docIds: items.filter((i) => i.kind === "doc").map((i) => i.id),
    folderIds: items.filter((i) => i.kind === "folder").map((i) => i.id),
  });

  const selectedItems = (): CardItem[] => visibleItems.filter((i) => selected.has(itemKey(i)));

  /** 끌거나 메뉴를 연 카드가 선택돼 있으면 고른 것 모두, 아니면 그 카드만 */
  const itemsFor = (item: CardItem): CardItem[] => (selecting && selected.has(itemKey(item)) ? selectedItems() : [item]);

  const locationOf = (item: CardItem): string | null => (item.kind === "doc" ? (docFolderOf.get(item.id) ?? null) : view.parentOf(item.id));

  const folderName = (id: string | null) => (id == null ? "내 문서" : (view.folders.get(id)?.name ?? "폴더"));

  const doMove = async (items: CardItem[], target: string | null) => {
    const { docIds, folderIds } = split(items);
    const moved = await moveItems(docIds, folderIds, target);
    if (moved) showToast(`${moved === 1 ? "" : `${moved}개를 `}${josa(`‘${folderName(target)}’`, "으로", "로")} 옮겼습니다`);
    setSelecting(false);
  };

  const canDropOne = (item: CardItem, target: string | null) => {
    if (locationOf(item) === target) return false;
    if (item.kind === "folder") return target == null || !view.subtree(item.id).has(target);
    return true;
  };

  /**
   * 손가락·펜으로 길게 누름 (v0.58.1): 선택 모드로 바뀌며 그 카드가 골라지고, 메뉴도 함께 뜬다.
   * 이미 선택 중이면 그 카드를 더한다(빼지 않음) → 메뉴는 고른 것 모두에 대해
   */
  const hold = (item: CardItem, x: number, y: number) => {
    navigator.vibrate?.(12);
    const k = itemKey(item);
    setSelected((s) => {
      if (selecting && s.has(k)) return s;
      const next = selecting ? new Set(s) : new Set<string>();
      next.add(k);
      return next;
    });
    setSelecting(true);
    setMenu({ item, x, y });
  };

  const { bind, ghost, lifted } = useCardDrag({
    onMenu: (item, x, y) => setMenu({ item, x, y }),
    onHold: hold,
    // 들린 카드를 끌면 메뉴를 닫고 옮기기 (고른 것 모두)
    onDragStart: () => setMenu(null),
    onDrop: (item, target) => void doMove(itemsFor(item).filter((i) => canDropOne(i, target)), target),
    canDrop: (item, target) => itemsFor(item).some((i) => canDropOne(i, target)),
    ghostLabel: (item) => {
      const items = itemsFor(item);
      if (items.length > 1) return `${items.length}개`;
      return item.kind === "folder" ? folderName(item.id) : (docById.get(item.id)?.title ?? "문서");
    },
    scroller: () => mainRef.current,
  });

  const onExport = (doc: DocRecord) =>
    run("내보내기", async () => {
      const { blob, title } = await exportProject(doc.id);
      await shareOrDownload(blob, `${safeFileName(title)}${PROJECT_EXT}`);
    });

  /** 문서 합치기 (v0.58): 둘 이상 고른 문서 */
  const askMerge = (items: CardItem[]) => {
    const docIds = split(items).docIds;
    if (docIds.length >= 2) setDialog({ type: "merge", docIds });
  };

  const askDelete = (items: CardItem[]) => setDialog({ type: "delete", ...split(items) });

  /** 문서 복제 (v0.70): 고른 문서마다 사본 (원래 문서와 같은 폴더) — 열지 않고 알림에서 "열기" */
  const duplicate = (docIds: string[]) => {
    if (!docIds.length) return;
    setSelecting(false);
    void (async () => {
      const made: string[] = [];
      try {
        for (const [i, id] of docIds.entries()) {
          setBusy(docIds.length > 1 ? `복제 ${i + 1}/${docIds.length}` : "복제");
          made.push(await duplicateDoc(id));
        }
        if (made.length === 1) {
          const title = (await getDoc(made[0]))?.manifest.title ?? "사본";
          showToast(`${josa(`‘${title}’`, "을", "를")} 만들었습니다`, { label: "열기", run: () => onOpen(made[0]) });
        } else showToast(`문서 ${made.length}개를 복제했습니다`);
      } catch (err) {
        console.error(err);
        showToast(`${made.length ? `문서 ${made.length}개는 복제했지만, ` : ""}${err instanceof Error ? err.message : "복제하지 못했습니다"}`);
      } finally {
        setBusy(null);
      }
    })();
  };

  /** 태그 (v0.70) */
  const askTags = (docIds: string[]) => docIds.length && setDialog({ type: "tags", docIds });

  const confirmDelete = async (docIds: string[], folderIds: string[], mode: "keep" | "all") => {
    setDialog(null);
    setSelecting(false);
    setBusy("삭제");
    try {
      // 문서는 휴지통으로 (v0.60, 30일 뒤 영구 삭제)
      await trashDocs(docIds);
      const inside = await deleteFolders(folderIds, mode);
      const n = docIds.length + inside;
      showToast(
        n ? `문서 ${n}개를 휴지통으로 옮겼습니다${folderIds.length ? ` (폴더 ${folderIds.length}개 삭제)` : ""}` : "폴더를 삭제했습니다",
        docIds.length ? { label: "되돌리기", run: () => void restoreDocs(docIds) } : undefined,
      );
    } finally {
      setBusy(null);
    }
  };

  const menuGroups = (item: CardItem): { quick?: MenuRow; groups: MenuGroups } => {
    const many = itemsFor(item);
    if (many.length > 1) {
      const ids = split(many).docIds;
      const n = ids.length;
      return {
        quick: [
          { label: `${many.length}개 옮기기`, short: "옮기기", icon: <FolderInput size={18} />, onSelect: () => setDialog({ type: "move", ...split(many) }) },
          n > 0 && { label: `문서 ${n}개 복제`, short: "복제", icon: <Copy size={18} />, onSelect: () => duplicate(ids) },
          n > 1 && { label: `문서 ${n}개 합치기`, short: "합치기", icon: <Layers size={18} />, onSelect: () => askMerge(many) },
        ],
        groups: [
          [
            n > 0 &&
              (ids.every((id) => isPinned(view.lib, id))
                ? { label: `문서 ${n}개 고정 풀기`, icon: <StarOff size={18} />, onSelect: () => void setPinned(ids, false) }
                : { label: `문서 ${n}개 즐겨찾기 고정`, icon: <Star size={18} />, onSelect: () => void setPinned(ids, true) }),
            n > 0 && { label: `문서 ${n}개 태그`, icon: <Tag size={18} />, onSelect: () => askTags(ids) },
            n > 0 && { label: `문서 ${n}개 표지`, icon: <Palette size={18} />, onSelect: () => setDialog({ type: "cover", docIds: ids }) },
          ],
          [{ label: `${many.length}개 삭제`, icon: <Trash2 size={18} />, danger: true, onSelect: () => askDelete(many) }],
        ],
      };
    }
    const select = !selecting && {
      label: "선택",
      icon: <SquareCheckBig size={18} />,
      onSelect: () => {
        setSelecting(true);
        setSelected(new Set([itemKey(item)]));
      },
    };
    if (item.kind === "folder") {
      const folder = view.folders.get(item.id);
      if (!folder) return { groups: [] };
      const groups: MenuGroups = [
        [
          { label: "열기", icon: <FolderOpen size={18} />, onSelect: () => go(folder.id) },
          { label: "이름·색", icon: <Pencil size={18} />, onSelect: () => setDialog({ type: "editFolder", folder }) },
          { label: "옮기기", icon: <FolderInput size={18} />, onSelect: () => setDialog({ type: "move", docIds: [], folderIds: [folder.id] }) },
          select,
        ],
        [{ label: "삭제", icon: <Trash2 size={18} />, danger: true, onSelect: () => askDelete([item]) }],
      ];
      return { groups };
    }
    const doc = docById.get(item.id);
    if (!doc) return { groups: [] };
    return {
      quick: [
        { label: "열기", icon: <FileText size={18} />, onSelect: () => onOpen(doc.id) },
        { label: "이름 바꾸기", short: "이름", icon: <Pencil size={18} />, onSelect: () => setDialog({ type: "renameDoc", doc }) },
        { label: "옮기기", icon: <FolderInput size={18} />, onSelect: () => setDialog({ type: "move", docIds: [doc.id], folderIds: [] }) },
        { label: "복제", icon: <Copy size={18} />, onSelect: () => duplicate([doc.id]) },
      ],
      groups: [
        [
          searching && {
            label: "폴더 열기",
            icon: <FolderOpen size={18} />,
            onSelect: () => go(docFolderOf.get(doc.id) ?? null),
          },
          isPinned(view.lib, doc.id)
            ? { label: "고정 풀기", icon: <StarOff size={18} />, onSelect: () => void setPinned([doc.id], false) }
            : { label: "즐겨찾기 고정", icon: <Star size={18} />, onSelect: () => void setPinned([doc.id], true) },
          { label: "문서 정보 · 진도", icon: <NotebookPen size={18} />, onSelect: () => setDialog({ type: "info", docId: doc.id }) },
          {
            label: "꾸미기",
            icon: <Palette size={18} />,
            children: [
              [
                { label: "표지", icon: <Palette size={18} />, onSelect: () => setDialog({ type: "cover", docIds: [doc.id] }) },
                { label: "태그", icon: <Tag size={18} />, onSelect: () => askTags([doc.id]) },
              ],
            ],
          },
          {
            label: "내보내기",
            icon: <Share2 size={18} />,
            children: [
              [
                { label: "레슨덱 파일로", short: "레슨덱 파일", note: "다른 기기·선생님과 나누기 (필기까지 그대로)", icon: <Share2 size={18} />, onSelect: () => onExport(doc) },
                { label: "PDF로 내보내기", short: "PDF", icon: <FileDown size={18} />, onSelect: () => setDialog({ type: "pdf", doc }) },
              ],
            ],
          },
          select,
        ],
        [{ label: "삭제", icon: <Trash2 size={18} />, danger: true, onSelect: () => askDelete([item]) }],
      ],
    };
  };

  /** 한 개만 고른 채 연 메뉴(길게 누르기 v0.58.1): 항목을 고르면 선택도 끝낸다. 메뉴를 그냥 닫으면 계속 고를 수 있다 */
  const cardMenu = (item: CardItem) => {
    const m = menuGroups(item);
    if (!selecting || itemsFor(item).length !== 1) return m;
    const end = () => setSelecting(false);
    return { quick: m.quick && beforeRow(m.quick, end), groups: beforeSelect(m.groups, end) };
  };

  const openMenuFromButton = (item: CardItem, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setMenu({ item, x: r.left, y: r.bottom + 4 });
  };

  const pathLabel = (id: string | null) =>
    view
      .path(id)
      .map((f) => f.name)
      .join(" › ") || "내 문서";

  const allSelected = visibleItems.length > 0 && visibleItems.every((i) => selected.has(itemKey(i)));
  const nSelected = selected.size;
  const empty = docs && shownFolders.length === 0 && shownDocs.length === 0 && !(searching && textHits.length);

  // ── 그리기 ──
  const cardClass = (base: string, item: CardItem) => {
    const k = itemKey(item);
    return [
      base,
      selecting && selected.has(k) && "selected",
      lifted === k && "lifted",
      ghost && lifted === k && "drag-source",
      item.kind === "folder" && ghost?.over === item.id && "drop-over",
    ]
      .filter(Boolean)
      .join(" ");
  };

  const cornerButton = (item: CardItem, title: string) =>
    selecting ? (
      // 고르면 테마 색으로 채운 원에 흰 체크, 아니면 빈 원 (v0.68.1 — 0.68까지는 짙은 원 위 테마 색 체크라 수련 정원 테마에서 거의 안 보였다)
      <span className={`sel-mark${selected.has(itemKey(item)) ? " on" : ""}`} aria-hidden="true">
        {selected.has(itemKey(item)) && <Check size={17} strokeWidth={3.2} />}
      </span>
    ) : (
      <button className="card-menu-btn" aria-label={`${title} 메뉴`} onClick={(e) => openMenuFromButton(item, e.currentTarget)}>
        <EllipsisVertical size={18} />
      </button>
    );

  return (
    <div className="app home">
      <header className="topbar">
        <div className="topbar-left">
          <div className="home-brand">
            <span className="brand-mark" aria-hidden="true">
              <Icon name="decks" size={22} />
            </span>
            레슨덱{" "}
            <button className="phase-chip version-btn" title="업데이트 확인" onClick={openUpdateDialog}>
              v{__APP_VERSION__}
            </button>
          </div>
        </div>
        <div className="topbar-right">
          {/* 홈 설정 (v0.59): 새 문서 메뉴 모양 · 테마 */}
          <button className="icon-btn" aria-label="설정" title="설정" onClick={() => setSettingsOpen(true)}>
            <Settings size={22} />
          </button>
          {/* 테마 (v0.49) */}
          <button className="icon-btn" aria-label="테마" title="테마" onClick={() => setThemeOpen(true)}>
            <Icon name="palette" size={22} />
          </button>
          {/* 화면 밝기 바로 바꾸기 (v0.76): 지금 보이는 밝기의 반대로 (기기 설정 따라는 테마 창에서) */}
          <button
            className="icon-btn mode-toggle"
            aria-label={shown === "dark" ? "밝게 보기" : "어둡게 보기"}
            title={shown === "dark" ? "밝게 보기" : "어둡게 보기"}
            onClick={() => setColorMode(shown === "dark" ? "light" : "dark")}
          >
            {shown === "dark" ? <Sun size={21} /> : <Moon size={21} />}
          </button>
          {headerExtra}
        </div>
      </header>
      {themeOpen && <ThemeDialog onClose={() => setThemeOpen(false)} />}
      {settingsOpen && (
        <HomeSettingsDialog
          onClose={() => setSettingsOpen(false)}
          onTheme={() => {
            setSettingsOpen(false);
            setThemeOpen(true);
          }}
        />
      )}

      <main className="home-main" ref={mainRef}>
        {/* 머리 그림이 있는 테마(v0.49 수련 정원)는 인사말 뒤에 그림 — 왼쪽 밝은 여백에 글 */}
        <div className={`home-hello${banner ? " hero" : ""}`} style={banner ? { backgroundImage: `url("${banner}")` } : undefined}>
          <small>{todayLabel()}</small>
          <h1>오늘은 어떤 수업을 펼쳐 볼까요?</h1>
        </div>
        {dueDocs.length > 0 && (
          <button type="button" className="home-due" onClick={() => setCollect({ start: "review" })}>
            <img src={fnIcon("review")} alt="" />
            <span>
              <strong>오늘 복습 {dueDocs.reduce((s, d) => s + d.n, 0)}곳</strong>
              <small>{dueDocs.map((d) => `${d.title} ${d.n}`).join(" · ")}</small>
            </span>
            <ChevronRight size={18} />
          </button>
        )}
        {/* 새 문서 메뉴(3D 회전 · 카드, v0.59) + 오른쪽 빈 곳에 최근 작업 — v0.75: 둘 다 제 판 위에 (구획) */}
        <div className="home-top">
          <section className="home-panel home-new" aria-label="새 문서">
            <header className="panel-head">
              <FilePlus size={16} /> 새로 만들기
              {here && !searching && (
                <span className="home-target" title={`새 문서는 ‘${here.name}’ 폴더에 만듭니다`}>
                  <FolderIcon color={here.color} size={15} /> ‘{here.name}’ 폴더에 만듭니다
                </span>
              )}
            </header>
            {menuStyle === "carousel" ? (
              <ActionCarousel items={newDocItems} />
            ) : (
              <div className="home-actions">
                {newDocItems.map((it) => (
                  <ActionCard key={it.id} artUrl={it.art} paper={it.paper} title={it.title} desc={it.desc} onClick={it.onSelect} />
                ))}
              </div>
            )}
          </section>
          <RecentDocs
            docs={docs}
            view={view}
            onOpen={(id, page) => (page ? openAt(id, page) : onOpen(id))}
            onGo={go}
            badgeOf={badgeOf}
            onInfo={(docId, cls) => setDialog({ type: "info", docId, cls })}
          />
        </div>

        {trashView ? (
          <TrashSection
            docs={trashedDocs}
            view={view}
            onBack={() => setTrashView(false)}
            onRestore={(ids) => {
              void restoreDocs(ids).then(() => showToast(ids.length > 1 ? `문서 ${ids.length}개를 되살렸습니다` : "문서를 되살렸습니다"));
            }}
            onPurge={(ids, all) => setDialog({ type: "purge", docIds: ids, all })}
          />
        ) : (
        <section className="home-docs" aria-label="내 문서">
          <div className="home-bar">
            {searching ? (
              <div className="crumbs">
                <Search size={18} /> <strong>찾기 결과{tagFilter ? ` · #${tagFilter}` : ""}</strong>
                <small>{shownFolders.length + shownDocs.length}개</small>
              </div>
            ) : tagFilter ? (
              <div className="crumbs">
                <Tag size={18} /> <strong>#{tagFilter}</strong>
                <small>문서 {shownDocs.length}개 · 모든 폴더</small>
              </div>
            ) : (
              <nav className="crumbs" aria-label="폴더 경로">
                <button
                  className={`crumb${ghost?.over === null ? " drop-over" : ""}`}
                  data-drop=""
                  aria-current={folderId == null ? "page" : undefined}
                  onClick={() => go(null)}
                >
                  <Icon name="home" size={20} /> 내 문서
                </button>
                {path.map((f) => (
                  <span key={f.id} className="crumb-step">
                    <ChevronRight size={16} className="crumb-sep" />
                    <button
                      className={`crumb${ghost?.over === f.id ? " drop-over" : ""}`}
                      data-drop={f.id}
                      aria-current={f.id === folderId ? "page" : undefined}
                      onClick={() => go(f.id)}
                    >
                      {f.name}
                    </button>
                  </span>
                ))}
                {docs && <small>문서 {counts.get(folderId) ?? 0}</small>}
              </nav>
            )}

            <div className="home-tools">
              <label className="home-search">
                <Icon name="search" size={18} />
                <input type="search" value={query} placeholder="문서·폴더 찾기" aria-label="문서·폴더 찾기" onChange={(e) => setQuery(e.target.value)} />
                {query && (
                  <button aria-label="찾기 지우기" onClick={() => setQuery("")}>
                    <X size={16} />
                  </button>
                )}
              </label>
              <button
                className="tool-btn"
                aria-label={`정렬: ${sort === "recent" ? "최근 고친 순" : "이름 순"}`}
                onClick={() => {
                  const next: Sort = sort === "recent" ? "name" : "recent";
                  setSort(next);
                  try {
                    localStorage.setItem(SORT_KEY, next);
                  } catch {
                    // 저장 못 해도 이번에는 적용
                  }
                }}
              >
                <Icon name="sort" size={18} /> {sort === "recent" ? "최근 순" : "이름 순"}
              </button>
              <button className="tool-btn" onClick={() => setDialog({ type: "newFolder" })}>
                <Icon name="folder-add" size={18} /> 새 폴더
              </button>
              <button className="tool-btn" title="기능 스티커로 모은 중요·질문·시험·오답·복습" onClick={() => setCollect({})}>
                <Layers size={18} /> 모아 보기
              </button>
              <button className="tool-btn" title="여러 문서에서 형광펜으로 칠한 곳을 색별로 한데" onClick={() => setBookOpen(true)}>
                <BookMarked size={18} /> 단권화
              </button>
              <button className="tool-btn" title="노트에 적힌 연도와 사건이 저절로 모이는 연표" onClick={() => setTimeOpen(true)}>
                <GitCommitHorizontal size={18} /> 연표
              </button>
              <button className="tool-btn" title="외우고 싶은 영어 낱말을 담아 외우기" onClick={() => setWordsOpen(true)}>
                <Languages size={18} /> 단어장
              </button>
              <button className={`tool-btn${selecting ? " on" : ""}`} aria-pressed={selecting} onClick={() => setSelecting(!selecting)}>
                <Icon name="select" size={18} /> 선택
              </button>
              <button
                className="tool-btn"
                aria-label={`휴지통${trashedDocs.length ? ` 문서 ${trashedDocs.length}개` : ""}`}
                onClick={() => {
                  setSelecting(false);
                  setQuery("");
                  setTrashView(true);
                  mainRef.current?.scrollTo({ top: 0 });
                }}
              >
                <Trash2 size={18} /> 휴지통{trashedDocs.length ? <span className="tool-count">{trashedDocs.length}</span> : null}
              </button>
            </div>
          </div>

          {/* 태그로 모아 보기 (v0.70): 누르면 그 태그를 단 문서만 (폴더와 상관없이), 한 번 더 누르면 끝 */}
          {tagList.length > 0 && (
            <div className="tag-bar" role="toolbar" aria-label="태그로 모아 보기">
              <Tag size={16} aria-hidden="true" />
              {tagList.map(({ tag, count }) => (
                <button
                  key={tag}
                  className={`tag-filter${tagFilter === tag ? " on" : ""}`}
                  aria-pressed={tagFilter === tag}
                  onClick={() => {
                    setTagFilter(tagFilter === tag ? null : tag);
                    setSelected(new Set());
                    mainRef.current?.scrollTo({ top: 0 });
                  }}
                >
                  #{tag} <small>{count}</small>
                </button>
              ))}
              {tagFilter && (
                <button className="tag-filter clear" aria-label="태그 모아 보기 끝내기" onClick={() => setTagFilter(null)}>
                  <X size={14} />
                </button>
              )}
            </div>
          )}

          {shownFolders.length > 0 && (
            <div className="folder-grid">
              {shownFolders.map((f) => {
                const item: CardItem = { kind: "folder", id: f.id };
                const sub = view.children(f.id).length;
                const n = counts.get(f.id) ?? 0;
                return (
                  <article key={f.id} className={cardClass("folder-card", item)} data-drop={f.id} {...bind(item)}>
                    <button className="folder-open" onClick={() => activate(item)} aria-label={`${f.name} 폴더 ${selecting ? "선택" : "열기"}`}>
                      <FolderArt name={f.name} color={f.color} />
                      <span className="folder-info">
                        <strong>{f.name}</strong>
                        <small>
                          {searching
                            ? pathLabel(view.parentOf(f.id))
                            : sub + n === 0
                              ? "비어 있음"
                              : [sub && `폴더 ${sub}`, n && `문서 ${n}`].filter(Boolean).join(" · ")}
                        </small>
                      </span>
                    </button>
                    {cornerButton(item, f.name)}
                  </article>
                );
              })}
            </div>
          )}

          {empty && (
            <div className="home-empty">
              <img src={art(searching ? "states/no-search-results" : "states/empty-library", theme)} alt="" draggable={false} />
              <p>
              {searching
                ? `‘${query.trim()}’와(과) 맞는 문서·폴더가 없습니다.`
                : tagFilter
                ? `#${tagFilter} 태그를 단 문서가 없습니다.`
                : folderId
                  ? "이 폴더는 비어 있습니다. 위 ‘새로 만들기’에서 새 문서를 만들거나, 다른 문서를 길게 눌러 이 폴더로 끌어 오거나, 문서 메뉴(⋮)의 ‘옮기기’를 쓰세요."
                  : "아직 문서가 없습니다. 위에서 PDF로 새 수업을 만들거나, 구글 드라이브를 연결해 다른 기기의 문서를 받아 오세요."}
              </p>
            </div>
          )}

          <div className="doc-grid">
            {shownDocs.map((doc) => {
              const item: CardItem = { kind: "doc", id: doc.id };
              return (
                <article key={doc.id} className={cardClass("doc-card", item)} {...bind(item)}>
                  <button
                    className="doc-open"
                    onClick={() => activate(item)}
                    aria-label={`${doc.title} ${selecting ? "선택" : "열기"}`}
                    // 펜 띄워 미리보기 (v0.69): 전체 제목 · 쪽수 · 고친 때 · 폴더, 페이지 그림이 있으면 그것도
                    data-hover-tip={doc.title}
                    data-hover-sub={`${doc.pageCount}쪽 · ${relativeTime(doc.updatedAt)} 고침 · ${pathLabel(docFolderOf.get(doc.id) ?? null)}${tagsOf(view.lib, doc.id).map((t) => ` #${t}`).join("")}`}
                    data-hover-img={doc.thumb}
                  >
                    <DocCover doc={doc} choice={view.lib.covers[doc.id]} />
                    {isPinned(view.lib, doc.id) && (
                      <span className="pin-badge" title="즐겨찾기 고정">
                        <Star size={13} fill="currentColor" />
                      </span>
                    )}
                    <span className="doc-info">
                      <strong>{doc.title}</strong>
                      <small>
                        {doc.pageCount}쪽 · {relativeTime(doc.updatedAt)}
                        <SyncIcon badge={badgeOf(doc)} />
                      </small>
                      <DocProgress doc={doc} />
                      {(searching || tagFilter) && <small className="doc-path">{pathLabel(docFolderOf.get(doc.id) ?? null)}</small>}
                      {tagsOf(view.lib, doc.id).length > 0 && (
                        <small className="doc-tags">{tagsOf(view.lib, doc.id).map((t) => `#${t}`).join(" ")}</small>
                      )}
                    </span>
                  </button>
                  <InfoLine doc={doc} view={view} onClick={() => (selecting ? activate(item) : setDialog({ type: "info", docId: doc.id }))} />
                  {cornerButton(item, doc.title)}
                </article>
              );
            })}
          </div>

          {/* 문서 안 글자 (v0.60): 글상자·PDF 글자에서 찾은 쪽 */}
          {searching && (textHits.length > 0 || textIndexState.pending > 0) && (
            <section className="text-hits" aria-label="문서 안 글자">
              <h3>
                <TextSearch size={17} /> 문서 안 글자 <small>{textHits.length}곳</small>
                {textIndexState.pending > 0 && <small className="text-pending">· PDF 글자를 읽는 중 (남은 문서 {textIndexState.pending}개)</small>}
              </h3>
              <ul>
                {textHits.map((h, i) => (
                  <li key={`${h.docId}:${h.pageId}:${i}`}>
                    <button type="button" className="text-hit" onClick={() => openAt(h.docId, h.pageId)}>
                      <span className="hit-head">
                        <strong>{docById.get(h.docId)?.title ?? "문서"}</strong>
                        <span className="hit-page">{h.page}</span>
                        <small>{h.source === "pdf" ? "PDF" : "글상자"}</small>
                      </span>
                      <span className="hit-snip">
                        {h.before}
                        <mark>{h.match}</mark>
                        {h.after}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </section>
        )}
      </main>

      {selecting && (
        <div className="select-bar" role="toolbar" aria-label="선택한 것">
          <span className="select-count">{nSelected ? `${nSelected}개 선택` : "고를 것을 누르세요"}</span>
          <button onClick={() => setSelected(allSelected ? new Set() : new Set(visibleItems.map(itemKey)))}>
            <CircleCheck size={18} /> {allSelected ? "선택 해제" : "모두 선택"}
          </button>
          <button disabled={!nSelected} onClick={() => setDialog({ type: "move", ...split(selectedItems()) })}>
            <FolderInput size={18} /> 옮기기
          </button>
          <button disabled={!split(selectedItems()).docIds.length} onClick={() => setDialog({ type: "cover", docIds: split(selectedItems()).docIds })}>
            <Palette size={18} /> 표지
          </button>
          <button disabled={split(selectedItems()).docIds.length < 2} onClick={() => askMerge(selectedItems())}>
            <Layers size={18} /> 합치기
          </button>
          <button disabled={!split(selectedItems()).docIds.length} onClick={() => duplicate(split(selectedItems()).docIds)}>
            <Copy size={18} /> 복제
          </button>
          <button disabled={!split(selectedItems()).docIds.length} onClick={() => askTags(split(selectedItems()).docIds)}>
            <Tag size={18} /> 태그
          </button>
          <button className="danger" disabled={!nSelected} onClick={() => askDelete(selectedItems())}>
            <Trash2 size={18} /> 삭제
          </button>
          <button aria-label="선택 끝내기" onClick={() => setSelecting(false)}>
            <X size={18} /> 끝내기
          </button>
        </div>
      )}

      {ghost && (
        <div className={`drag-ghost${ghost.over !== undefined ? " can-drop" : ""}`} style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">
          {ghost.over !== undefined ? <FolderInput size={16} /> : null}
          {ghost.label}
          {ghost.over !== undefined && <small>→ {folderName(ghost.over)}</small>}
        </div>
      )}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={itemsFor(menu.item).length > 1 ? `${itemsFor(menu.item).length}개 선택` : undefined}
          {...cardMenu(menu.item)}
          onClose={() => setMenu(null)}
        />
      )}

      {collect && (
        <Suspense fallback={null}>
          <CollectDialog
            start={collect.start}
            onGo={(to) => {
              setCollect(null);
              goToPlace(to);
            }}
            onClose={() => setCollect(null)}
          />
        </Suspense>
      )}
      {bookOpen && (
        <Suspense fallback={null}>
          <BookDialog
            onGo={(to) => {
              setBookOpen(false);
              goToPlace(to);
            }}
            onClose={() => setBookOpen(false)}
          />
        </Suspense>
      )}
      {timeOpen && (
        <Suspense fallback={null}>
          <TimelineDialog
            onGo={(to) => {
              setTimeOpen(false);
              goToPlace(to);
            }}
            onClose={() => setTimeOpen(false)}
          />
        </Suspense>
      )}
      {wordsOpen && (
        <Suspense fallback={null}>
          <WordBookDialog
            onGo={(to) => {
              setWordsOpen(false);
              goToPlace(to);
            }}
            onClose={() => setWordsOpen(false)}
          />
        </Suspense>
      )}
      {dialog?.type === "newFolder" && (
        <NameDialog
          title={here ? `‘${here.name}’ 안에 새 폴더` : "새 폴더"}
          initial={uniqueName(view, folderId, "새 폴더")}
          selectAll
          submitLabel="만들기"
          color={{}}
          onClose={() => setDialog(null)}
          onSubmit={async (name, color) => {
            setDialog(null);
            await createFolder(name, folderId, color);
          }}
        />
      )}
      {dialog?.type === "editFolder" && (
        <NameDialog
          title="폴더 이름·색"
          initial={dialog.folder.name}
          submitLabel="저장"
          color={{ initial: dialog.folder.color }}
          onClose={() => setDialog(null)}
          onSubmit={async (name, color) => {
            const { folder } = dialog;
            setDialog(null);
            if (name !== folder.name || color !== folder.color) await editFolder(folder.id, { name, color });
          }}
        />
      )}
      {dialog?.type === "renameDoc" && (
        <NameDialog
          title="문서 이름"
          initial={dialog.doc.title}
          submitLabel="저장"
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const { doc } = dialog;
            setDialog(null);
            if (name !== doc.title) await renameDoc(doc.id, name);
          }}
        />
      )}
      {dialog?.type === "move" && (
        <MoveDialog
          docIds={dialog.docIds}
          folderIds={dialog.folderIds}
          from={commonLocation([...dialog.docIds.map((id) => docFolderOf.get(id) ?? null), ...dialog.folderIds.map((id) => view.parentOf(id))])}
          onClose={() => setDialog(null)}
          onMove={(target) => {
            const { docIds, folderIds } = dialog;
            setDialog(null);
            void doMove([...docIds.map((id) => ({ kind: "doc" as const, id })), ...folderIds.map((id) => ({ kind: "folder" as const, id }))], target);
          }}
        />
      )}
      {dialog?.type === "cover" &&
        (() => {
          const chosen = dialog.docIds.flatMap((id) => docById.get(id) ?? []);
          if (!chosen.length) return null;
          return (
            <CoverDialog
              docs={chosen}
              current={view.lib.covers[chosen[0].id]}
              onRemoveThumb={() => {
                setDialog(null);
                if (chosen.length > 1) setSelecting(false);
                void setDocThumbPage(
                  chosen.map((d) => d.id),
                  null,
                );
              }}
              onClose={() => setDialog(null)}
              onPick={(cover) => {
                setDialog(null);
                if (chosen.length > 1) setSelecting(false);
                void setDocCovers(
                  chosen.map((d) => d.id),
                  cover,
                );
              }}
            />
          );
        })()}
      {dialog?.type === "pdf" && (
        <PdfExportDialog
          title={dialog.doc.title}
          pageCount={dialog.doc.manifest.pages.length}
          hiddenCount={dialog.doc.manifest.pages.filter((p) => dialog.doc.manifest.hidden?.includes(p.id)).length}
          hasVeil={hasVeils(dialog.doc.manifest.pages)}
          layers={async () => {
            const book = await loadInk(dialog.doc.id);
            return usesLayers(dialog.doc.manifest.pages, (id) => book[id] ?? []);
          }}
          onClose={() => setDialog(null)}
          onExport={async (choice, progress) => {
            const { bytes, title, pages } = await buildStoredPdf(dialog.doc.id, choice, progress);
            await shareOrDownload(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${safeFileName(title)}.pdf`);
            showToast(`PDF를 만들었습니다 (${pages}쪽)`);
          }}
        />
      )}
      {dialog?.type === "merge" && (
        <MergeDialog
          items={dialog.docIds.flatMap((id) => {
            const d = docById.get(id);
            return d ? [{ id, title: d.title, pageCount: d.pageCount }] : [];
          })}
          onClose={() => setDialog(null)}
          onMerge={(ids, title, removeOriginals) => {
            setDialog(null);
            setSelecting(false);
            void run("합치기", async () => {
              const id = await mergeDocs(ids, title);
              const merged = `문서 ${ids.length}개를 ${josa(`‘${title}’`, "으로", "로")} 합쳤습니다`;
              if (removeOriginals) {
                // 원래 문서 지우기 (v0.68.2): 합치기가 끝난 뒤에만, 휴지통으로 (되돌리기로 바로 되살림)
                await trashDocs(ids);
                showToast(`${merged}. 원래 문서 ${ids.length}개는 휴지통으로 옮겼습니다`, { label: "되돌리기", run: () => void restoreDocs(ids) });
              } else showToast(`${merged}. 원래 문서는 그대로 있습니다`);
              return id;
            });
          }}
        />
      )}
      {dialog?.type === "tags" && (
        <TagDialog
          titles={dialog.docIds.map((id) => docById.get(id)?.title ?? "문서")}
          docTags={dialog.docIds.map((id) => tagsOf(view.lib, id))}
          known={tagList.map((t) => t.tag)}
          onClose={() => setDialog(null)}
          onSave={(add, remove) => {
            const ids = dialog.docIds;
            setDialog(null);
            setSelecting(false);
            void editTags(ids, add, remove).then(() =>
              showToast([add.length && `태그 ${add.map((t) => `#${t}`).join(" ")} 붙임`, remove.length && `${remove.map((t) => `#${t}`).join(" ")} 뗌`].filter(Boolean).join(" · ")),
            );
          }}
        />
      )}
      {dialog?.type === "import" && (
        <ImportDialog
          files={dialog.files.map((f, i) => ({ key: String(i), name: f.name, size: f.size }))}
          hereId={folderId}
          hereName={folderName(folderId)}
          onClose={() => setDialog(null)}
          onImport={(c) => importFiles(dialog.files, c)}
        />
      )}
      {dialog?.type === "purge" && (
        <Dialog title={dialog.all ? "휴지통 비우기" : "영구 삭제"} icon={<Trash2 size={18} />} className="delete-dialog" onClose={() => setDialog(null)}>
          <p className="dialog-text">
            <strong>
              {dialog.all
                ? `휴지통의 문서 ${dialog.docIds.length}개를`
                : dialog.docIds.length > 1
                  ? `문서 ${dialog.docIds.length}개를`
                  : josa(`‘${trashedDocs.find((d) => d.id === dialog.docIds[0])?.title ?? "문서"}’`, "을", "를")}
            </strong>{" "}
            영구 삭제할까요?
            <br />
            <small>되돌릴 수 없고, 드라이브에 백업한 사본도 다음 동기화 때 지웁니다.</small>
          </p>
          <footer className="dialog-actions">
            <button type="button" className="btn" onClick={() => setDialog(null)}>
              취소
            </button>
            <button
              type="button"
              className="btn danger"
              onClick={() => {
                const ids = dialog.docIds;
                setDialog(null);
                setBusy("영구 삭제");
                void purgeDocs(ids)
                  .then(() => showToast(`문서 ${ids.length}개를 영구 삭제했습니다`))
                  .finally(() => setBusy(null));
              }}
            >
              영구 삭제
            </button>
          </footer>
        </Dialog>
      )}
      {dialog?.type === "info" &&
        (() => {
          const doc = docById.get(dialog.docId);
          if (!doc) return null;
          const initial = infoOf(view.lib, doc.id);
          return (
            <DocInfoDialog
              key={doc.id}
              docId={doc.id}
              title={doc.title}
              manifest={doc.manifest}
              createdAt={doc.createdAt}
              updatedAt={doc.updatedAt}
              initial={initial}
              known={knownClasses(view.lib, (docs ?? []).map((d) => d.id), initial.rows.map((r) => r.name))}
              focusClass={dialog.cls}
              onOpenPage={(pageId) => {
                setDialog(null);
                openAt(doc.id, pageId);
              }}
              onClose={() => setDialog(null)}
            />
          );
        })()}
      {dialog?.type === "delete" &&
        (() => {
          const { docIds, folderIds } = dialog;
          const doomed = new Set<string>();
          for (const id of folderIds) for (const sub of view.subtree(id)) doomed.add(sub);
          const chosen = new Set(docIds);
          const insideDocs = (docs ?? []).filter((d) => !chosen.has(d.id) && doomed.has(docFolderOf.get(d.id) ?? "")).length;
          const parents = new Set(folderIds.map((id) => view.parentOf(id)));
          return (
            <DeleteDialog
              docTitles={docIds.map((id) => docById.get(id)?.title ?? "문서")}
              folderNames={folderIds.map((id) => folderName(id))}
              inside={{ docs: insideDocs, folders: doomed.size - folderIds.length }}
              parentName={parents.size === 1 ? folderName([...parents][0]) : "윗 폴더"}
              onClose={() => setDialog(null)}
              onConfirm={(mode) => void confirmDelete(docIds, folderIds, mode)}
            />
          );
        })()}

      <ImportProgress />
      {busy && (
        <div className="busy-overlay" role="status">
          <span className="spinner" aria-hidden="true" /> {busy} 중…
        </div>
      )}

      <input
        ref={pdfRef}
        type="file"
        // 안드로이드는 .hwp 같은 확장자를 몰라 막으므로 모두 고를 수 있게 (v0.82, 못 여는 파일은 까닭을 알린다)
        accept="*/*"
        multiple
        hidden
        onChange={(e) => {
          // 여러 개 고르기 (v0.63): 드라이브·기기에서 고른 파일 → 불러오기 창 (따로·합치기, 넣을 곳)
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) setDialog({ type: "import", files });
        }}
      />
      <input
        ref={projectRef}
        type="file"
        accept={PROJECT_ACCEPT}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) run("가져오기", () => importProject(file));
        }}
      />
    </div>
  );
}

/** 모두 같은 곳이면 그곳, 아니면 undefined */
function commonLocation(locations: (string | null)[]): string | null | undefined {
  const set = new Set(locations);
  return set.size === 1 ? locations[0] : undefined;
}

function ActionCard({ artUrl, paper, title, desc, onClick }: { artUrl: string; paper?: boolean; title: string; desc: string; onClick: () => void }) {
  return (
    <button className="action-card" onClick={onClick}>
      <img className={`action-art${paper ? " paper" : ""}`} src={artUrl} alt="" draggable={false} />
      <span className="action-text">
        <strong>{title}</strong>
        <small>{desc}</small>
      </span>
    </button>
  );
}

/** 동기화 상태 (v0.60): 드라이브를 연결했을 때만 */
function SyncIcon({ badge }: { badge: SyncBadge | null }) {
  if (!badge) return null;
  const Ico = badge === "ok" ? CloudCheck : badge === "failed" ? CloudAlert : badge === "never" ? CloudOff : CloudUpload;
  return (
    <span className={`sync-badge ${badge}`} title={SYNC_BADGE_LABEL[badge]} aria-label={SYNC_BADGE_LABEL[badge]} role="img">
      <Ico size={13} />
    </span>
  );
}

/**
 * 최근 작업 (v0.59, SPEC 6장): 홈 위쪽 오른쪽 빈 곳. 맨 위는 가장 최근 작업한 문서 "이어서",
 * 그다음 즐겨찾기로 고정한 문서(v0.60), 나머지는 최근 작업 순. 위에는 구글 캘린더 위젯(v0.81, 0.80까지 시간표의 지금 수업)
 */
/** 완료 스티커로 센 진도 (v1.4): 한 쪽이라도 완료했을 때만 */
function DocProgress({ doc }: { doc: DocRecord }) {
  const p = useMemo(() => progressOf(doc.manifest), [doc.manifest]);
  if (!p) return null;
  return (
    <span className="doc-progress" title={`${p.total}쪽 가운데 ${p.done}쪽 완료`}>
      <span>
        <i style={{ width: `${(p.done / p.total) * 100}%` }} />
      </span>
      {p.done}/{p.total}쪽
    </span>
  );
}

function RecentDocs({
  docs,
  view,
  onOpen,
  onGo,
  badgeOf,
  onInfo,
}: {
  docs: DocRecord[] | null;
  view: LibraryView;
  onOpen: (id: string, pageId?: string) => void;
  onGo: (folderId: string | null) => void;
  badgeOf: (d: DocRecord) => SyncBadge | null;
  onInfo: (docId: string, cls?: string) => void;
}) {
  const calendar = useCalendarPrefs().on && calendarAvailable;
  const opened = useMemo(() => loadOpened(), [docs]);
  const list = useMemo(() => {
    const sorted = recentDocs(docs ?? [], opened, Infinity);
    if (!sorted.length) return [];
    const [first, ...others] = sorted;
    const pinned = others.filter((d) => isPinned(view.lib, d.id));
    const rest = others.filter((d) => !isPinned(view.lib, d.id));
    const top = [first, ...pinned].slice(0, 7);
    return [...top, ...rest.slice(0, Math.max(0, RECENT_COUNT - top.length))];
  }, [docs, opened, view]);
  return (
    <aside className="recent-panel" aria-label="최근 작업">
      {calendar && (
        <CalendarWidget
          docs={docs ?? []}
          view={view}
          recentIn={(folderId) => {
            const inside = view.subtree(folderId);
            return recentDocs(
              (docs ?? []).filter((d) => inside.has(view.folderOfDoc(d.id) ?? "")),
              opened,
              1,
            )[0];
          }}
          onOpen={onOpen}
          onGo={onGo}
          onInfo={onInfo}
        />
      )}
      <header className="recent-head">
        <Clock size={16} /> 최근 작업
      </header>
      {docs && !list.length ? (
        <p className="recent-empty">문서를 열거나 고치면 여기서 바로 이어서 할 수 있습니다.</p>
      ) : (
        <ol className="recent-list">
          {list.map((d, i) => {
            const page = lastPageLabel(d);
            const pinned = isPinned(view.lib, d.id);
            return (
              <li key={d.id}>
                <button type="button" className={`recent-item${i === 0 ? " first" : ""}`} onClick={() => onOpen(d.id)} aria-label={`${d.title} ${i === 0 ? "이어서 하기" : "열기"}${pinned ? " (고정)" : ""}`}>
                  <span className="recent-cover">
                    <DocCover doc={d} choice={view.lib.covers[d.id]} />
                  </span>
                  <span className="recent-info">
                    <strong>
                      {pinned && <Star size={12} fill="currentColor" className="recent-star" aria-hidden="true" />}
                      {d.title}
                    </strong>
                    <small>
                      {relativeTime(workedAt(d, opened))} · {page ? `${page}부터` : `${d.pageCount}쪽`}
                      <SyncIcon badge={badgeOf(d)} />
                    </small>
                  </span>
                  {i === 0 && (
                    <span className="recent-go">
                      이어서 <ChevronRight size={14} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}

/** 문서 정보 한 줄 (v0.81): 카드 아래 "2-3 12쪽 · 2-4 10쪽"(없으면 메모 첫 줄). 누르면 문서 정보 창 */
function InfoLine({ doc, view, onClick }: { doc: DocRecord; view: LibraryView; onClick: () => void }) {
  const info = infoOf(view.lib, doc.id);
  if (!hasInfo(info)) return null;
  const memo = info.memo.trim().split("\n")[0];
  const line = progressLine(info.rows, numberedPages(doc.manifest)) || memo || `학반 ${info.rows.length}개`;
  return (
    <button type="button" className="doc-note" title={[line, memo !== line && memo].filter(Boolean).join("\n")} aria-label={`문서 정보: ${line}`} onClick={onClick}>
      <NotebookPen size={13} /> <span>{line}</span>
    </button>
  );
}

/** 휴지통 (v0.60, SPEC 6장): 지운 문서 — 되살리기 · 영구 삭제 · 비우기, 30일 뒤 저절로 영구 삭제 */
function TrashSection({
  docs,
  view,
  onBack,
  onRestore,
  onPurge,
}: {
  docs: DocRecord[];
  view: LibraryView;
  onBack: () => void;
  onRestore: (ids: string[]) => void;
  onPurge: (ids: string[], all?: boolean) => void;
}) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const now = Date.now();
  const sorted = [...docs].sort((a, b) => (view.lib.trash[b.id]?.at ?? 0) - (view.lib.trash[a.id]?.at ?? 0));
  useEffect(() => onBackPress(onBack), [onBack]);
  return (
    <section className="home-docs trash-view" aria-label="휴지통">
      <div className="home-bar">
        <nav className="crumbs" aria-label="폴더 경로">
          <button className="crumb" onClick={onBack}>
            <Icon name="home" size={20} /> 내 문서
          </button>
          <span className="crumb-step">
            <ChevronRight size={16} className="crumb-sep" />
            <span className="crumb" aria-current="page">
              <Trash2 size={18} /> 휴지통
            </span>
          </span>
          <small>문서 {docs.length}</small>
        </nav>
        <div className="home-tools">
          <small className="trash-note">30일이 지나면 저절로 영구 삭제됩니다</small>
          <button className="tool-btn" disabled={!docs.length} onClick={() => onRestore(docs.map((d) => d.id))}>
            <RotateCcw size={18} /> 모두 되살리기
          </button>
          <button className="tool-btn danger" disabled={!docs.length} onClick={() => onPurge(docs.map((d) => d.id), true)}>
            <Trash2 size={18} /> 휴지통 비우기
          </button>
        </div>
      </div>
      {!docs.length && (
        <div className="home-empty">
          <p>휴지통이 비어 있습니다. 지운 문서는 여기서 30일 동안 되살릴 수 있습니다.</p>
        </div>
      )}
      <div className="doc-grid">
        {sorted.map((doc) => {
          const left = trashDaysLeft(view.lib.trash[doc.id]!, now);
          return (
            <article key={doc.id} className="doc-card trashed">
              <button className="doc-open" aria-label={`${doc.title} (휴지통) 메뉴`} onClick={(e) => setMenu({ id: doc.id, x: e.clientX, y: e.clientY })}>
                <DocCover doc={doc} choice={view.lib.covers[doc.id]} />
                <span className="doc-info">
                  <strong>{doc.title}</strong>
                  <small>
                    {doc.pageCount}쪽 · {left > 0 ? `${left}일 남음` : "곧 삭제"}
                  </small>
                </span>
              </button>
              <button
                className="card-menu-btn"
                aria-label={`${doc.title} 메뉴`}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ id: doc.id, x: r.left, y: r.bottom + 4 });
                }}
              >
                <EllipsisVertical size={18} />
              </button>
            </article>
          );
        })}
      </div>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={docs.find((d) => d.id === menu.id)?.title}
          groups={[
            [{ label: "되살리기", icon: <RotateCcw size={18} />, onSelect: () => onRestore([menu.id]) }],
            [{ label: "영구 삭제", icon: <Trash2 size={18} />, danger: true, onSelect: () => onPurge([menu.id]) }],
          ]}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  );
}

/** 폴더 그림 (v0.47): 이름에 맞는 과목 그림(한국사·과학 등), 아니면 폴더 그림. 고른 폴더 색은 작은 점으로 */
function FolderArt({ name, color }: { name: string; color?: string }) {
  const theme = useTheme();
  return (
    <span className="folder-art">
      <img src={art(subjectArt(name) ?? "home-actions/folder", theme)} alt="" draggable={false} />
      {color && <span className="folder-dot" style={{ background: color }} />}
    </span>
  );
}

/** "11월 24일 화요일" */
function todayLabel(): string {
  const d = new Date();
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${"일월화수목금토"[d.getDay()]}요일`;
}

export function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  const min = Math.round(diff / 60000);
  if (min < 1) return "방금";
  if (min < 60) return `${min}분 전`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}일 전`;
  const d = new Date(ms);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}
