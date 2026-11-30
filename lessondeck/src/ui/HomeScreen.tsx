import {
  ChevronRight,
  Circle,
  Clock,
  CircleCheck,
  EllipsisVertical,
  FileDown,
  FileText,
  Layers,
  FolderInput,
  FolderOpen,
  Palette,
  Pencil,
  Search,
  Settings,
  Share2,
  SquareCheckBig,
  Trash2,
  X,
} from "lucide-react";
import { Icon } from "./Icon";
import { art, subjectArt } from "./art";
import { useTheme } from "../lib/theme";
import { ThemeDialog } from "./ThemeDialog";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { safeFileName, shareOrDownload } from "../lib/files";
import { onBackPress } from "../lib/nativeShell";
import { josa } from "../lib/josa";
import { showToast } from "../lib/platform";
import type { DocRecord } from "../store/db";
import { deleteDoc, listDocs, onDocChange, renameDoc } from "../store/docStore";
import { createBlankDoc, createDocFromPdf, createSampleDoc, mergeDocs } from "../store/create";
import { buildStoredPdf, hasVeils } from "../view/pdfExport";
import { HomeSettingsDialog, MergeDialog, PdfExportDialog } from "./DocDialogs";
import { ActionCarousel, type CarouselItem } from "./ActionCarousel";
import { lastPageLabel, loadOpened, recentDocs, useHomeMenuStyle, workedAt } from "../lib/homePrefs";
import { byName, emptyLibrary, uniqueName, viewLibrary, type CoverChoice, type Folder } from "../store/folders";
import { createFolder, deleteFolders, editFolder, moveItems, placeDoc, setDocCovers, setDocThumbPage, useLibraryView } from "../store/library";
import { useThumbRebuild } from "../view/thumbJob";
import { exportProject, importProject, PROJECT_ACCEPT, PROJECT_EXT } from "../store/projectFile";
import { ContextMenu, type MenuGroups } from "./ContextMenu";
import { CoverDialog, DocCover } from "./DocCover";
import { DeleteDialog, FolderIcon, MoveDialog, NameDialog } from "./FolderDialogs";
import { itemKey, useCardDrag, type CardItem } from "./useCardDrag";
import { openUpdateDialog } from "../lib/appUpdate";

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
  | { type: "merge"; docIds: string[] };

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
  const [themeOpen, setThemeOpen] = useState(false);
  /** 홈 설정 창 (v0.59) */
  const [settingsOpen, setSettingsOpen] = useState(false);
  const menuStyle = useHomeMenuStyle();
  /** 홈 머리 그림 (그 테마에 있을 때만, v0.49) */
  const banner = art("backgrounds/garden-banner", theme);
  const [docs, setDocs] = useState<DocRecord[] | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [folderId, setFolderId] = useState<string | null>(rememberedFolder);
  const [query, setQuery] = useState("");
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

  useEffect(() => {
    let alive = true;
    const refresh = () => listDocs().then((d) => alive && setDocs(d));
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

  const { shownFolders, shownDocs } = useMemo(() => {
    if (searching) {
      const q = query.trim().toLocaleLowerCase("ko");
      const hit = (s: string) => s.toLocaleLowerCase("ko").includes(q);
      return {
        shownFolders: [...view.folders.values()].filter((f) => hit(f.name)).sort((a, b) => byName(a.name, b.name)),
        shownDocs: sortDocs((docs ?? []).filter((d) => hit(d.title))),
      };
    }
    return {
      shownFolders: view.children(folderId),
      shownDocs: sortDocs((docs ?? []).filter((d) => docFolderOf.get(d.id) === folderId)),
    };
  }, [searching, query, view, folderId, docs, docFolderOf, sortDocs]);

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
    if (!selecting && !searching && folderId == null) return;
    return onBackPress(() => {
      if (selecting) setSelecting(false);
      else if (searching) setQuery("");
      else go(view.parentOf(folderId!));
    });
  }, [selecting, searching, folderId, view, go]);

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

  const docById = useMemo(() => new Map((docs ?? []).map((d) => [d.id, d])), [docs]);
  /** 새 문서 메뉴 (3D 회전 · 카드 모두 같은 항목) */
  const newDocItems: CarouselItem[] = [
    { id: "pdf", art: art("home-actions/pdf-new", theme), title: "PDF로 새 수업", desc: "수업 자료 PDF 열기", onSelect: () => pdfRef.current?.click() },
    { id: "blank", art: art("home-actions/note-blank", theme), title: "빈 노트", desc: "백지 한 장에서 시작", onSelect: () => void run("빈 노트", () => createBlankDoc()) },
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

  const confirmDelete = async (docIds: string[], folderIds: string[], mode: "keep" | "all") => {
    setDialog(null);
    setSelecting(false);
    setBusy("삭제");
    try {
      for (const id of docIds) await deleteDoc(id);
      const inside = await deleteFolders(folderIds, mode);
      const n = docIds.length + inside;
      showToast(n ? `문서 ${n}개${folderIds.length ? `와 폴더 ${folderIds.length}개` : ""}를 삭제했습니다` : "폴더를 삭제했습니다");
    } finally {
      setBusy(null);
    }
  };

  const menuGroups = (item: CardItem): MenuGroups => {
    const many = itemsFor(item);
    if (many.length > 1) {
      return [
        [
          { label: `${many.length}개 옮기기`, icon: <FolderInput size={18} />, onSelect: () => setDialog({ type: "move", ...split(many) }) },
          split(many).docIds.length > 0 && { label: `문서 ${split(many).docIds.length}개 표지`, icon: <Palette size={18} />, onSelect: () => setDialog({ type: "cover", docIds: split(many).docIds }) },
          split(many).docIds.length > 1 && { label: `문서 ${split(many).docIds.length}개 합치기`, icon: <Layers size={18} />, onSelect: () => askMerge(many) },
          { label: `${many.length}개 삭제`, icon: <Trash2 size={18} />, danger: true, onSelect: () => askDelete(many) },
        ],
      ];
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
      if (!folder) return [];
      return [
        [
          { label: "열기", icon: <FolderOpen size={18} />, onSelect: () => go(folder.id) },
          { label: "이름·색", icon: <Pencil size={18} />, onSelect: () => setDialog({ type: "editFolder", folder }) },
          { label: "옮기기", icon: <FolderInput size={18} />, onSelect: () => setDialog({ type: "move", docIds: [], folderIds: [folder.id] }) },
          select,
        ],
        [{ label: "삭제", icon: <Trash2 size={18} />, danger: true, onSelect: () => askDelete([item]) }],
      ];
    }
    const doc = docById.get(item.id);
    if (!doc) return [];
    return [
      [
        { label: "열기", icon: <FileText size={18} />, onSelect: () => onOpen(doc.id) },
        searching && {
          label: "폴더 열기",
          icon: <FolderOpen size={18} />,
          onSelect: () => go(docFolderOf.get(doc.id) ?? null),
        },
        { label: "이름 바꾸기", icon: <Pencil size={18} />, onSelect: () => setDialog({ type: "renameDoc", doc }) },
        { label: "표지", icon: <Palette size={18} />, onSelect: () => setDialog({ type: "cover", docIds: [doc.id] }) },
        { label: "옮기기", icon: <FolderInput size={18} />, onSelect: () => setDialog({ type: "move", docIds: [doc.id], folderIds: [] }) },
        { label: "내보내기", icon: <Share2 size={18} />, onSelect: () => onExport(doc) },
        { label: "PDF로 내보내기", icon: <FileDown size={18} />, onSelect: () => setDialog({ type: "pdf", doc }) },
        select,
      ],
      [{ label: "삭제", icon: <Trash2 size={18} />, danger: true, onSelect: () => askDelete([item]) }],
    ];
  };

  /** 한 개만 고른 채 연 메뉴(길게 누르기 v0.58.1): 항목을 고르면 선택도 끝낸다. 메뉴를 그냥 닫으면 계속 고를 수 있다 */
  const endSelectingAfter = (groups: MenuGroups): MenuGroups =>
    groups.map((g) =>
      g ? g.map((i) => (i ? { ...i, onSelect: () => (setSelecting(false), i.onSelect()) } : i)) : g,
    );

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
  const empty = docs && shownFolders.length === 0 && shownDocs.length === 0;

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
      <span className="sel-mark" aria-hidden="true">
        {selected.has(itemKey(item)) ? <CircleCheck size={22} /> : <Circle size={22} />}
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
        {/* 새 문서 메뉴(3D 회전 · 카드, v0.59) + 오른쪽 빈 곳에 최근 작업 */}
        <div className="home-top">
          {menuStyle === "carousel" ? (
            <ActionCarousel items={newDocItems} />
          ) : (
            <section className="home-actions" aria-label="새 문서">
              {newDocItems.map((it) => (
                <ActionCard key={it.id} artUrl={it.art} title={it.title} desc={it.desc} onClick={it.onSelect} />
              ))}
            </section>
          )}
          <RecentDocs docs={docs} covers={view.lib.covers} onOpen={onOpen} />
        </div>
        {here && !searching && (
          <p className="home-target">
            <FolderIcon color={here.color} size={16} /> 새 문서는 ‘{here.name}’ 폴더에 만듭니다
          </p>
        )}

        <section className="home-docs" aria-label="내 문서">
          <div className="home-bar">
            {searching ? (
              <div className="crumbs">
                <Search size={18} /> <strong>찾기 결과</strong>
                <small>{shownFolders.length + shownDocs.length}개</small>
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
              <button className={`tool-btn${selecting ? " on" : ""}`} aria-pressed={selecting} onClick={() => setSelecting(!selecting)}>
                <Icon name="select" size={18} /> 선택
              </button>
            </div>
          </div>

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
                : folderId
                  ? "이 폴더는 비어 있습니다. 위의 카드로 새 문서를 만들거나, 다른 문서를 길게 눌러 이 폴더로 끌어 오거나, 문서 메뉴(⋮)의 ‘옮기기’를 쓰세요."
                  : "아직 문서가 없습니다. 위에서 PDF로 새 수업을 만들거나, 구글 드라이브를 연결해 다른 기기의 문서를 받아 오세요."}
              </p>
            </div>
          )}

          <div className="doc-grid">
            {shownDocs.map((doc) => {
              const item: CardItem = { kind: "doc", id: doc.id };
              return (
                <article key={doc.id} className={cardClass("doc-card", item)} {...bind(item)}>
                  <button className="doc-open" onClick={() => activate(item)} aria-label={`${doc.title} ${selecting ? "선택" : "열기"}`}>
                    <DocCover doc={doc} choice={view.lib.covers[doc.id]} />
                    <span className="doc-info">
                      <strong>{doc.title}</strong>
                      <small>
                        {doc.pageCount}쪽 · {relativeTime(doc.updatedAt)}
                      </small>
                      {searching && <small className="doc-path">{pathLabel(docFolderOf.get(doc.id) ?? null)}</small>}
                    </span>
                  </button>
                  {cornerButton(item, doc.title)}
                </article>
              );
            })}
          </div>
        </section>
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
          groups={selecting && itemsFor(menu.item).length === 1 ? endSelectingAfter(menuGroups(menu.item)) : menuGroups(menu.item)}
          onClose={() => setMenu(null)}
        />
      )}

      {dialog?.type === "newFolder" && (
        <NameDialog
          title={here ? `‘${here.name}’ 안에 새 폴더` : "새 폴더"}
          initial={uniqueName(view, folderId, "새 폴더")}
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
          onMerge={(ids, title) => {
            setDialog(null);
            setSelecting(false);
            void run("합치기", async () => {
              const id = await mergeDocs(ids, title);
              showToast(`문서 ${ids.length}개를 ${josa(`‘${title}’`, "으로", "로")} 합쳤습니다. 원래 문서는 그대로 있습니다`);
              return id;
            });
          }}
        />
      )}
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

      {busy && (
        <div className="busy-overlay" role="status">
          <span className="spinner" aria-hidden="true" /> {busy} 중…
        </div>
      )}

      <input
        ref={pdfRef}
        type="file"
        accept="application/pdf,.pdf"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) run("PDF 열기", () => createDocFromPdf(file, file.name));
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

function ActionCard({ artUrl, title, desc, onClick }: { artUrl: string; title: string; desc: string; onClick: () => void }) {
  return (
    <button className="action-card" onClick={onClick}>
      <img className="action-art" src={artUrl} alt="" draggable={false} />
      <span className="action-text">
        <strong>{title}</strong>
        <small>{desc}</small>
      </span>
    </button>
  );
}

/**
 * 최근 작업 (v0.59, SPEC 6장): 홈 위쪽 오른쪽 빈 곳. 고친 때와 이 기기에서 연 때 중 나중 순서로 5개,
 * 맨 위는 "이어서" — 누르면 마지막으로 본 페이지에서 열린다
 */
function RecentDocs({ docs, covers, onOpen }: { docs: DocRecord[] | null; covers: Record<string, CoverChoice>; onOpen: (id: string) => void }) {
  const opened = useMemo(() => loadOpened(), [docs]);
  const list = useMemo(() => recentDocs(docs ?? [], opened), [docs, opened]);
  return (
    <aside className="recent-panel" aria-label="최근 작업">
      <header className="recent-head">
        <Clock size={16} /> 최근 작업
      </header>
      {docs && !list.length ? (
        <p className="recent-empty">문서를 열거나 고치면 여기서 바로 이어서 할 수 있습니다.</p>
      ) : (
        <ol className="recent-list">
          {list.map((d, i) => {
            const page = lastPageLabel(d);
            return (
              <li key={d.id}>
                <button type="button" className={`recent-item${i === 0 ? " first" : ""}`} onClick={() => onOpen(d.id)} aria-label={`${d.title} ${i === 0 ? "이어서 하기" : "열기"}`}>
                  <span className="recent-cover">
                    <DocCover doc={d} choice={covers[d.id]} />
                  </span>
                  <span className="recent-info">
                    <strong>{d.title}</strong>
                    <small>
                      {relativeTime(workedAt(d, opened))} · {page ? `${page}부터` : `${d.pageCount}쪽`}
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
