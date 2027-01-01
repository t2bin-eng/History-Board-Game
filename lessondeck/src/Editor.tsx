import {
  BookMarked,
  BookOpen,
  Headphones,
  Mic,
  Activity,
  Blinds,
  BookImage,
  BringToFront,
  Shapes,
  SkipForward,
  Crop,
  ImagePlus,
  Maximize2,
  Move,
  MoveUpRight,
  Paintbrush,
  SendToBack,
  Copy,
  CopyPlus,
  ExternalLink,
  Network,
  NotebookPen,
  Pencil,
  Scissors,
  Expand,
  ClipboardPaste,
  Eraser,
  Eye,
  EyeOff,
  Flashlight,
  FilePlus2,
  UnfoldVertical,
  LayoutTemplate,
  FileStack,
  Lasso,
  Link2,
  ListChecks,
  Minimize2,
  Minus,
  MousePointer2,
  Palette,
  PanelLeft,
  PenLine,
  PenTool,
  Pipette,
  Plus,
  Presentation,
  Ruler,
  Sparkles,
  Redo2,
  RotateCw,
  Rows3,
  Search,
  Share2,
  FileDown,
  History,
  ImageDown,
  Trash2,
  Tag,
  Type,
  Undo2,
  Lock,
  LockOpen,
  Timer,
  ChartSpline,
  DraftingCompass,
  Sigma,
  Film,
  Sticker as StickerIcon,
  KeyRound,
  Layers,
  Zap,
  Settings2,
  Languages,
  BookA,
  BookPlus,
  TextSelect,
  GitCommitHorizontal,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  addBox,
  boxesOf,
  boxLabel,
  boxPlainLabel,
  animBox,
  copyBoxes,
  formatBox,
  isDangling,
  DEFAULT_BOX_SIZE,
  LINK_COLOR,
  makeClip,
  pageNumberLabel,
  pasteBoxes,
  patchBox,
  removeBox,
  setBoxLink,
  stepBoxSize,
  type BoxClip,
} from "./doc/boxes";
import { clipCopiedAt, getClip, setClip, systemIsNewer, type AppClip, type InkClip, type PageClip, type StickerClip } from "./doc/clipboard";
import { newVeil } from "./doc/boxAnim";
import { pageAssetIds, pdfPagesUsed, planPaste } from "./doc/pageClip";
import {
  addStickers,
  copyStickers,
  freeSpot,
  newSticker,
  patchSticker,
  placePasted,
  removeSticker,
  reorderSticker,
  replaceSticker,
  stickerAssetIds,
  stickerHeight,
  togglePopup,
  stickersOf,
  MIN_STICKER_W,
} from "./doc/stickers";
import { normalizeUrl } from "./doc/html";
import { insertFiles, insertSummary, type InsertHost } from "./doc/insertFiles";
import { classifyFile } from "./doc/importKinds";
import { AUDIO_ACCEPT, IMAGE_ACCEPT, isAudioFile, isVideoFile, prepareImage, prepareVideo, VIDEO_ACCEPT } from "./doc/media";
import { addRecent, loadStickerPack, packAssetIn, packSvg, packWidth, parseRecent, pictureUrl } from "./doc/stickerPack";
import { linkPoster } from "./doc/videoPoster";
import type { VideoLink } from "./doc/videoLink";
import { insertPages, movePage, movePageTo, pageAfterRemoval, removePage, stepVisible } from "./doc/pages";
import {
  A4_PORTRAIT,
  ASPECT_PRESETS,
  basePageAspect,
  isInteractivePage,
  isWebPage,
  mediaAsset,
  newId,
  newPageId,
  pageAspect,
  type Asset,
  type BlankBackground,
  type BoxLink,
  type DocState,
  type PackRef,
  type Page,
  type Sticker,
  type TextBox,
  type BoxArrow,
  type BoxBorder,
  type MathSpec,
} from "./doc/types";
import { parseYouTube } from "./doc/youtube";
import { applyInk, type InkAction, type InkBook } from "./ink/history";
import { hueOf, labelOf, wordUnder } from "./doc/book";
import { englishWords, isEnglishTerm, isPlainWord, loadDict, readyDict } from "./lib/dict";
import { termOf } from "./lib/wordPick";
import { pdfRuns } from "./lib/markText";
import { bookFor } from "./store/bookStore";
import { infoOf, knownClasses } from "./store/docInfo";
import { docThumbPage, setDocThumbPage, useLibraryView } from "./store/library";
import { pageBaseImage, pageExportImage, pageFullImage, snapshotPage, thumbTarget, type PageImage } from "./view/pageSnapshot";
import { eraserTakes, inkColors, isColorTarget } from "./ink/eraser";
import { usePenSettings } from "./ink/usePenSettings";
import { STABILIZE_LEVELS, type StabilizeLevel } from "./ink/smoothing";
import { pickColorAt } from "./lib/eyedropper";
import { openUpdateDialog } from "./lib/appUpdate";
import { PEN_BUTTON_ACTIONS } from "./ink/penButton";
import type { InkTool, PenPreset, Stroke, Tool } from "./ink/types";
import type { PageSize } from "./ink/geometry";
import { safeFileName, shareOrDownload } from "./lib/files";
import { onPenDown, onSideButtonChange, palmActive, penButtonRecently, pointerKind } from "./lib/inputState";
import { hasShape, SHAPE_NAMES, shapeAt, shapeName, withShape, type ShapeCorrection, type ShapeTool } from "./ink/shapes";
import { shiftStroke } from "./ink/shift";
import {
  frameAffine,
  frameOf,
  lassoSelect,
  pasteAffine,
  recolorStrokes,
  recolorTool,
  reorderStrokes,
  replaceStrokes,
  rewidthStrokes,
  strokeAtPx,
  transformStrokes,
  type SelFrame,
  strokesBounds,
} from "./ink/selection";
import { HIGHLIGHTER_COLORS, PEN_COLORS } from "./ink/palette";
import { ShapePicker } from "./ui/ShapePicker";
import { TemplatePicker } from "./ui/TemplatePicker";
import { templateLabel } from "./doc/templates";
import { followDetour, stepSkipping, type Detour } from "./doc/detours";
import { addArrow, dropArrowsOf, flipArrow, moveArrowEnd, patchArrow, removeArrow, type ArrowTarget } from "./doc/arrows";
import { cleanToolFormat, newBoxFormat, type BoxFormat } from "./doc/boxFonts";
import { josa } from "./lib/josa";
import { art } from "./ui/art";
import { useTheme } from "./lib/theme";
import { DocInfoDialog } from "./ui/DocInfoDialog";
import { ThemeDialog } from "./ui/ThemeDialog";
import { NameDialog } from "./ui/FolderDialogs";
import { Icon } from "./ui/Icon";
import { ShapeEditor } from "./view/ShapeEditor";
import { SelectionEditor } from "./view/SelectionEditor";
import { CutFloat } from "./view/CutFloat";
import { useScissors } from "./view/useScissors";
import { type Frame, frameOf as cutFrameOf, hasShape as hasCutShape, moveStrokes } from "./doc/pageCut";
import { canGrow, type GrowSide } from "./doc/pageGrow";
import { GrowPanel } from "./ui/GrowPanel";
import { boxTaggable, collectTagged, knownTags, objectTagText, retag, stickerKind, stickerTaggable, tagCounts, TAGGED_KINDS, tagsIn, tagsToast, type TagItem } from "./doc/objectTags";
import { areaAround, FN_KINDS, fnOf, fnSvg, progressOf, studiedVeils, veilsUnder, type Area } from "./doc/stickerFn";
import { FnCard } from "./ui/FnCard";
import { FoldCard } from "./ui/FoldCard";
import { preparePenSound, quietPenSound, usePenSound } from "./ink/penSound";
import { kindOf } from "./ink/penTexture";
import { TwinCard } from "./ui/TwinCard";
import { TwinPicker } from "./ui/TwinPicker";
import { twinArea, twinPlaces, untwin } from "./doc/twins";
import { TwinLayer } from "./view/TwinLayer";
import { useMindMap } from "./view/useMindMap";
import { canHoldTwin, useTwins } from "./view/useTwins";
import { ScratchPad, type PadInk } from "./ui/ScratchPad";
import { clearSpot, openPad, setPadPrefs, usePadPrefs } from "./lib/scratchPad";
import { FoldLayer } from "./view/FoldLayer";
import { useFolds } from "./view/useFolds";
import { AreaBanner, AreaPicker } from "./view/AreaPicker";
import { WordPicker } from "./view/WordPicker";
import { WordPickPanel } from "./ui/WordPickPanel";
import { useWordPick } from "./ui/useWordPick";
import { fnIcon, FnLayer } from "./view/FnLayer";
import { PinBoard } from "./view/PinBoard";
import { useStickerFns } from "./view/useStickerFns";
import { goToPlace, landAt, onGoTo, takeLanding, type Place } from "./lib/goTo";
import { ReplayInk } from "./view/ReplayInk";
import { diffInk } from "./ink/inkLog";
import { flushInkLog, inkLogOn, pruneInkLog, recordInk } from "./store/inkLogStore";
import { canQuiz, type QuizItem } from "./doc/veilQuiz";
import { canCut, visibleAt } from "./doc/pageCut";
import {
  ANSWER_LAYER,
  boxToLayer,
  classHidden,
  fullAction,
  hidesLayer,
  LAYER_IDS,
  layerCounts,
  layerInfo,
  layerOf,
  LAYERS,
  pastedLayer,
  readClassLayers,
  shownPage,
  stickerToLayer,
  toLayer,
  usesLayers,
  visibleStrokes,
  withLayer,
  writingLayer,
  type LayerId,
  type LayerMask,
} from "./doc/layers";
import { foldedInk, foldedMask, foldInk, foldsOf, isOpen, plain, withoutFolds } from "./doc/folds";
import { closeClassScreen, openClassScreen, stepAside, useClassScreen } from "./class/classLink";
import { useClassFeed } from "./class/useClassFeed";
import { LayerDot, LayerPanel } from "./ui/LayerPanel";
import { SpaceEditor } from "./view/SpaceEditor";
import { shiftDown, strokesBelow } from "./ink/spacing";
import { ScrollView } from "./view/ScrollView";
import { loadViewMode, saveViewMode, type ViewMode } from "./view/viewMode";
import { fingerOperatesWeb, isNativeApp, showToast } from "./lib/platform";
import { AI_APPS, captureShownPage, lastAiApp, rememberAiApp, shareToAi, type AiAppId } from "./lib/aiShare";
import { AI_SHOT_ID, type AiRequest } from "./doc/aiScratch";
import { AiBar, AiIcon } from "./ui/AiBar";
import { usePersistentFlag } from "./lib/usePersistentFlag";
import { collectAssets, importAssets } from "./store/assetTransfer";
import { takeTagged, usedTags } from "./store/tagStore";
import { appendRecording, deleteAsset, getDoc, putAsset, saveDocTools, saveInk, saveManifest, setThumb, toManifest, type OpenedDoc } from "./store/docStore";
import { duplicateDoc } from "./store/create";
import { clearPending, pauseRecording, pendingRecording, recorderState, resumeRecording, startRecording, stopRecording, useRecorder, type RecResult } from "./lib/recorder";
import { clock, recordingTitle } from "./lib/recordings";
import { RecordBar, RecordingsPanel } from "./ui/RecordingPanel";
import { defaultTools, makeTools, saveLastTools, sameTools } from "./doc/docTools";
import { buildPdf, hasVeils, pdfPages } from "./view/pdfExport";
import type { CollectTab } from "./ui/CollectDialog";
import type { TimeDraft } from "./ui/TimelineForm";
import { PdfExportDialog, TagDialog, type PdfChoice } from "./ui/DocDialogs";
import { readSystemClipboard, systemClipStamp, type SystemClip } from "./lib/systemClipboard";
import { exportProject, PROJECT_EXT } from "./store/projectFile";
import { AddPageMenu } from "./ui/AddPageMenu";
import { onBackPress } from "./lib/nativeShell";
import { openExternal } from "./lib/webFrames";
import { DebugPanel } from "./ui/DebugPanel";
import { IconButton } from "./ui/IconButton";
import { DocTabs } from "./ui/DocTabs";
import { PenWheel } from "./ui/PenWheel";
import { PEN_HOVER_KEY } from "./ui/PenHoverTip";
import { ClassTools } from "./ui/ClassTools";
import { SearchPanel } from "./ui/SearchPanel";
import { MathPanel } from "./ui/MathPanel";
import { InstrumentLayer } from "./view/InstrumentLayer";
import { changeTool, getMathTools, INSTRUMENTS, placeTool, setMathTools, useMathTools, type Instrument } from "./lib/mathTools";
import { hinge, pxPerCm } from "./math/instruments";
import { FORMULA_EM } from "./math/formula";
import { setClassTools, useClassTools } from "./lib/classTools";
import { openSearch, setSearch, useSearch } from "./lib/webSearch";
import { ContextMenu, type MenuItem, type MenuGroups, type MenuRow } from "./ui/ContextMenu";
import { LinkDialog } from "./ui/LinkDialog";
import { ImportProgress, showImport } from "./ui/ImportProgress";
import { ScanDialog } from "./ui/ScanDialog";
import { readSetting, StickerPicker, STICKER_RECENT_KEY } from "./ui/StickerPicker";
import { VideoDialog } from "./ui/VideoDialog";
import { docFrameUrls } from "./lib/shortLinks";
import { HandCalibration, type HandApply } from "./ui/HandCalibration";
import { BOUNCE_LABELS, gammaWord, loadHandProfile, onHandProfile, palmText, saveHandProfile, SMALL_PX, TRIM_LABELS, type HandProfile } from "./ink/handProfile";
import { clearLearn } from "./ink/handLearn";
import { loadLetters, onLetters, saveLetters, TIDY_LABELS, type TidyLevel } from "./ink/handShapes";
import { PagePanel } from "./ui/PagePanel";
import { PenPalette } from "./ui/PenPalette";
import { editSpans, normalizeSpans, paintSpans } from "./doc/textSpans";
import { ToolSettings } from "./ui/ToolSettings";
import { BoxLayer } from "./view/BoxLayer";
import type { LongPress } from "./view/PageView";
import { PageView } from "./view/PageView";
import { StickerEditor } from "./view/StickerEditor";
import { shownBox } from "./view/stickerGeometry";
import { usedAreas } from "./view/usedAreas";
import { boxRectPx } from "./view/boxGeometry";
import { StickerLayer } from "./view/StickerLayer";
import { SPOTLIGHT_SIZES } from "./view/Spotlight";
import { PopupLayer, type PopupInk } from "./view/PopupLayer";
import { InkCanvas } from "./ink/InkCanvas";
import { fittedSize, measureFor } from "./view/textMeasure";
import { heightForSize } from "./doc/textLayout";

// 수식·그래프 창은 열 때만 부른다 (v0.80, 수식 창은 약 2.4MB)
const FormulaDialog = lazy(() => import("./ui/FormulaDialog"));
const GraphDialog = lazy(() => import("./ui/GraphDialog"));
const VeilQuiz = lazy(() => import("./ui/VeilQuiz"));
const TimeMachine = lazy(() => import("./ui/TimeMachine"));
const CollectDialog = lazy(() => import("./ui/CollectDialog"));
const BookDialog = lazy(() => import("./ui/BookDialog"));
const WordBookDialog = lazy(() => import("./ui/WordBookDialog"));
const MindMapDialog = lazy(() => import("./ui/MindMapDialog"));
const TimelineDialog = lazy(() => import("./ui/TimelineDialog"));

type Popover =
  | { kind: "preset"; id: string; left: number; top: number }
  | { kind: "eraser"; left: number; top: number }
  /** 도형 고르기 (고르면 도형 모드) */
  | { kind: "shapes"; left: number; top: number; solids?: true }
  /** 수학 도구 (v0.80) */
  | { kind: "math"; left: number; top: number }
  /** 빈 페이지 바탕 바꾸기 (v0.45) */
  | { kind: "template"; pageId: string; left: number; top: number }
  | null;
/** 고른 파일을 어디에 (v0.82): 무엇이든·사진·동영상은 페이지로, 스티커 그림·동영상 스티커는 지금 페이지 위에 */
type FileTarget = { kind: "any" | "image" | "video" | "sticker" | "videoPopup" | "videoBig"; index: number; at?: { x: number; y: number } };

const NO_STROKES: Stroke[] = [];
/** 페이지 구성 저장을 이만큼 모았다가 한 번에 쓴다 */
const MANIFEST_SAVE_DELAY = 400;
/** 스티커 그림은 긴 변을 이만큼까지 줄여 보관한다 */
const STICKER_MAX_SIDE = 2048;
/** 다른 앱의 글로 새 페이지를 만들 때 담는 글 길이 */
const NEW_PAGE_TEXT_MAX = 5000;

/** 앱 안 클립보드에 담은 것과 다른 앱에서 복사했을 수 있는 때의 앞뒤를 가리는 순번 */
let clipboardSeq = 0;
const nextSeq = () => ++clipboardSeq;

const ACCEPT: Record<FileTarget["kind"], string> = {
  // 안드로이드는 .hwp 같은 확장자를 몰라 회색으로 막으므로 모두 고를 수 있게 하고 고른 뒤에 가린다
  any: "*/*",
  image: IMAGE_ACCEPT,
  video: `${VIDEO_ACCEPT},${AUDIO_ACCEPT}`,
  sticker: IMAGE_ACCEPT,
  videoPopup: `${VIDEO_ACCEPT},${AUDIO_ACCEPT}`,
  videoBig: `${VIDEO_ACCEPT},${AUDIO_ACCEPT}`,
};

interface Props {
  opened: OpenedDoc;
  onHome: () => void;
  /** 화면 문서가 바뀔 때마다 (닫을 때 PDF·object URL 정리용) */
  onDocChange: (doc: DocState) => void;
  /** 상단 바 오른쪽에 붙일 것 (동기화 상태 버튼) */
  headerExtra?: ReactNode;
  /** AI로 보내기 (v0.31): 보고 있는 페이지로 AI 창을 연다 */
  onAi?: (req: AiRequest) => void;
  /** 이 화면이 AI 창이다 (저장하지 않는 임시 문서, SPEC 5장) */
  ai?: { onClose: () => void };
  /** AI 창에서 돌아올 때 강의 모드였으면 그대로 */
  resumeLecture?: boolean;
  /** 문서 탭 (v0.67): 다른 문서 열기 (이 문서는 저장하고 닫는다). 없으면 탭 줄 없음 */
  onOpenDoc?: (docId: string) => void;
}

/**
 * 글을 쓰는 중이거나 창(수식·그래프·링크 등)이 떠 있어 자판·클립보드를 페이지가 가로채면 안 되는지.
 * 0.80까지는 "수식 고치기" 창에서 백스페이스를 누르면 뒤에 고른 스티커가 지워졌다
 */
const keysTaken = (e: Event) =>
  !!(e.target as Element)?.closest?.("input, textarea, [contenteditable], math-field") || !!document.querySelector(".modal-backdrop");

function lastPageKey(docId: string) {
  return `lessondeck.lastPage.${docId}`;
}

function initialPageId(doc: DocState): string {
  try {
    const saved = localStorage.getItem(lastPageKey(doc.id));
    if (saved && doc.pages.some((p) => p.id === saved)) return saved;
  } catch {
    // 저장소를 못 쓰면 첫 페이지부터
  }
  return doc.pages.find((p) => !doc.hidden.includes(p.id))?.id ?? doc.pages[0]?.id ?? "";
}

// 문서 하나를 열어 판서하는 화면
export function Editor({ opened, onHome, onDocChange, headerExtra, onAi, ai, resumeLecture, onOpenDoc }: Props) {
  // 테마 (v0.49): 바뀌면 그림·아이콘을 다시 그린다
  const theme = useTheme();
  /** 테마 고르기 창 (v0.49) */
  const [themeOpen, setThemeOpen] = useState(false);
  /** 문서 정보 창 (v0.81): 메모 · 학반별 진도 */
  const [infoOpen, setInfoOpen] = useState(false);
  /** 페이지 늘리기 창 (v1.1) */
  const [growOpen, setGrowOpen] = useState(false);
  /** 필기 타임머신 (v1.3): 여는 동안은 읽기 모드. before = 열기 전에도 읽기 모드였는지 */
  const [timeOpen, setTimeOpen] = useState<{ before: boolean } | null>(null);
  /** 베일 형성평가 (v1.1) */
  const [quizOpen, setQuizOpen] = useState(false);
  const closeGrow = useCallback(() => setGrowOpen(false), []);
  const classToolsOpen = useClassTools().open;
  const mathOut = useMathTools().tools.length > 0;
  /** 수식·그래프 창 (v0.80): 새로 넣기(at: 가운데로 둘 자리)나 고치기(id) */
  const [mathDialog, setMathDialog] = useState<{ kind: MathSpec["kind"]; id?: string; at?: { x: number; y: number } } | null>(null);
  /** PDF로 내보내기 창 (v0.58) */
  const [pdfOpen, setPdfOpen] = useState(false);
  /** AI 창: 기기 저장소에 아무것도 쓰지 않는다 */
  const aiMode = !!ai;
  const storeAsset = (docId: string, id: string, blob: Blob) => (aiMode ? Promise.resolve() : putAsset(docId, id, blob));
  const [doc, setDoc] = useState<DocState>(opened.doc);
  useEffect(() => {
    onDocChange(doc);
  }, [doc, onDocChange]);
  const [currentId, setCurrentId] = useState(() => initialPageId(opened.doc));
  const [ink, setInk] = useState<InkBook>(opened.ink);
  const [pdfRenderMs, setPdfRenderMs] = useState<number | null>(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  const inkRef = useRef(ink);
  inkRef.current = ink;
  const currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;

  /** 문서 기본 서식 (v0.58): 이 문서에서 마지막으로 쓴 펜·지우개·글상자 설정 (없으면 이 기기에서 마지막으로 쓴 것) */
  const [startTools] = useState(() => opened.tools ?? defaultTools());
  /** 펜 바·지우개 설정 (v0.40: ink/usePenSettings로 떼어 냄) */
  const {
    presets,
    setPresets,
    activePresetId,
    setActivePresetId,
    activePreset,
    lastByTool,
    setLastByTool,
    penButton,
    setPenButton,
    eraserSize,
    setEraserSize,
    eraserTarget,
    setEraserTarget,
    eraserTargetLabel,
    eraserMode,
    setEraserMode,
    stabilize,
    setStabilize,
    recentColors,
    rememberColor,
  } = usePenSettings(startTools);
  /** 스포이트로 색을 고르는 중 (v0.42): 다 고르면 그 펜 설정 창을 같은 자리에 다시 연다 */
  const [eyedrop, setEyedrop] = useState<{ presetId: string; left: number; top: number } | null>(null);
  // 고른 펜이 형광펜이면 형광펜으로 연다 (v0.58)
  const [tool, setTool] = useState<Tool>(() => activePreset.tool);
  const presetToolRef = useRef(activePreset.tool);
  presetToolRef.current = activePreset.tool;
  /** S펜 버튼을 누르고 있는지 (inputState) */
  const [sideDown, setSideDown] = useState(false);
  /** 버튼 동작이 지우개일 때만 버튼을 누르는 동안 지우개 표시 */
  const sideEraser = sideDown && penButton === "eraser";
  const [popover, setPopover] = useState<Popover>(null);
  /** 펜 원형 메뉴 (v0.67): 연 자리 (화면 좌표) */
  const [wheel, setWheel] = useState<{ x: number; y: number } | null>(null);
  /** 내 필기에 맞추기 (v0.72): 화면 열림 · 이 기기의 필기 프로필(필압 곡선) */
  const [handCalib, setHandCalib] = useState(false);
  const [handProfile, setHandProfileState] = useState<HandProfile | null>(loadHandProfile);
  // 평소 필기로 맞춘 필압 곡선이 설정 창 요약에 바로 보이게 (v0.74)
  useEffect(() => onHandProfile(setHandProfileState), []);
  /** 배운 글씨가 있는지 (v1.7): 있을 때만 설정 창에 "내 글씨로 다듬기" */
  const [hasLetters, setHasLetters] = useState(() => !!loadLetters());
  useEffect(() => onLetters((l) => setHasLetters(!!l)), []);
  // 도구·페이지가 바뀌면 닫는다 (다시 펜으로 왔을 때 저절로 열려 있지 않게)
  useEffect(() => setWheel(null), [tool, currentId]);
  const [addMenu, setAddMenu] = useState<{ index: number; left: number; top: number } | null>(null);
  const [fingerDraw, setFingerDraw] = usePersistentFlag("lessondeck.fingerDraw", false);
  /** 보기 (v0.44): 이어 보기(세로 스크롤, 기본) · 한 장씩. 강의 모드는 늘 한 장씩 */
  const [viewMode, setViewModeState] = useState<ViewMode>(loadViewMode);
  const setViewMode = (m: ViewMode) => {
    setViewModeState(m);
    saveViewMode(m);
  };
  /** 웹 페이지 판서 모드에서 펜은 판서, 손가락은 웹앱 조작 (v0.35, 안드로이드 앱 · 손가락 필기 끔) */
  const fingerWeb = fingerOperatesWeb && !fingerDraw;
  const fingerWebRef = useRef(fingerWeb);
  fingerWebRef.current = fingerWeb;
  /**
   * 웹앱·동영상 페이지: 조작 ↔ 판서. 펜은 판서·손가락은 조작이 되는 앱(v0.35)은 판서 모드로 열고 다른 페이지로 넘어가도 고른 모드 그대로,
   * 그 밖에는 조작 모드로 열고 다른 페이지로 넘어가면 조작으로 돌아간다.
   */
  const [webMode, setWebMode] = useState<"interact" | "ink">(() => (fingerWeb ? "ink" : "interact"));
  const [lowLatency, setLowLatency] = usePersistentFlag("lessondeck.lowLatency", true);
  /** 도형 보정(긋다 멈추면 도형·직선)·필기 보정(뗄 때 글씨를 반듯하게) */
  const [straighten, setStraighten] = usePersistentFlag("lessondeck.straighten", true);
  /** 도형 보정을 하는 때 (v0.68): 뗄 때마다 (0.67까지 도형 모드 "자동") · 아니면 멈추면 */
  const [shapeLift, setShapeLift] = usePersistentFlag("lessondeck.shapeLift", false);
  /** 펜 띄워 미리보기 (v0.69, ui/PenHoverTip이 기기 설정을 읽음) */
  const [penHover, setPenHover] = usePersistentFlag(PEN_HOVER_KEY, true);
  // 펜 두 번 톡 → 펜 원형 메뉴 켜고 끄기 (v0.70.1, SPEC 5장 lessondeck.penDoubleTap)
  const [penDoubleTap, setPenDoubleTap] = usePersistentFlag("lessondeck.penDoubleTap", true);
  const shapeCorrection: ShapeCorrection = !straighten ? "off" : shapeLift ? "lift" : "hold";
  const shapeOnLift = shapeCorrection === "lift";
  // 필기 보정 (v0.55부터 기본 끔, 새 키 — 펜을 뗄 때 글씨가 바뀌어 보정이 세다는 의견. 삼성노트처럼 쓴 그대로)
  const [beautify, setBeautify] = usePersistentFlag("lessondeck.beautify2", false);
  /** 필압 끄기 — 모든 펜 (v0.78, SPEC 5장 lessondeck.pressureOff): 펜·문서와 상관없이 같은 굵기로 */
  const [pressureOff, setPressureOff] = usePersistentFlag("lessondeck.pressureOff", false);
  const evenPen = activePreset.tool === "pen" && (pressureOff || !!activePreset.fixedWidth);
  /** 화면에 보일 펜: 모든 펜에서 필압을 껐으면 고른 굵기로 (펜 값은 그대로) */
  const shownPreset = (p: PenPreset): PenPreset => (pressureOff && p.tool === "pen" && !p.fixedWidth ? { ...p, fixedWidth: true } : p);
  const [debugOpen, setDebugOpen] = usePersistentFlag("lessondeck.debugOpen", false);
  const [pagePanelOpen, setPagePanelOpen] = usePersistentFlag("lessondeck.pagePanel", true);
  const [paletteOpen, setPaletteOpen] = usePersistentFlag("lessondeck.penPalette", true);
  /** 웹 페이지(HTML·주소·유튜브)별 새로고침 횟수 */
  const [webReloads, setWebReloads] = useState<Record<string, number>>({});
  /** 텍스트 모드: 페이지를 누르면 글상자, 상자를 누르면 고르기·고치기·링크 */
  const [textMode, setTextMode] = useState(false);
  /** 베일 그리기 (v0.28): 텍스트 모드에서 끌어서 가릴 곳을 덮는다 */
  const [veilMode, setVeilMode] = useState(false);
  useEffect(() => {
    if (!textMode) setVeilMode(false);
  }, [textMode]);
  const [selectedBox, setSelectedBox] = useState<string | null>(null);
  const [editingBox, setEditingBox] = useState<string | null>(null);
  /** 링크 걸기 창. created: "링크 만들기"로 방금 만든 상자 (취소하면 지우고 원래 모드로) */
  const [linkDialog, setLinkDialog] = useState<{ boxId: string; created: boolean; wasTextMode?: boolean } | null>(null);
  // 새 글상자 서식 (v0.58부터 문서 기본 서식으로 시작)
  const [textColor, setTextColor] = useState(startTools.box.color);
  /** 새 글상자 배경 (기본 자동: 글자가 잘 보이는 색). 상자에서 고르면 다음 상자도 그 배경 */
  const [boxBg, setBoxBg] = useState<string | undefined>(startTools.box.bg);
  /** 새 글상자 테두리 (상자에서 고르면 다음 상자도) */
  const [boxBorderStyle, setBoxBorderStyle] = useState<BoxBorder | undefined>(startTools.box.border);
  /** 지난번에 고른 글상자 서식·글자 크기 (다음 새 상자에도, v0.25) */
  const [boxFormat, setBoxFormat] = useState<BoxFormat>(startTools.box.format ?? {});
  const [boxSize, setBoxSize] = useState(startTools.box.size);
  /** 화살표로 잇는 중인 시작 상자 / 고른 화살표 (텍스트 모드) */
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [selectedArrow, setSelectedArrow] = useState<string | null>(null);
  /** 길게 누르기·더보기 메뉴 */
  const [menu, setMenu] = useState<
    | { kind: "box"; x: number; y: number; boxId: string }
    | { kind: "sticker"; x: number; y: number; stickerId: string }
    | { kind: "shape"; x: number; y: number; strokeId: string }
    | { kind: "page"; x: number; y: number; at?: { x: number; y: number }; /** 누른 자리의 PDF 영어 낱말 (v1.12) */ word?: string }
    | { kind: "pageItem"; x: number; y: number; pageId: string }
    | { kind: "more"; x: number; y: number }
    | null
  >(null);
  /** 고른 도형 획 (손잡이로 크기·회전·옮기기) / 끄는 중의 모양 */
  const [selectedShape, setSelectedShape] = useState<string | null>(null);
  /**
   * 올가미로 고른 필기 (v0.43): 페이지, 획 id, 틀(화면에 보이는 좌표의 페이지 px), 고를 때·고친 뒤의 획(다른 데서 바뀌면 — 실행 취소·지우개 — 놓는다).
   * dragging이면 끄는 중이라 캔버스에서 빼고 고치는 화면이 바뀐 모양을 보여 준다
   */
  const [selection, setSelection] = useState<{ pageId: string; ids: string[]; frame: SelFrame; refs: Stroke[] } | null>(null);
  const [selDragging, setSelDragging] = useState(false);
  /** 여백 넣기 (v0.46): 가로줄 자리(화면에 보이는 좌표의 페이지 px)와, 끄는 중 캔버스에서 뺄 획 */
  const [spacer, setSpacer] = useState<{ pageId: string; y: number } | null>(null);
  const [spaceHide, setSpaceHide] = useState<string[] | null>(null);
  const [shapeDraft, setShapeDraft] = useState<Stroke | null>(null);
  /** 도형 모드: 고른 도형을 펜으로 끌어 그리기 (auto: 그린 획을 뗄 때 알아봄). 펜·형광펜·지우개·텍스트를 고르면 끝 */
  const [shapeTool, setShapeTool] = useState<ShapeTool | null>(null);
  /** 복사·잘라낸 글상자·스티커·페이지 (문서를 바꿔도 남음) */
  const [clip, setClipState] = useState<AppClip | null>(getClip);
  const boxClip = clip?.kind === "boxes" ? clip.clip : null;
  /** 앱 안 클립보드에 담은 때와, 앱을 떠났거나(다른 앱에서 복사했을 수 있음) 앱 안 입력칸에서 복사한 때 (순번) */
  const clipSeq = useRef(0);
  const leaveSeq = useRef(0);
  /** 고른 이미지 스티커, 자르는 중인지, 끄는 중의 모양 */
  const [selectedSticker, setSelectedSticker] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);
  const [liveSticker, setLiveSticker] = useState<Sticker | null>(null);
  /** 메뉴의 "꾸미기"로 골랐을 때 꾸미기 창을 바로 연다 */
  const [stickerStyleReq, setStickerStyleReq] = useState(0);
  /** 강의 모드: 도구 막대·페이지 바를 숨기고 페이지를 화면 가득 */
  const [lecture, setLecture] = useState(!!resumeLecture);
  /** 스포트라이트 (v0.28, 강의 모드): 켜짐 · 크기 단계 (기기에 기억) */
  const [spotOn, setSpotOn] = useState(false);
  const [spotStep, setSpotStep] = useState(() => {
    try {
      const v = Number(localStorage.getItem("lessondeck.spotlight"));
      return Number.isInteger(v) && v >= 0 && v < SPOTLIGHT_SIZES.length && localStorage.getItem("lessondeck.spotlight") != null ? v : 2;
    } catch {
      return 2;
    }
  });
  const stepSpot = (d: 1 | -1) =>
    setSpotStep((v) => {
      const next = Math.max(0, Math.min(SPOTLIGHT_SIZES.length - 1, v + d));
      try {
        localStorage.setItem("lessondeck.spotlight", String(next));
      } catch {
        // 저장이 막혀 있어도 이번에는 그대로
      }
      return next;
    });
  /** 이번 강의 모드에서 펼친 애니메이션 글상자 (v0.26). 강의 모드를 시작할 때마다 모두 접힘 */
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set());
  const lectureRef = useRef(lecture);
  lectureRef.current = lecture;
  // 강의 모드: 페이지 링크로 보고 돌아온 쪽은 다음·이전으로 넘길 때 건너뛴다 (화면 위 단추로 켜고 끔, 기기에 저장)
  const [skipLinked, setSkipLinked] = usePersistentFlag("lessondeck.skipLinkedPages", true);
  const skipLinkedRef = useRef(skipLinked);
  skipLinkedRef.current = skipLinked;
  const detours = useRef<Detour[]>([]);
  const [seenViaLink, setSeenViaLink] = useState<string[]>([]);
  const seenRef = useRef(seenViaLink);
  seenRef.current = seenViaLink;
  /** 강의 모드에 들어가며 브라우저 전체 화면을 켰는지 (나올 때 같이 끈다) */
  const lectureFs = useRef(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const fileTarget = useRef<FileTarget>({ kind: "any", index: 0 });
  // 문서 스캔 (v0.70): 카메라 입력 · 앨범 입력 → 스캔 화면 → 그림 페이지
  const scanCamRef = useRef<HTMLInputElement>(null);
  const scanPickRef = useRef<HTMLInputElement>(null);
  const scanIndex = useRef(0);
  const [scan, setScan] = useState<{ file: File; index: number } | null>(null);
  // 읽기 모드 (v0.70, SPEC 6장 "읽기 모드"): 펜·손가락으로 써지지 않고 고칠 수 없다 — 넘기기·확대·링크·팝업 그림 보기만. 저장하지 않는다 (문서를 열 때마다 쓰기)
  const [reading, setReading] = useState(false);
  const readingRef = useRef(false);
  readingRef.current = reading;
  const [fileAccept, setFileAccept] = useState(ACCEPT.any);

  const pageIndex = Math.max(
    0,
    doc.pages.findIndex((p) => p.id === currentId),
  );
  const currentPage: Page | undefined = doc.pages[pageIndex];
  const pageInk = currentPage ? ink[currentPage.id] : undefined;
  // ── 필기 레이어 (v1.6, SPEC 5장 "필기 레이어") ──
  // 온 필기는 pageInk.present에 그대로 있고, 화면·지우개·올가미는 감춘 레이어를 뺀 strokes만 본다. 고친 것은 inkAction이 감춘 획과 다시 합친다
  /** 쓰려고 고른 레이어 */
  const [layerPick, setLayerPick] = useState<LayerId>(1);
  /** 내 화면에서 감춘 레이어 (저장하지 않음: 다시 열면 모두 보임) */
  const [myHidden, setMyHidden] = useState<LayerMask>(0);
  /** 지우개·올가미는 지금 레이어만 */
  const [layerOnly, setLayerOnly] = useState(false);
  /** 정답을 공개한 쪽 (저장하지 않음) */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set());
  const answeredRef = useRef(answered);
  answeredRef.current = answered;
  const [layersOpen, setLayersOpen] = useState(false);
  const closeLayers = useCallback(() => setLayersOpen(false), []);
  const classLayers = useMemo(() => readClassLayers(doc.classLayers), [doc.classLayers]);
  /** 이 화면이 곧 교실 화면인지: 강의 모드인데 교실 화면을 따로 띄우지 않았다 */
  const cls = useClassScreen();
  /** 웹앱·동영상 쪽에서는 안드로이드의 교실 화면이 비켜 이 태블릿을 그대로 비춘다 (SPEC 6장 "교실 화면") */
  const aside = isNativeApp && cls.on && !aiMode && isInteractivePage(currentPage);
  const mirrored = !aiMode && ((lecture && !cls.on) || aside);
  /** 접히는 필기 (v1.8): 접힌 것은 감춘 레이어처럼 다룬다 */
  const folds = useFolds({ doc, docRef, inkRef, setDoc, setInk, passing: lecture || reading });
  /** 필기 분신 (v1.9): 한 곳을 고치면 다른 쪽의 같은 필기도 */
  const twinTold = useRef(false);
  const twins = useTwins({
    doc,
    ink,
    docRef,
    inkRef,
    setDoc,
    setInk,
    off: aiMode,
    onSpread: (ids) => {
      // 처음 한 번만 알린다 (그 뒤로는 표시가 반짝인다)
      if (twinTold.current || lecture) return;
      twinTold.current = true;
      showToast(`${ids.map((id) => pageNumberLabel(docRef.current.pages, docRef.current.hidden, id)).join("·")}의 분신도 함께 고쳤습니다`);
    },
  });
  const joinRef = useRef((_: string, __: Stroke[], next: Stroke[]) => next);
  joinRef.current = (pageId, prev, next) => folds.join(pageId, prev, twins.join(pageId, prev, next));
  const hiddenLayers = (pageId: string): LayerMask => (mirrored ? classHidden(classLayers, answered.has(pageId)) : myHidden);
  const hiddenIn = (pageId: string): LayerMask => folds.mask(hiddenLayers(pageId), pageId);
  const hiddenInRef = useRef(hiddenIn);
  hiddenInRef.current = hiddenIn;
  /** 개념 관계도 (v1.9): 두 필기 사이의 선 */
  const [mapOpen, setMapOpen] = useState(false);
  const mind = useMindMap({
    docRef,
    inkRef,
    setDoc,
    setInk,
    hiddenRef: hiddenInRef,
    quiet: aiMode || lecture || reading,
    onLinked: () => showToast("두 필기가 개념 관계도에 이어졌습니다", { label: "보기", run: () => setMapOpen(true) }),
  });
  const watchLink = mind.watch;
  const pageHidden = currentPage ? hiddenIn(currentPage.id) : 0;
  const layer = writingLayer(layerPick, pageHidden);
  const layerRef = useRef({ layer, only: layerOnly });
  layerRef.current = { layer, only: layerOnly };
  /** 지금 화면에 보이는 필기 (감춘 레이어를 뺀 것) */
  const seenInk = (pageId: string): Stroke[] => visibleStrokes(inkRef.current[pageId]?.present ?? NO_STROKES, hiddenInRef.current(pageId));
  const seenPage = (page: Page): Page => shownPage(page, hiddenInRef.current(page.id));
  /** 새로 만든 글상자·스티커는 지금 레이어에 */
  const onLayer = <T extends { layer?: number }>(x: T): T => toLayer(x, layerRef.current.layer);
  const layerTag = (): { layer?: number } => onLayer({});
  /** 붙여 넣는 것 (doc/layers pastedLayer) */
  const pastedHere = <T extends { layer?: number }>(x: T): T => pastedLayer(x, layerRef.current.layer, hiddenInRef.current(currentIdRef.current));
  const strokes = visibleStrokes(pageInk?.present ?? NO_STROKES, pageHidden);
  const [classFollow, setClassFollow] = useState(() => localStorage.getItem("lessondeck.classFollow") !== "0");
  const [classBlank, setClassBlank] = useState(false);
  /** 크게 연 팝업 그림 (교실 화면에도 같이) */
  const [popupOpen, setPopupOpen] = useState<{ pageId: string; id: string } | null>(null);
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  // 도형을 끄는 동안은 원래 획을 빼고 그린다 (고치는 화면이 바뀐 모양을 보여 준다)
  // 올가미로 고른 필기를 끄는 동안도 (v0.43)
  const canvasStrokes = useMemo(() => {
    let out = shapeDraft ? strokes.filter((s) => s.id !== shapeDraft.id) : strokes;
    if (selDragging && selection) {
      const ids = new Set(selection.ids);
      out = out.filter((s) => !ids.has(s.id));
    }
    if (spaceHide?.length) {
      const ids = new Set(spaceHide);
      out = out.filter((s) => !ids.has(s.id));
    }
    return out;
  }, [strokes, shapeDraft, selDragging, selection, spaceHide]);
  const erasing = tool === "eraser" || sideEraser;
  /** S펜 버튼 형광펜(v0.33)으로 쓸 형광펜: 펜 바에서 마지막으로 고른 것 */
  const buttonHighlighter = useMemo(() => {
    const h = presets.find((p) => p.id === lastByTool.highlighter) ?? presets.find((p) => p.tool === "highlighter");
    return h ? { color: h.color, width: h.width, straight: !!h.straight } : undefined;
  }, [presets, lastByTool.highlighter]);
  const onInteractive = isInteractivePage(currentPage);

  useEffect(() => {
    if (missingNotice(opened.missingAssets.length)) showToast(missingNotice(opened.missingAssets.length)!);
  }, [opened.missingAssets.length]);

  // ── 자동 저장 (SPEC F8) ─────────────────────────────────
  // 페이지 구성·제목: 바뀌면 잠깐 모았다가 저장
  const manifestTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const savedDocRef = useRef(opened.doc);
  const flushManifest = useCallback(() => {
    clearTimeout(manifestTimer.current);
    if (aiMode) return Promise.resolve();
    const current = docRef.current;
    if (current === savedDocRef.current) return Promise.resolve();
    savedDocRef.current = current;
    return saveManifest(current.id, toManifest(current))
      .then(() => updateThumb(current, savedInkRef.current))
      .catch((err) => {
        console.error(err);
        showToast("저장하지 못했습니다. 기기 저장 공간을 확인해 주세요.");
      });
  }, []);
  useEffect(() => {
    if (doc === savedDocRef.current) return;
    clearTimeout(manifestTimer.current);
    manifestTimer.current = setTimeout(flushManifest, MANIFEST_SAVE_DELAY);
  }, [doc, flushManifest]);

  // 필기 과정 기록 (v1.3 타임머신, SPEC 5장): 바뀐 것만 이 기기에 적어 둔다
  const logFrames = useRef<Record<string, Frame>>({});
  const logInk = (pageId: string, before: Stroke[] | undefined, after: Stroke[]) => {
    const frame = cutFrameOf(docRef.current.pages.find((p) => p.id === pageId));
    const last = logFrames.current[pageId] ?? cutFrameOf(opened.doc.pages.find((p) => p.id === pageId));
    logFrames.current[pageId] = frame;
    // 새 페이지에 한꺼번에 들어온 필기(붙여넣기·복제)는 처음부터 있던 것
    if ((!before && after.length > 1) || !inkLogOn()) return;
    const event = diffInk(before ?? [], after, Date.now(), before ? last : undefined, frame);
    if (event) recordInk(doc.id, pageId, event);
  };
  useEffect(() => {
    if (aiMode) return;
    const id = doc.id;
    void pruneInkLog(id, docRef.current.pages.map((p) => p.id)).catch((err) => console.error(err));
    const onHide = () => document.visibilityState === "hidden" && void flushInkLog(id);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      void flushInkLog(id);
    };
  }, [doc.id]);

  // 필기: 바뀐 페이지만 바로 저장 (실행 취소·지우기·복제 포함)
  const savedInkRef = useRef(opened.ink);
  /** 홈 카드 썸네일 그림을 지금 필기로 다시 만든다 (너무 오래 걸리면 기다리지 않음) */
  const refreshThumb = useCallback(
    () =>
      aiMode
        ? Promise.resolve()
        : Promise.race([updateThumb(docRef.current, savedInkRef.current), new Promise<void>((r) => setTimeout(r, 1500))]).catch(() => undefined),
    [],
  );
  useEffect(() => {
    const prev = savedInkRef.current;
    savedInkRef.current = ink;
    if (aiMode) return;
    for (const [pageId, hist] of Object.entries(ink)) {
      if (prev[pageId]?.present !== hist.present) {
        logInk(pageId, prev[pageId]?.present, hist.present);
        saveInk(doc.id, pageId, hist.present).catch((err) => {
          console.error(err);
          showToast("필기를 저장하지 못했습니다");
        });
      }
    }
  }, [ink, doc.id]);

  // 문서 기본 서식 (v0.58): 바뀌면 0.4초 뒤 이 문서 기록과 "이 기기에서 마지막으로 쓴 서식"에 저장.
  // 서식이 없던 문서는 연 그때의 서식을 저장한다. 문서를 닫을 때 기다리던 것을 바로 쓴다
  const tools = useMemo(
    () =>
      makeTools({
        presets,
        active: activePresetId,
        last: lastByTool,
        eraser: { size: eraserSize, target: eraserTarget, mode: eraserMode },
        box: { color: textColor, size: boxSize, bg: boxBg, border: boxBorderStyle, format: boxFormat },
      }),
    [presets, activePresetId, lastByTool, eraserSize, eraserTarget, eraserMode, textColor, boxSize, boxBg, boxBorderStyle, boxFormat],
  );
  const savedToolsRef = useRef(opened.tools);
  const toolsTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flushTools = useRef(() => {});
  flushTools.current = () => {
    clearTimeout(toolsTimer.current);
    toolsTimer.current = undefined;
    if (sameTools(savedToolsRef.current, tools)) return;
    savedToolsRef.current = tools;
    saveLastTools(tools);
    if (!aiMode) saveDocTools(doc.id, tools).catch((err) => console.warn("서식을 저장하지 못했습니다", err));
  };
  useEffect(() => {
    if (sameTools(savedToolsRef.current, tools)) return;
    clearTimeout(toolsTimer.current);
    toolsTimer.current = setTimeout(() => flushTools.current(), MANIFEST_SAVE_DELAY);
  }, [tools]);
  useEffect(() => () => flushTools.current(), []);

  // 마지막으로 본 페이지 기억
  useEffect(() => {
    try {
      if (currentId && !aiMode) localStorage.setItem(lastPageKey(doc.id), currentId);
    } catch {
      // 기억하지 못해도 문제없다
    }
  }, [currentId, doc.id]);

  // 앱이 백그라운드로 가거나 문서를 닫기 전에 바로 저장
  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && flushManifest().then(refreshThumb);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      flushManifest();
    };
  }, [flushManifest]);

  // ── 필기와 함께 녹음 (v0.63, SPEC 6장 "녹음") ──
  const recState = useRecorder();
  const recordingHere = recState.docId === doc.id && recState.phase !== "idle";
  // 필기구 소리 (v1.10): 강의 모드·녹음 중·교실 화면을 띄운 동안에는 내지 않는다. 쓸 펜의 소리는 미리 만들어 둔다
  const penSoundOn = usePenSound().on;
  useEffect(() => quietPenSound("lecture", lecture), [lecture]);
  useEffect(() => quietPenSound("class", cls.on), [cls.on]);
  useEffect(() => quietPenSound("rec", recState.phase !== "idle" && recState.phase !== "paused"), [recState.phase]);
  useEffect(
    () => () => {
      for (const why of ["lecture", "class", "rec"]) quietPenSound(why, false);
    },
    [],
  );
  useEffect(() => {
    if (!penSoundOn) return;
    preparePenSound(kindOf(tool === "eraser" ? "eraser" : activePreset.tool, activePreset.nib));
  }, [penSoundOn, tool, activePreset.tool, activePreset.nib]);
  const [recPanel, setRecPanel] = useState(false);
  const fnsRef = useRef<ReturnType<typeof useStickerFns> | null>(null);
  /** 마친 녹음을 이 문서에 넣는다 (원본 파일 + 녹음 목록), 기기에 적어 둔 것은 지운다 */
  const addRecording = useCallback(
    async (r: RecResult, recovered = false) => {
      const duration = r.parts.reduce((s, [, l]) => s + l, 0);
      if (!r.blob.size || duration < 300) {
        await clearPending(docRef.current.id);
        return null;
      }
      const assetId = newId("rec");
      const title = recordingTitle(r.parts[0][0]);
      const rec = { id: newId("rec"), asset: assetId, title, parts: r.parts };
      const docId = docRef.current.id;
      await storeAsset(docId, assetId, r.blob);
      const next: DocState = {
        ...docRef.current,
        assets: { ...docRef.current.assets, [assetId]: { kind: "audio", id: assetId, name: title, mime: r.mime, duration, url: URL.createObjectURL(r.blob) } },
        recordings: [...(docRef.current.recordings ?? []), rec],
      };
      docRef.current = next;
      setDoc(next);
      await flushManifest();
      await clearPending(docId);
      showToast(recovered ? `중단된 녹음을 되살렸습니다 (${clock(duration)})` : `녹음을 저장했습니다 (${clock(duration)})`);
      return rec.id;
    },
    [flushManifest],
  );
  const finishRecording = useCallback(async () => {
    if (recorderState().docId !== docRef.current.id) return;
    const r = await stopRecording();
    const rec = r ? await addRecording(r) : null;
    // 음성 메모 스티커(v1.4)로 시작한 녹음이면 그 스티커에 잇는다
    fnsRef.current?.recorded(rec);
  }, [addRecording]);
  const toggleRecord = () => {
    if (recordingHere) {
      void finishRecording();
      return;
    }
    if (recState.phase !== "idle") return;
    setRecPanel(false);
    startRecording(doc.id)
      .then(() => showToast("녹음을 시작합니다. 이제 쓰는 필기는 녹음과 함께 남습니다"))
      .catch((err) => showToast(err instanceof Error ? err.message : "녹음을 시작하지 못했습니다"));
  };
  // 앱이 꺼져 남은 녹음은 문서를 열 때 되살린다
  useEffect(() => {
    if (aiMode) return;
    let live = true;
    void pendingRecording(doc.id).then((r) => {
      if (live && r && !(recorderState().docId === doc.id && recorderState().phase !== "idle")) void addRecording(r, true);
    });
    return () => {
      live = false;
    };
  }, [doc.id, addRecording]);
  // 홈으로 가지 않고 닫혀도(다른 문서로 등) 녹음을 마쳐 저장된 문서에 넣는다
  useEffect(() => {
    const docId = doc.id;
    return () => {
      const st = recorderState();
      if (st.docId !== docId || st.phase === "idle") return;
      void stopRecording().then(async (r) => {
        if (!r) return;
        const duration = r.parts.reduce((s, [, l]) => s + l, 0);
        const assetId = newId("rec");
        const title = recordingTitle(r.parts[0][0]);
        await appendRecording(docId, assetId, r.blob, { type: "audio", name: title, mime: r.mime, duration }, { id: newId("rec"), asset: assetId, title, parts: r.parts });
        await clearPending(docId);
      });
    };
  }, [doc.id]);
  const recordingItems = (doc.recordings ?? []).map((rec) => {
    const a = doc.assets[rec.asset];
    return { rec, url: a?.kind === "audio" ? a.url : null };
  });
  const renameRecording = (id: string, title: string) =>
    setDoc((d) => ({ ...d, recordings: (d.recordings ?? []).map((r) => (r.id === id ? { ...r, title } : r)) }));
  const deleteRecording = (id: string) => {
    const rec = docRef.current.recordings?.find((r) => r.id === id);
    if (!rec) return;
    setDoc((d) => {
      const { [rec.asset]: gone, ...assets } = d.assets;
      if (gone?.kind === "audio") URL.revokeObjectURL(gone.url);
      const recordings = (d.recordings ?? []).filter((r) => r.id !== id);
      return { ...d, assets, ...(recordings.length ? { recordings } : { recordings: undefined }) };
    });
    if (!aiMode) void deleteAsset(doc.id, rec.asset);
    if ((docRef.current.recordings?.length ?? 0) <= 1) setRecPanel(false);
    showToast("녹음을 지웠습니다");
  };

  const goHome = async () => {
    // 녹음하던 중이면 마쳐 이 문서에 넣고 간다 (v0.63)
    await finishRecording();
    await flushManifest();
    await refreshThumb();
    onHome();
  };

  /** 문서 탭 (v0.67): 다른 문서로 — 홈으로 갈 때처럼 녹음을 마치고 저장한 뒤 */
  const switchDoc = async (docId: string) => {
    if (!onOpenDoc) return;
    await finishRecording();
    await flushManifest();
    await refreshThumb();
    onOpenDoc(docId);
  };

  /** 문서 복제 (v0.71, ⋮ 더보기): 지금까지 쓴 것을 저장하고 홈의 "복제"와 같은 사본을 만든다 */
  const duplicateThisDoc = async () => {
    try {
      await flushManifest();
      const id = await duplicateDoc(doc.id);
      const title = (await getDoc(id))?.manifest.title ?? "사본";
      showToast(
        `${josa(`‘${title}’`, "을", "를")} 만들었습니다`,
        onOpenDoc ? { label: "열기", run: () => void switchDoc(id) } : undefined,
      );
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? err.message : "복제하지 못했습니다");
    }
  };

  // ── 홈 카드 썸네일 (v0.22) ──
  const libraryView = useLibraryView();
  const thumbPageId = libraryView?.lib.covers[doc.id]?.page;
  /** 이 문서를 모으는 단권화 노트에서 이 형광펜 색의 뜻 (v1.5) */
  const markMeaning = (color: string) => {
    const book = bookFor(libraryView?.lib.books, doc.id);
    const hue = book && hueOf(color);
    return hue ? `‘${book.name}’의 ${labelOf(book, hue)}` : undefined;
  };
  const chooseThumb = async (pageId: string) => {
    const removing = thumbPageId === pageId;
    await setDocThumbPage([doc.id], removing ? null : pageId);
    await refreshThumb();
    const label = pageNumberLabel(docRef.current.pages, docRef.current.hidden, pageId) ?? "이 페이지";
    showToast(removing ? "썸네일을 뺐습니다. 문서 목록에 표지만 보입니다" : `${josa(label, "을", "를")} 문서 목록 썸네일로 골랐습니다. 표지 아래에 반쯤 보입니다`);
  };

  // 이름 바꾸기 (v0.76.1): 앱 안 이름 창에 기존 이름을 넣고 끝에 커서 — 0.76까지의 window.prompt는
  // 안드로이드 앱(Capacitor)이 기존 이름을 넣어 주지 않아 빈 칸에 처음부터 다시 써야 했다
  const [renameOpen, setRenameOpen] = useState(false);
  const rename = () => setRenameOpen(true);

  const exportDoc = async () => {
    try {
      await flushManifest();
      showToast("내보낼 파일을 만드는 중…");
      const { blob, title } = await exportProject(doc.id);
      await shareOrDownload(blob, `${safeFileName(title)}${PROJECT_EXT}`);
    } catch (err) {
      console.error(err);
      showToast(err instanceof Error ? `내보내지 못했습니다: ${err.message}` : "내보내지 못했습니다");
    }
  };

  // PDF로 내보내기 (v0.58): 지금 화면의 문서·필기 그대로
  const exportPdf = async (choice: PdfChoice, progress: (done: number, total: number) => void) => {
    await flushManifest();
    const d = docRef.current;
    const book = inkRef.current;
    // 학생용 (v1.6): 교실에서 본 대로 — 교실에 보이는 레이어, 정답을 공개한 쪽은 정답까지
    const hiddenOf = (id: string) =>
      choice.layers === "student"
        ? foldedMask(
            classHidden(readClassLayers(d.classLayers), answeredRef.current.has(id)),
            d.pages.find((p) => p.id === id),
          )
        : 0;
    const pages = pdfPages(d, choice.includeHidden).map((p) => shownPage(p, hiddenOf(p.id)));
    const bytes = await buildPdf(d, (id) => visibleStrokes(book[id]?.present ?? NO_STROKES, hiddenOf(id)), { pages, veil: choice.veil, missingAssets: opened.missingAssets, onProgress: progress });
    await shareOrDownload(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${safeFileName(d.title)}${choice.layers === "student" ? " 학생용" : ""}.pdf`);
    showToast(`${choice.layers === "student" ? "학생용 " : ""}PDF를 만들었습니다 (${pages.length}쪽)`);
  };
  /** 바로 학생용 PDF (숨긴 쪽 빼고, 베일은 덮은 채) */
  const studentPdf = () => {
    showToast("학생용 PDF를 만드는 중…");
    exportPdf({ includeHidden: false, veil: "cover", layers: "student" }, () => undefined).catch((err: unknown) => {
      console.error(err);
      showToast("학생용 PDF를 만들지 못했습니다");
    });
  };
  const studentPdfRef = useRef(studentPdf);
  studentPdfRef.current = studentPdf;

  // 베일 형성평가 시험지 (v1.1): 빈칸에 번호를 매긴 A4 + 정답지
  const exportQuizPaper = async (items: QuizItem[], progress: (done: number, total: number) => void) => {
    try {
      const d = docRef.current;
      const { buildQuizPaper } = await import("./view/quizPaper");
      const { bytes, sheets } = await buildQuizPaper({ ...d, pages: d.pages.map(seenPage) }, items, seenInk, { title: d.title, onProgress: progress });
      await shareOrDownload(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${safeFileName(d.title)} 형성평가.pdf`);
      showToast(`시험지를 만들었습니다 (${items.length}문제 · 정답지까지 ${sheets}장)`);
    } catch (err) {
      console.error(err);
      showToast("시험지를 만들지 못했습니다");
    }
  };

  // 페이지를 그림으로 내보내기 (v0.70, 삼성노트의 "이미지 파일로 저장"처럼): 이 페이지 한 장을 PNG·JPEG로 공유·내려받기
  const exportPageImage = async (pageId: string) => {
    const page = docRef.current.pages.find((p) => p.id === pageId);
    if (!page) return;
    try {
      await flushManifest();
      // 지금 보이는 대로 (감춘 레이어는 빼고, v1.6)
      const out = await pageExportImage(seenPage(page), docRef.current, seenInk(page.id));
      if (!out) {
        showToast("이 페이지를 그림으로 만들지 못했습니다 (원본을 아직 받지 못했을 수 있습니다)");
        return;
      }
      const n = docRef.current.pages.indexOf(page) + 1;
      await shareOrDownload(out.blob, `${safeFileName(docRef.current.title)} ${n}쪽.${out.ext}`);
      showToast(`${n}쪽을 그림으로 내보냈습니다`);
    } catch (err) {
      console.error(err);
      showToast("그림으로 내보내지 못했습니다");
    }
  };

  // ── 페이지 넣기 ─────────────────────────────────────────
  const addAssetAndPages = (asset: Asset | null, index: number, pages: Page[]) => {
    setDoc((d) => ({
      ...d,
      assets: asset ? { ...d.assets, [asset.id]: asset } : d.assets,
      pages: insertPages(d.pages, index, pages),
    }));
    if (pages[0]) setCurrentId(pages[0].id);
  };

  /** 웹 페이지를 넣었을 때 알림에 붙이는 모드 안내 */
  const webModeHint = () => (fingerWeb && webMode === "ink" ? "펜은 판서 · 손가락은 조작" : "조작 모드");

  /** 파일들을 종류에 맞게 페이지로 (v0.82). 넣은 쪽수 */
  const addFiles = async (files: File[], index: number, quiet = false): Promise<number> => {
    if (!files.length) return 0;
    const stop = new AbortController();
    let first: string | null = null;
    const host: InsertHost = {
      docId: docRef.current.id,
      store: storeAsset,
      add: (asset, at, pages, hidden) => {
        setDoc((d) => ({
          ...d,
          assets: { ...d.assets, [asset.id]: asset },
          pages: insertPages(d.pages, at, pages),
          hidden: hidden.length ? [...d.hidden, ...hidden] : d.hidden,
        }));
        first ??= pages[0]?.id ?? null;
      },
      paste: async (clip, at) => {
        const got = await insertClipPages(clip, at);
        first ??= got.first;
        return got.count;
      },
      progress: (p) => showImport(p, () => stop.abort()),
      signal: stop.signal,
    };
    const r = await insertFiles(files, index, host);
    if (first) setCurrentId(first);
    const webOnly = r.pages === 1 && files.length === 1 && classifyFile(files[0]).kind === "html" && !r.notes.length;
    if (!quiet || r.failed.length) showToast(webOnly ? `${files[0].name.replace(/\.html?$/i, "")} 페이지를 넣었습니다 (${webModeHint()})` : insertSummary(r));
    return r.pages;
  };

  const pickFile = (kind: FileTarget["kind"], index: number, at?: { x: number; y: number }) => {
    fileTarget.current = { kind, index, at };
    setFileAccept(ACCEPT[kind]);
    // accept가 바뀐 뒤에 열어야 파일 종류가 맞게 걸린다
    setTimeout(() => fileRef.current?.click());
  };

  /** 문서 스캔: 카메라(기본) 또는 앨범에서 사진 한 장 → 스캔 화면 */
  const startScan = (index: number, camera = true) => {
    scanIndex.current = index;
    (camera ? scanCamRef : scanPickRef).current?.click();
  };
  const onScanFile = (list: FileList | null) => {
    const file = list?.[0];
    if (file) setScan({ file, index: scanIndex.current });
  };
  const closeScan = useCallback(() => setScan(null), []);
  /** 필기 스티커 창 · 동영상 넣기 창 (v0.82). at: 길게 누른 자리 */
  const [stickerPicker, setStickerPicker] = useState<{ at?: { x: number; y: number } } | null>(null);
  const closeStickerPicker = useCallback(() => setStickerPicker(null), []);
  const [videoDialog, setVideoDialog] = useState<{ at?: { x: number; y: number }; index: number; page?: boolean } | null>(null);
  const closeVideoDialog = useCallback(() => setVideoDialog(null), []);
  const insertScan = async (file: File, index: number) => {
    setScan(null);
    if (await addFiles([file], index, true)) showToast("스캔한 문서를 페이지로 넣었습니다");
  };

  const onPickFiles = async (list: FileList | null) => {
    const files = list ? Array.from(list) : [];
    if (!files.length) return;
    const { kind, index, at } = fileTarget.current;
    if (kind === "sticker") await insertStickers(files, at);
    else if (kind === "videoPopup" || kind === "videoBig") await insertVideoStickers(files, kind === "videoPopup", at);
    else await addFiles(files, index);
  };

  // ── 페이지 관리 ─────────────────────────────────────────
  /** 숨긴 페이지는 건너뛰고 넘긴다. 강의 모드에서는 링크로 보고 돌아온 쪽도 (켜 둔 경우) */
  const goTo = useCallback((delta: 1 | -1) => {
    const { pages, hidden } = docRef.current;
    const skip = lectureRef.current && skipLinkedRef.current ? seenRef.current : [];
    if (!skip.length) {
      const next = stepVisible(pages, hidden, currentIdRef.current, delta);
      if (next) setCurrentId(next);
      return;
    }
    const { next, skipped } = stepSkipping(pages, hidden, skip, currentIdRef.current, delta);
    if (!next) return;
    if (skipped.length) {
      const labels = skipped.map((id) => pageNumberLabel(pages, hidden, id)).join("·");
      showToast(`링크로 본 ${josa(labels, "은", "는")} 건너뜁니다`);
    }
    setCurrentId(next);
  }, []);

  // 다른 페이지로 넘어가면 웹앱·동영상 페이지는 다시 조작 모드로 (펜은 판서·손가락은 조작이면 고른 모드 그대로, v0.35)
  useEffect(() => {
    if (!fingerWebRef.current) setWebMode("interact");
  }, [currentId]);
  // 페이지를 넘기면 고른 상자·스티커를 놓는다
  useEffect(() => {
    fnsRef.current?.closeCard();
    setSelectedBox(null);
    setEditingBox(null);
    setSelectedSticker(null);
    setCropping(false);
    setSelectedShape(null);
    setConnectFrom(null);
    setSelectedArrow(null);
  }, [currentId]);

  const addBlank = (index: number, background: BlankBackground) => {
    // 바로 앞(없으면 뒤) 페이지와 같은 비율로 만든다
    const neighbor = doc.pages[index - 1] ?? doc.pages[index];
    const aspect = neighbor ? basePageAspect(neighbor, doc.assets) : A4_PORTRAIT;
    addAssetAndPages(null, index, [{ id: newPageId(), kind: "blank", background, aspect }]);
  };

  const deletePage = (id: string, message?: string) => {
    const { pages } = docRef.current;
    const index = pages.findIndex((p) => p.id === id);
    const page = pages[index];
    if (!page || pages.length <= 1) return;
    const nextId = pageAfterRemoval(pages, id);
    setDoc((d) => ({ ...d, pages: removePage(d.pages, id) }));
    if (currentIdRef.current === id && nextId) setCurrentId(nextId);
    // 필기 기록은 남겨 두었다가 되돌리기 때 그대로 살린다
    showToast(message ?? `${index + 1}쪽을 삭제했습니다`, {
      label: "되돌리기",
      run: () => {
        setDoc((d) => ({ ...d, pages: insertPages(d.pages, index, [page]) }));
        setCurrentId(page.id);
      },
    });
  };

  /** 빈 페이지 바탕 바꾸기 (v0.45 템플릿) */
  const setBackground = (id: string, background: BlankBackground) => {
    setDoc((d) => ({ ...d, pages: d.pages.map((p) => (p.id === id && p.kind === "blank" ? { ...p, background } : p)) }));
  };
  /** 같은 바탕으로 새 페이지 (v0.45 PDF·그림 템플릿): 같은 PDF 쪽·그림·빈 페이지 바탕, 필기·글상자·스티커 없이 바로 뒤에 */
  const canTemplateCopy = (page: Page | undefined) => !!page && (page.kind === "pdf" || page.kind === "image" || page.kind === "blank");
  const templateCopy = (id: string) => {
    const index = doc.pages.findIndex((p) => p.id === id);
    const page = doc.pages[index];
    if (!canTemplateCopy(page)) return;
    const { boxes: _boxes, arrows: _arrows, stickers: _stickers, ...rest } = page as Page & { boxes?: unknown; arrows?: unknown; stickers?: unknown };
    const copy = { ...rest, id: newPageId() } as Page;
    setDoc((d) => ({ ...d, pages: insertPages(d.pages, index + 1, [copy]) }));
    setCurrentId(copy.id);
    showToast("같은 바탕의 새 페이지를 만들었습니다 (필기·글상자 없이)");
  };
  const openTemplatePicker = (pageId: string, x: number, y: number) => setPopover({ kind: "template", pageId, ...pickerAt(x, y) });

  /** 바로 뒤에 복사본. strokes를 주면 그 필기로 (v1.3 타임머신의 "새 페이지로") */
  const duplicatePage = (id: string, strokes?: Stroke[]): string | undefined => {
    const index = doc.pages.findIndex((p) => p.id === id);
    const page = doc.pages[index];
    if (!page) return;
    // 팝업 그림에 닿은 화살표도 새 id로 (v0.52)
    const stickerIds = new Map<string, string>();
    const stickers = copyStickers(page.stickers, {}, stickerIds);
    const copy: Page = { ...page, id: newPageId(), ...copyBoxes(page, stickerIds), stickers };
    setDoc((d) => ({ ...d, pages: insertPages(d.pages, index + 1, [copy]) }));
    setInk((b) => (strokes || b[id] ? { ...b, [copy.id]: { past: [], present: strokes ?? b[id].present, future: [] } } : b));
    if (!strokes) setCurrentId(copy.id);
    return copy.id;
  };

  // ── 페이지 복사·잘라내기·붙여넣기 (다른 문서에도) ──────────
  const putClip = (next: AppClip) => {
    setClip(next);
    setClipState(next);
    clipSeq.current = nextSeq();
  };

  /** 페이지 + 필기 + 글상자·스티커 + 쓰는 원본을 담는다 */
  const makePageClip = async (ids: string[]): Promise<PageClip> => {
    const d = docRef.current;
    const pages = ids.map((id) => d.pages.find((p) => p.id === id)).filter((p): p is Page => !!p);
    const ink: PageClip["ink"] = {};
    const labels: PageClip["labels"] = {};
    for (const p of pages) {
      const strokes = inkRef.current[p.id]?.present;
      if (strokes?.length) ink[p.id] = strokes;
      for (const b of p.boxes ?? []) if (b.link?.type === "page") labels[b.id] = boxPlainLabel(b, d.pages, d.hidden);
    }
    const assets = await collectAssets(d.id, [...new Set(pages.flatMap(pageAssetIds))], d.assets);
    return { docId: d.id, pages, ink, labels, assets };
  };

  const copyPage = async (id: string, cut = false) => {
    const { pages } = docRef.current;
    if (cut && pages.length <= 1) {
      showToast("마지막 한 장은 잘라낼 수 없습니다. 복사를 쓰세요");
      return;
    }
    const n = pages.findIndex((p) => p.id === id) + 1;
    try {
      putClip({ kind: "pages", clip: await makePageClip([id]) });
    } catch (err) {
      console.error(err);
      showToast("페이지를 복사하지 못했습니다");
      return;
    }
    if (cut) deletePage(id, `${n}쪽을 잘라냈습니다. 붙일 곳(다른 문서도)의 + 메뉴에서 붙여넣기`);
    else showToast(`${n}쪽을 복사했습니다. 붙일 곳(다른 문서도)의 + 메뉴나 길게 누르기 메뉴에서 붙여넣기`);
  };

  /** 페이지 묶음(복사한 것·레슨덱 파일)을 index 자리에. 다른 문서의 것이면 원본도 이 문서에 넣는다 */
  const insertClipPages = async (pc: PageClip, index: number) => {
    const d0 = docRef.current;
    const other = pc.docId !== d0.id;
    const imported = await importAssets(d0, pc.docId, pc.assets, other ? pdfPagesUsed(pc.pages) : {}, !aiMode);
    const plan = planPaste(pc, d0.id, docRef.current.pages, imported.assetMap, imported.pdfIndexMap);
    setDoc((d) => ({ ...d, assets: { ...d.assets, ...imported.added }, pages: insertPages(d.pages, index, plan.pages) }));
    if (Object.keys(plan.ink).length) {
      setInk((b) => ({
        ...b,
        ...Object.fromEntries(Object.entries(plan.ink).map(([id, strokes]) => [id, { past: [], present: strokes, future: [] }])),
      }));
    }
    return { count: plan.pages.length, first: plan.pages[0]?.id ?? null, unlinked: plan.unlinked };
  };

  /** 복사한 페이지를 index 자리에 붙인다 */
  const pastePages = async (index: number) => {
    const c = getClip();
    if (c?.kind !== "pages") return;
    if (aiMode) {
      showToast("AI 창에는 페이지를 붙일 수 없습니다. 글상자·스티커·그림을 붙여 보세요");
      return;
    }
    const pc = c.clip;
    if (pc.docId !== docRef.current.id) showToast("페이지를 붙이는 중…");
    try {
      const got = await insertClipPages(pc, index);
      if (got.first) setCurrentId(got.first);
      showToast(`${got.count}쪽을 붙였습니다${got.unlinked ? " (다른 문서로 가던 링크는 글자만 남김)" : ""}`);
    } catch (err) {
      console.error(err);
      showToast("페이지를 붙이지 못했습니다");
    }
  };

  /** 링크로 페이지 추가. 유튜브 링크는 동영상 페이지로, 나머지는 웹 페이지로 (영상 사이트는 띄울 때 재생기 주소로 바꾼다). 실패하면 안내 문구 */
  const addLink = (index: number, text: string, vertical = false): string | null => {
    const aspect = vertical ? "A4" : "16:9";
    const yt = parseYouTube(text);
    if (yt) {
      addAssetAndPages(null, index, [{ id: newPageId(), kind: "youtube", ...yt, aspect }]);
      showToast(fingerWeb && webMode === "ink" ? "유튜브 동영상을 넣었습니다. 손가락으로 재생하세요." : "유튜브 동영상을 넣었습니다. 조작 모드에서 재생하세요.");
      return null;
    }
    const url = normalizeUrl(text);
    if (!url) return "주소를 확인해 주세요";
    addAssetAndPages(null, index, [{ id: newPageId(), kind: "url", url, aspect }]);
    showToast("웹 페이지를 넣었습니다. 인터넷이 연결되어 있어야 보입니다.");
    return null;
  };

  const toggleHidden = (id: string) => {
    const hiding = !doc.hidden.includes(id);
    const visibleCount = doc.pages.filter((p) => !doc.hidden.includes(p.id)).length;
    if (hiding && visibleCount <= 1) {
      showToast("보이는 페이지가 한 장은 있어야 합니다");
      return;
    }
    setDoc((d) => ({ ...d, hidden: hiding ? [...d.hidden, id] : d.hidden.filter((x) => x !== id) }));
    if (hiding) showToast("페이지를 숨겼습니다. 넘길 때 건너뜁니다.");
  };

  const cycleAspect = (id: string) => {
    setDoc((d) => ({
      ...d,
      pages: d.pages.map((p) =>
        isWebPage(p) && p.id === id ? { ...p, aspect: ASPECT_PRESETS[(ASPECT_PRESETS.indexOf(p.aspect) + 1) % ASPECT_PRESETS.length] } : p,
      ),
    }));
  };

  const openAddMenu = (index: number, anchor: DOMRect) => {
    setPopover(null);
    setAddMenu({ index, left: anchor.right + 8, top: anchor.top - 8 });
  };

  // ── 필기 ───────────────────────────────────────────────
  const inkAction = useCallback((action: InkAction) => {
    const id = currentIdRef.current;
    if (!id) return;
    const hidden = hiddenInRef.current(id);
    const only = layerRef.current.only ? layerRef.current.layer : undefined;
    setInk((b) => applyInk(b, id, fullAction(b[id]?.present ?? NO_STROKES, action, hidden, only)));
  }, []);
  /** 이어 보기 (v0.44): 지금 페이지가 아닌 페이지에도 쓴다 */
  const onCommitPage = useCallback((pageId: string, next: Stroke[], how?: "retract") => {
    // 자른 페이지(v0.77): 종이가 없는 곳에만 쓴 획은 남기지 않는다 (보이지 않는 획이 쌓이지 않게, 실행 취소 기록도 없이)
    const cut = docRef.current.pages.find((p) => p.id === pageId)?.cut;
    const last = next[next.length - 1];
    const hidden = hiddenInRef.current(pageId);
    if (cut && !how && last && next.length === visibleStrokes(inkRef.current[pageId]?.present ?? NO_STROKES, hidden).length + 1 && !last.points.some(([x, y]) => visibleAt(cut, x, y))) {
      setInk((b) => (b[pageId] ? { ...b, [pageId]: { ...b[pageId], present: [...b[pageId].present] } } : { ...b, [pageId]: { past: [], present: [], future: [] } }));
      return;
    }
    setInk((b) => {
      const all = b[pageId]?.present ?? NO_STROKES;
      return applyInk(b, pageId, fullAction(all, { type: how ?? "commit", strokes: how ? next : joinRef.current(pageId, visibleStrokes(all, hidden), next) }, hidden));
    });
    if (!how) watchLink(pageId, last);
  }, [watchLink]);
  const onCommit = useCallback((next: Stroke[], how?: "retract") => void (currentIdRef.current && onCommitPage(currentIdRef.current, next, how)), [onCommitPage]);
  const onScrollCurrent = useCallback((pageId: string) => setCurrentId(pageId), []);

  /**
   * HTML 페이지 웹앱이 스크롤된 만큼 (v0.36): 획은 웹앱 문서 좌표로 저장하고 화면에는 이만큼 옮겨 그린다(PageView).
   * 스크롤할 때마다 편집 화면 전체를 다시 그리지 않도록 ref로 둔다
   */
  // 페이지마다 (v0.44 이어 보기: 웹앱이 열린 HTML 페이지가 여럿일 수 있다)
  const inkShiftRef = useRef<Record<string, { x: number; y: number }>>({});
  const inkShift = () => inkShiftRef.current[currentIdRef.current] ?? { x: 0, y: 0 };
  /** 올가미로 고른 획 — 화면에 보이는 좌표 (고치는 화면이 끌 때마다 다시 만들지 않게) */
  const selShown = useMemo(() => {
    if (!selection || selection.pageId !== currentId) return NO_STROKES;
    const ids = new Set(selection.ids);
    const sh = inkShiftRef.current[currentId] ?? { x: 0, y: 0 };
    const picked = strokes.filter((s) => ids.has(s.id));
    return sh.x || sh.y ? picked.map((s) => shiftStroke(s, -sh.x, -sh.y)) : picked;
  }, [selection, strokes, currentId]);
  const onInkShift = useCallback((pageId: string, scroll: { x: number; y: number }) => {
    const prev = inkShiftRef.current[pageId];
    inkShiftRef.current = { ...inkShiftRef.current, [pageId]: { x: scroll.x, y: scroll.y } };
    // 고른 도형·필기의 손잡이가 웹앱과 함께 움직이지 않으므로 스크롤되면 놓는다
    if (prev && pageId === currentIdRef.current && (prev.x !== scroll.x || prev.y !== scroll.y)) {
      setSelectedShape(null);
      setSelection(null);
    }
  }, []);

  // ── 도형 ───────────────────────────────────────────────
  /** 화면의 페이지: 확대돼 있어도 페이지 px로 바꾸려고 (rect는 화면, size는 페이지 px) */
  const pageGeometry = () => {
    const el = document.querySelector<HTMLElement>(".page.current");
    if (!el || !el.offsetWidth) return null;
    return { rect: el.getBoundingClientRect(), size: { width: el.offsetWidth, height: el.offsetHeight } };
  };
  /** 화면 좌표에 있는 도형 획 (선에서 화면 14px 안) */
  const shapeAtClient = (clientX: number, clientY: number): Stroke | null => {
    const g = pageGeometry();
    if (!g || !g.rect.width) return null;
    const k = g.size.width / g.rect.width;
    // 웹앱이 스크롤된 HTML 페이지(v0.36): 화면 좌표 + 스크롤 = 저장된 문서 좌표
    const sh = inkShift();
    return shapeAt(strokesRef.current, (clientX - g.rect.left) * k + sh.x * g.size.width, (clientY - g.rect.top) * k + sh.y * g.size.height, g.size, 14 * k);
  };
  const replaceStroke = (next: Stroke) => inkAction({ type: "commit", strokes: strokesRef.current.map((s) => (s.id === next.id ? next : s)) });
  const deleteShape = (id: string) => {
    inkAction({ type: "commit", strokes: strokesRef.current.filter((s) => s.id !== id) });
    setSelectedShape(null);
  };
  const duplicateShape = (id: string) => {
    const s = strokesRef.current.find((x) => x.id === id);
    const g = pageGeometry();
    if (!s || !hasShape(s) || !g) return;
    const shift = 0.03;
    const copy = withShape({ ...untwin(s), id: newId("s") }, { ...s.shape, cx: s.shape.cx + shift, cy: s.shape.cy + (shift * g.size.width) / g.size.height }, g.size);
    inkAction({ type: "commit", strokes: [...strokesRef.current, copy] });
    setSelectedShape(copy.id);
  };
  /** 지금 고른 펜의 색·굵기로 */
  const restyleShape = (id: string) => {
    const s = strokesRef.current.find((x) => x.id === id);
    const g = pageGeometry();
    if (!s || !hasShape(s) || !g) return;
    replaceStroke(withShape({ ...s, tool: activePreset.tool, color: activePreset.color, width: activePreset.width }, s.shape, g.size));
  };
  /** 도형 보정 고르기 (v0.68): 끄기 · 멈추면 · 뗄 때마다 (도형 목록의 "자동"을 합침) */
  const setShapeCorrection = (m: ShapeCorrection) => {
    setStraighten(m !== "off");
    if (m !== "off") setShapeLift(m === "lift");
    showToast(
      m === "off"
        ? "도형 보정을 껐습니다"
        : m === "hold"
          ? "도형 보정 — 멈추면: 긋다가 떼지 않고 0.75초 멈추면 도형·직선·곡선으로 바꿉니다"
          : "도형 보정 — 뗄 때마다: 그린 획을 뗄 때마다 도형·곡선으로 바꿉니다 (글씨를 쓸 때는 '멈추면'으로)",
    );
  };
  /** 도형 모드 켜기: 고른 도형을 펜을 대는 곳에서부터 그린다 */
  const enterShapeMode = (kind: ShapeTool) => {
    setPopover(null);
    if (textMode) leaveTextMode();
    if (tool === "eraser" || tool === "laser" || tool === "lasso" || tool === "scissors") setTool(activePreset.tool);
    if (onInteractive) setWebMode("ink");
    setShapeTool(kind);
    showToast(`${SHAPE_NAMES[kind]}: 펜을 대고 끌어서 그리세요 (톡 누르면 기본 크기)`);
  };
  // 텍스트 모드로 가면 도형 모드는 끝
  useEffect(() => {
    if (textMode) setShapeTool(null);
  }, [textMode]);
  // 도형을 고른 채 다른 곳을 누르면 놓는다 (누름은 그대로 지나가 바로 이어 쓸 수 있다)
  useEffect(() => {
    if (!selectedShape) return;
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element).closest?.(".se-ui")) return;
      setSelectedShape(null);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [selectedShape]);
  // 손가락으로 도형을 톡 누르면 고른다 (손가락 필기가 꺼져 있을 때: 손가락은 넘기기·확대·고르기)
  const shapeTapOff = useRef(false);
  shapeTapOff.current = fingerDraw || textMode || !!selectedSticker || (onInteractive && webMode === "interact");
  const shapeAtClientRef = useRef(shapeAtClient);
  shapeAtClientRef.current = shapeAtClient;
  useEffect(() => {
    let tap: { id: number; x: number; y: number; t: number } | null = null;
    const onDown = (e: PointerEvent) => {
      tap =
        pointerKind(e) === "touch" && e.isPrimary && (e.target as Element).closest?.(".page.current .ink-live")
          ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() }
          : null;
    };
    const onUp = (e: PointerEvent) => {
      const t = tap;
      tap = null;
      if (!t || t.id !== e.pointerId || shapeTapOff.current || palmActive()) return;
      if (performance.now() - t.t > 350 || Math.hypot(e.clientX - t.x, e.clientY - t.y) > 10) return;
      const s = shapeAtClientRef.current(e.clientX, e.clientY);
      if (s) setSelectedShape(s.id);
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
    };
  }, []);

  // ── 올가미 (v0.43, SPEC 6장 "올가미") ──────────────────
  /** 화면에 보이는 좌표의 획 (HTML 페이지는 웹앱 스크롤만큼 옮김) */
  const shownStrokes = (list: Stroke[]) => {
    const sh = inkShift();
    return sh.x || sh.y ? list.map((s) => shiftStroke(s, -sh.x, -sh.y)) : list;
  };
  /** 저장할 좌표로 되돌림 */
  const savedStrokes = (list: Stroke[]) => {
    const sh = inkShift();
    return sh.x || sh.y ? list.map((s) => shiftStroke(s, sh.x, sh.y)) : list;
  };
  const selectedStrokes = (): Stroke[] => {
    const sel = selection;
    if (!sel || sel.pageId !== currentIdRef.current) return [];
    const ids = new Set(sel.ids);
    return strokesRef.current.filter((s) => ids.has(s.id));
  };
  /** 이 획들을 고른다 (틀은 화면 좌표로 감싼 상자) */
  const selectStrokes = (picked: Stroke[]) => {
    const g = pageGeometry();
    const frame = g && frameOf(shownStrokes(picked), g.size);
    if (!frame || !picked.length) {
      setSelection(null);
      return;
    }
    setSelectedShape(null);
    setSelDragging(false);
    setSelection({ pageId: currentIdRef.current, ids: picked.map((s) => s.id), frame, refs: picked });
  };
  const onLasso = (poly: [number, number][], tap: boolean, scissors: boolean) => {
    const g = pageGeometry();
    if (!g || !g.rect.width) return;
    if (scissors) {
      if (!tap) cutter.start(poly, g);
      return;
    }
    const only = layerRef.current.only ? layerRef.current.layer : null;
    const shown = shownStrokes(only ? strokesRef.current.filter((s) => layerOf(s) === only) : strokesRef.current);
    let ids: string[];
    if (tap) {
      // 톡: 그 자리의 획 하나 (화면 10px 안)
      const hit = strokeAtPx(shown, poly[0][0], poly[0][1], g.size, (10 * g.size.width) / g.rect.width);
      ids = hit ? [hit.id] : [];
    } else ids = lassoSelect(shown, poly, g.size);
    if (!ids.length) {
      setSelection(null);
      if (!tap) showToast("둘러싼 곳에 고를 필기가 없습니다");
      return;
    }
    const set = new Set(ids);
    selectStrokes(strokesRef.current.filter((s) => set.has(s.id)));
  };
  /** 고른 획을 바꿔 저장하고 계속 고른 채로 (frame이 있으면 틀도) */
  const commitSelection = (changed: Stroke[], frame?: SelFrame, all = replaceStrokes(strokesRef.current, changed)) => {
    const sel = selection;
    if (!sel) return;
    inkAction({ type: "commit", strokes: all });
    setSelection({ ...sel, frame: frame ?? sel.frame, refs: changed });
    setSelDragging(false);
  };
  const transformSelection = (next: SelFrame) => {
    const g = pageGeometry();
    if (!selection || !g) return;
    const m = frameAffine(selection.frame, next);
    commitSelection(savedStrokes(transformStrokes(shownStrokes(selectedStrokes()), m, g.size)), next);
  };
  const copySelection = (cut = false) => {
    const picked = selectedStrokes();
    const g = pageGeometry();
    if (!picked.length || !g) return;
    putClip({ kind: "ink", clip: { docId: docRef.current.id, pageId: currentIdRef.current, strokes: picked, aspect: g.size.height / g.size.width } });
    if (cut) {
      deleteSelection();
      showToast("필기를 잘라냈습니다. 붙일 곳을 길게 눌러 붙여넣기 (다른 페이지·문서도)");
    } else showToast("필기를 복사했습니다. 붙일 곳을 길게 눌러 붙여넣기 (다른 페이지·문서도)");
  };
  const deleteSelection = () => {
    const ids = new Set(selection?.ids ?? []);
    if (!ids.size) return;
    inkAction({ type: "commit", strokes: strokesRef.current.filter((s) => !ids.has(s.id)) });
    setSelection(null);
    setSelDragging(false);
  };
  /** 붙인 획: 새 id, 페이지 가로 기준 같은 크기. at(0~1, 화면에 보이는 자리)이면 가운데를 거기에, 같은 페이지면 조금 비켜서 */
  const placeInk = (c: InkClip, at: { x: number; y: number } | undefined, nudge: boolean): Stroke[] | null => {
    const g = pageGeometry();
    if (!g) return null;
    const to = g.size;
    const from = { width: to.width, height: to.width * c.aspect };
    const sh = inkShift();
    const atPx: [number, number] | null = at ? [(at.x + sh.x) * to.width, (at.y + sh.y) * to.height] : null;
    const m = pasteAffine(c.strokes, from, to, atPx, nudge);
    return transformStrokes(c.strokes, m, from, to).map((s) => ({ ...untwin(plain(s)), id: newId("s") }));
  };
  const pasteInk = (c: InkClip, at?: { x: number; y: number }) => {
    const here = c.docId === docRef.current.id && c.pageId === currentIdRef.current;
    const pasted = placeInk(c, at, !at && here)?.map(pastedHere);
    if (!pasted?.length) return;
    inkAction({ type: "commit", strokes: [...strokesRef.current, ...pasted] });
    selectStrokes(pasted);
  };
  const duplicateSelection = () => {
    const picked = selectedStrokes();
    const g = pageGeometry();
    if (!picked.length || !g) return;
    const copies = placeInk({ docId: docRef.current.id, pageId: currentIdRef.current, strokes: picked, aspect: g.size.height / g.size.width }, undefined, true);
    if (!copies) return;
    inkAction({ type: "commit", strokes: [...strokesRef.current, ...copies] });
    selectStrokes(copies);
  };
  const recolorSelection = (color: string) => {
    const g = pageGeometry();
    if (!g) return;
    const picked = selectedStrokes();
    commitSelection(recolorStrokes(picked, color, g.size));
    rememberColor(recolorTool(picked), color);
  };
  const rewidthSelection = (k: number) => {
    const g = pageGeometry();
    if (g) commitSelection(rewidthStrokes(selectedStrokes(), k, g.size));
  };
  const reorderSelection = (to: "front" | "back") => {
    if (!selection) return;
    commitSelection(selectedStrokes(), undefined, reorderStrokes(strokesRef.current, selection.ids, to));
    showToast(to === "front" ? "고른 필기를 맨 앞으로 옮겼습니다" : "고른 필기를 맨 뒤로 옮겼습니다");
  };
  /** 접기 (v1.8): 고른 필기를 아이콘 하나로 */
  const foldSelection = () => {
    const g = pageGeometry();
    if (!selection || !g || !folds.fold(selection.pageId, selection.ids, g.size)) return;
    setSelection(null);
    setSelDragging(false);
    showToast("필기를 접었습니다. 아이콘을 누르면 펼쳐지고, 길게 누르면 이름을 붙일 수 있습니다");
  };
  /** 분신 (v1.9): 고른 필기를 다른 쪽에도. 어느 쪽에 둘지 고르는 창을 연다 */
  const twinSelection = () => {
    if (!selection) return;
    twins.ask(selection.pageId, { ids: selection.ids });
    setSelection(null);
    setSelDragging(false);
  };
  const placeTwins = (ids: string[]) => {
    const res = twins.place(ids);
    if (!res) return;
    // 방금 만든 쪽은 아직 번호가 없다
    const where = res.pages.map((id) => pageNumberLabel(docRef.current.pages, docRef.current.hidden, id) ?? "새 쪽");
    showToast(`${where.length > 4 ? `${where.length}곳` : where.join("·")}에 분신을 두었습니다`, { label: "실행 취소", run: res.undo });
  };
  // 다른 페이지로 가거나, 고른 획이 다른 데서 바뀌면(실행 취소·지우개·동기화) 놓는다
  useEffect(() => {
    if (!selection) return;
    if (selection.pageId !== currentId) {
      setSelection(null);
      return;
    }
    const now = new Map(strokes.map((s) => [s.id, s]));
    if (selection.refs.some((r) => now.get(r.id) !== r)) setSelection(null);
  }, [selection, strokes, currentId]);
  // 도형을 고르면(그리다 멈춤 등) 올가미 고르기는 놓는다
  useEffect(() => {
    if (selectedShape) setSelection(null);
  }, [selectedShape]);
  // 고른 채 다른 곳을 누르면 놓는다 (누름은 그대로 지나가 바로 이어 쓰거나 다시 둘러쌀 수 있다)
  useEffect(() => {
    if (!selection) return;
    const onDown = (e: PointerEvent) => {
      // 스티커 단추·창은 고른 채로 (v1.4): 기능 스티커가 고른 필기를 모을 자리로 쓴다
      if ((e.target as Element).closest?.(".se-ui, [data-keeps-pick], .sticker-picker")) return;
      setSelection(null);
      setSelDragging(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (keysTaken(e)) return;
      if (e.key === "Escape") setSelection(null);
      else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteSelectionRef.current();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [!!selection]);
  const deleteSelectionRef = useRef(deleteSelection);
  deleteSelectionRef.current = deleteSelection;
  // ── 여백 넣기 (v0.46, SPEC 6장 "여백 넣기") ──
  const openSpacer = (atY: number) => {
    const g = pageGeometry();
    if (!g) return;
    const y = atY * g.size.height;
    setSelection(null);
    setSelectedShape(null);
    setSpacer({ pageId: currentIdRef.current, y });
    showToast(
      strokesBelow(shownStrokes(strokesRef.current), y, g.size).length
        ? "가로줄의 손잡이를 아래로 끌면 그 아래 필기가 밀려 여백이 생깁니다 (위로 끌면 좁힘)"
        : "줄 아래에 옮길 필기가 없습니다",
    );
  };
  const commitSpace = (dy: number) => {
    const g = pageGeometry();
    setSpaceHide(null);
    if (!spacer || !g) return;
    const moving = strokesBelow(shownStrokes(strokesRef.current), spacer.y, g.size);
    if (!moving.length) return;
    inkAction({ type: "commit", strokes: replaceStrokes(strokesRef.current, savedStrokes(shiftDown(moving, dy, g.size))) });
  };
  // 다른 페이지로 가거나 다른 곳을 누르면 그만둔다 (누름은 그대로 지나감)
  useEffect(() => {
    if (spacer && spacer.pageId !== currentId) setSpacer(null);
  }, [spacer, currentId]);
  useEffect(() => {
    if (!spacer) return;
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element).closest?.(".se-ui, .toast")) return;
      setSpacer(null);
      setSpaceHide(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSpacer(null);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [!!spacer]);

  /** 올가미 도구 켜고 끄기 (다시 누르면 쓰던 펜으로) */
  const toggleLasso = () => {
    if (tool === "lasso" && !textMode && !shapeTool) {
      selectPreset(activePresetId);
      return;
    }
    setShapeTool(null);
    leaveTextMode();
    setTool("lasso");
    setPopover(null);
    if (onInteractive) setWebMode("ink");
    showToast("올가미: 고를 필기를 펜으로 둘러싸세요 (톡 누르면 그 획 하나)");
  };

  // ── 가위 (v0.77, SPEC 6장 "가위") ──────────────────────
  const cutter = useScissors({
    seen: (page) => ({ page: seenPage(page), strokes: seenInk(page.id) }),
    onLayer,
    docRef,
    inkRef,
    currentIdRef,
    setDoc,
    setInk,
    setCurrentId,
    storeAsset,
    putClip,
    onPasted: (id) => selectSticker(id),
    onBeforeCut: () => {
      setSelectedBox(null);
      setEditingBox(null);
      setSelectedSticker(null);
      setCropping(false);
      setSelectedShape(null);
      setSelection(null);
      setSpacer(null);
      setConnectFrom(null);
      setSelectedArrow(null);
    },
  });
  const scissorsOn = tool === "scissors" && !textMode && !shapeTool && !reading && !lecture;
  /** 가위 도구 켜고 끄기 (다시 누르면 쓰던 펜으로) */
  const toggleScissors = () => {
    if (tool === "scissors" && !textMode && !shapeTool) {
      selectPreset(activePresetId);
      return;
    }
    if (!canCut(currentPage)) {
      showToast("웹앱·동영상 페이지는 자를 수 없습니다 (PDF·그림·빈 페이지만)");
      return;
    }
    setShapeTool(null);
    leaveTextMode();
    setTool("scissors");
    setPopover(null);
    showToast("가위: 자를 곳을 펜으로 둘러싸세요. 떼지 않고 잠깐 멈추면 반듯한 모양이 됩니다");
  };
  /** 실행 취소: 필기를 다 되돌렸으면 자르기를 되돌린다 */
  const canUndo = !!pageInk?.past.length || cutter.canUndo(currentPage?.id);
  const undo = () => {
    const id = currentIdRef.current;
    if (inkRef.current[id]?.past.length) inkAction({ type: "undo" });
    else cutter.undo(id);
  };
  const undoRef = useRef(undo);
  undoRef.current = undo;

  // ── 레이어 창·교실 화면 (v1.6) ──
  const usedLayers = useMemo(() => !aiMode && usesLayers(doc.pages, (id) => ink[id]?.present ?? NO_STROKES), [aiMode, doc.pages, ink]);
  /** 이 쪽의 정답 공개: 정답이 있고 교실에 늘 보이는 것이 아닐 때만 */
  const hasAnswer = useMemo(() => {
    if (!currentPage || classLayers.includes(ANSWER_LAYER)) return false;
    return layerCounts(currentPage, pageInk?.present ?? NO_STROKES)[ANSWER_LAYER] > 0;
  }, [currentPage, pageInk?.present, classLayers]);
  const answerOn = !!currentPage && answered.has(currentPage.id);
  const toggleAnswer = () => {
    const id = currentPage?.id;
    if (!id) return;
    setAnswered((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const pickLayer = (id: LayerId) => {
    setLayerPick(id);
    if (mirrored) {
      if (hidesLayer(pageHidden, id)) showToast(`이 화면이 교실 화면이라 ${layerInfo(id).name}는 감춰져 있습니다. 교실 표시를 켜거나 교실 화면을 따로 띄우세요`);
    } else setMyHidden((h) => withLayer(h, id, false));
  };
  const setClassLayer = (id: LayerId, show: boolean) =>
    setDoc((d) => {
      const now = readClassLayers(d.classLayers);
      const next = LAYER_IDS.filter((x) => (x === id ? show : now.includes(x)));
      return { ...d, classLayers: next.length === 1 && next[0] === 1 ? undefined : next };
    });
  /** 고른 필기·글상자·스티커를 그 레이어로 */
  const movePicked = (to: LayerId) => {
    if (selection) {
      const moved = selectedStrokes().map((s) => toLayer(s, to));
      if (moved.length) commitSelection(moved);
    } else if (selectedBox) editBoxes(selectedBox, (pages, pageId) => boxToLayer(pages, pageId, selectedBox, to));
    else if (selectedSticker) editSticker(selectedSticker, (pages, pageId) => stickerToLayer(pages, pageId, selectedSticker, to));
    else return;
    const gone = hidesLayer(hiddenInRef.current(currentIdRef.current), to);
    showToast(`${layerInfo(to).name}로 옮겼습니다${gone ? " (지금 감춘 레이어라 보이지 않습니다)" : ""}`);
  };
  const pickedForLayer = (): { what: string; layer: LayerId | null } | null => {
    if (selection) {
      const list = selectedStrokes();
      if (!list.length) return null;
      const first = layerOf(list[0]);
      return { what: `필기 ${list.length}개`, layer: list.every((s) => layerOf(s) === first) ? first : null };
    }
    const box = selectedBox ? findBox(selectedBox) : undefined;
    if (box && !box.veil) return { what: "글상자", layer: layerOf(box) };
    const sticker = selectedSticker ? findSticker(selectedSticker)?.sticker : undefined;
    return sticker ? { what: "스티커", layer: layerOf(sticker) } : null;
  };
  /** 길게 누르기 메뉴의 "레이어" */
  const layerItem = (now: LayerId, move: (id: LayerId) => void): MenuRow[number] => ({
    label: "레이어",
    note: layerInfo(now).name,
    icon: <Layers size={18} />,
    children: [LAYERS.map((l) => ({ label: `${l.id} ${l.name}`, icon: <LayerDot id={l.id} size={18} />, checked: l.id === now, onSelect: () => move(l.id) }))],
  });
  const toggleClassScreen = () => {
    if (cls.on) {
      closeClassScreen();
      return;
    }
    setClassBlank(false);
    openClassScreen().then(
      () => showToast(isNativeApp ? "교실 화면을 띄웠습니다. 교실 표시를 켠 레이어만 보입니다" : "교실 화면 창을 TV·프로젝터 쪽으로 옮긴 뒤 그 창을 누르면 전체 화면이 됩니다"),
      (err: unknown) => showToast(err instanceof Error && err.message ? err.message : "교실 화면을 띄우지 못했습니다"),
    );
  };
  // 감춘 레이어에 든 것을 고른 채로 두지 않는다 (보이지 않는 것이 옮겨지거나, 스티커를 고른 동안 필기가 막히지 않게)
  useEffect(() => {
    if (!pageHidden || !currentPage) return;
    const page = shownPage(currentPage, pageHidden);
    if (selectedBox && currentPage.boxes?.some((b) => b.id === selectedBox) && !page.boxes?.some((b) => b.id === selectedBox)) {
      setSelectedBox(null);
      setEditingBox(null);
    }
    if (selectedSticker && currentPage.stickers?.some((x) => x.id === selectedSticker) && !page.stickers?.some((x) => x.id === selectedSticker)) {
      setSelectedSticker(null);
      setCropping(false);
    }
    if (selectedShape && !strokes.some((x) => x.id === selectedShape)) setSelectedShape(null);
  }, [pageHidden, currentPage, strokes, selectedBox, selectedSticker, selectedShape]);
  useEffect(() => {
    stepAside(aside);
  }, [aside]);
  const classMask = currentPage ? folds.mask(classHidden(classLayers, answered.has(currentPage.id)), currentPage.id) : 0;
  useClassFeed({
    on: cls.on && !aiMode && !aside,
    doc,
    page: currentPage ? withoutFolds(shownPage(currentPage, classMask)) : null,
    strokes: visibleStrokes(pageInk?.present ?? NO_STROKES, classMask),
    hidden: classMask,
    revealed,
    popup: popupOpen && popupOpen.pageId === currentPage?.id ? popupOpen.id : null,
    blank: classBlank,
    follow: classFollow,
    spot: lecture && spotOn ? SPOTLIGHT_SIZES[spotStep] : null,
    at: currentPage ? (pageNumberLabel(doc.pages, doc.hidden, currentPage.id) ?? "") : "",
  });

  /** 페이지 늘리기 (v1.1): 창을 연다. 페이지 바에서 부르면 그 페이지로 간 뒤 */
  const openGrow = (page: Page | undefined) => {
    if (!page) return;
    if (!canGrow(page)) {
      showToast("웹앱·동영상 페이지는 늘릴 수 없습니다 (PDF·그림·빈 페이지만)");
      return;
    }
    if (page.id !== currentIdRef.current) setCurrentId(page.id);
    setGrowOpen(true);
  };
  const growHere = (side: GrowSide, amount: number) => {
    const page = currentPage;
    if (!page || !cutter.grow(page.id, side, amount)) return;
    // 아래로 늘리면 새 종이가 보이게 (이어 보기)
    if (side !== "bottom") return;
    const was = cutFrameOf(page).h;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const now = docRef.current.pages.find((p) => p.id === page.id);
        if (now) window.dispatchEvent(new CustomEvent("lessondeck:show-part", { detail: { pageId: page.id, y: was / cutFrameOf(now).h } }));
      }),
    );
  };

  // S펜 사이드 버튼을 누르는 동안 툴바의 지우개를 켠다
  useEffect(() => onSideButtonChange(setSideDown), []);
  // 펜 모드 (오픈소스 화이트보드 Excalidraw·tldraw와 같은 방식): 손가락 필기를 켜 둔 채 S펜을 쓰면 손가락 필기를 끈다.
  // S펜이 있으면 손은 넘기기·확대에만 쓰여 손가락·손바닥이 글씨를 쓰는 일이 없다. 끈 뒤 ✋로 다시 켜면 이번 실행 동안은 그대로 둔다.
  const fingerDrawRef = useRef(fingerDraw);
  fingerDrawRef.current = fingerDraw;
  const penModeApplied = useRef(false);
  useEffect(
    () =>
      onPenDown(() => {
        if (!fingerDrawRef.current || penModeApplied.current) return;
        penModeApplied.current = true;
        setFingerDraw(false);
        showToast("S펜을 써서 손가락 필기를 껐습니다 (손가락은 넘기기·확대, ✋로 다시 켜기)");
      }),
    [setFingerDraw],
  );

  // ── 강의 모드 ──────────────────────────────────────────
  const enterLecture = useCallback(() => {
    setReading(false);
    setPopover(null);
    setAddMenu(null);
    setTextMode(false);
    setSelectedBox(null);
    setEditingBox(null);
    setSelectedSticker(null);
    setCropping(false);
    setSelectedShape(null);
    setSelection(null);
    setSpacer(null);
    // 올가미·가위는 강의 중에 쓰지 않으므로 쓰던 펜으로
    setTool((t) => (t === "lasso" || t === "scissors" ? presetToolRef.current : t));
    detours.current = [];
    setSeenViaLink([]);
    setRevealed(new Set());
    setLecture(true);
    // APK는 처음부터 상태 표시줄 없는 전체 화면이다. 브라우저에서는 전체 화면도 켠다
    if (!isNativeApp && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      lectureFs.current = true;
      document.documentElement.requestFullscreen().catch(() => (lectureFs.current = false));
    }
  }, []);

  const usedLayersRef = useRef(usedLayers);
  usedLayersRef.current = usedLayers;
  const exitLecture = useCallback(() => {
    setLecture(false);
    setSpotOn(false);
    // 수업 뒤 나눠 줄 것 (v1.6)
    if (usedLayersRef.current) showToast("수업을 마쳤습니다", { label: "학생용 PDF", run: () => studentPdfRef.current() });
    if (lectureFs.current) {
      lectureFs.current = false;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  }, []);

  useEffect(() => {
    // 브라우저에서 Esc 등으로 전체 화면이 풀리면 강의 모드도 끝낸다
    const onFs = () => {
      if (!document.fullscreenElement && lectureFs.current) {
        lectureFs.current = false;
        setLecture(false);
      }
    };
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // 안드로이드 뒤로 가기는 앱을 닫기 전에 강의 모드부터 끝낸다
  useEffect(() => (lecture ? onBackPress(exitLecture) : undefined), [lecture, exitLecture]);

  // ── AI로 보내기 (v0.31, SPEC 5장) ─────────────────────────
  // 보고 있는 페이지의 바탕을 그림으로 굳히고, 글상자·스티커·필기는 고칠 수 있게 옮겨 AI 창(저장하지 않는 임시 문서)을 연다
  const [aiBusy, setAiBusy] = useState(false);
  const startAi = async () => {
    const page = docRef.current.pages.find((p) => p.id === currentIdRef.current);
    if (!onAi || !page || aiBusy) return;
    setAiBusy(true);
    setReading(false);
    setPopover(null);
    setAddMenu(null);
    setMenu(null);
    setSelectedBox(null);
    setEditingBox(null);
    setSelectedSticker(null);
    setCropping(false);
    setSelectedShape(null);
    setSelectedArrow(null);
    setConnectFrom(null);
    try {
      await flushManifest();
      let base: PageImage | null = null;
      let shown = seenInk(page.id);
      // 웹·동영상 페이지: 앱에서는 보이는 그대로 찍는다 (웹 버전은 썸네일과 같은 대체 그림)
      if (isInteractivePage(page)) base = await captureShownPage();
      if (base) {
        // 보이는 화면을 찍었으면 스크롤된 HTML 페이지의 획도 화면 좌표로 (v0.36)
        const sh = inkShift();
        shown = shown.map((s) => shiftStroke(s, -sh.x, -sh.y));
      }
      if (!base) base = await pageBaseImage(page, docRef.current);
      if (!base) {
        showToast("이 페이지를 그림으로 만들지 못했습니다");
        return;
      }
      onAi({ base, page, strokes: shown, ink: inkRef.current, lecture });
    } catch (err) {
      console.error(err);
      showToast("AI 창을 열지 못했습니다");
    } finally {
      setAiBusy(false);
    }
  };

  // AI 창: 보낼 앱 · 할 말 · 보내기 · 닫기
  const [aiApp, setAiApp] = useState<AiAppId>(lastAiApp);
  const [aiText, setAiText] = useState("");
  const [aiSending, setAiSending] = useState(false);
  const closeAi = useCallback(() => {
    if (!ai) return;
    const changed = docRef.current !== opened.doc || inkRef.current !== opened.ink;
    if (changed && !window.confirm("보내지 않고 닫을까요? AI 창에서 고친 것은 사라집니다. (원래 페이지는 그대로)")) return;
    ai.onClose();
  }, [ai, opened]);
  useEffect(() => (ai ? onBackPress(closeAi) : undefined), [ai, closeAi]);
  useEffect(() => (scan ? onBackPress(closeScan) : undefined), [scan, closeScan]);
  const sendToAi = async () => {
    const page = docRef.current.pages[0];
    if (!ai || !page || aiSending) return;
    setAiSending(true);
    // 고치던 글상자·도형은 끝내고 그린다
    setEditingBox(null);
    setSelectedBox(null);
    setSelectedShape(null);
    setSelectedSticker(null);
    setCropping(false);
    const app = AI_APPS.find((a) => a.id === aiApp) ?? AI_APPS[0];
    try {
      await new Promise((r) => setTimeout(r, 60));
      const shot = docRef.current.assets[AI_SHOT_ID];
      const width = shot && shot.kind === "image" ? shot.width : 1600;
      const image = await pageFullImage(page, docRef.current, inkRef.current[page.id]?.present ?? [], width);
      if (!image) {
        showToast("보낼 그림을 만들지 못했습니다");
        return;
      }
      rememberAiApp(app.id);
      const via = await shareToAi(app.id, image.blob, aiText.trim());
      if (via === "cancelled") return;
      if (via === "app") showToast(`${app.label} 앱을 열었습니다. 그곳에서 전송을 누르세요${aiText.trim() ? " (적은 말은 클립보드에도 담았습니다)" : ""}`);
      else if (via === "chooser") showToast(isNativeApp ? `${app.label} 앱을 찾지 못해(또는 그림을 받지 않아) 공유 창을 열었습니다` : "보냈습니다");
      else showToast(`그림을 내려받았습니다. 열린 ${app.label}에 붙여넣거나 끌어 놓으세요${aiText.trim() ? " (적은 말은 클립보드에)" : ""}`);
      ai.onClose();
    } catch (err) {
      console.error(err);
      showToast("보내지 못했습니다");
    } finally {
      setAiSending(false);
    }
  };

  // ── 텍스트 상자·하이퍼링크 ─────────────────────────────
  const leaveTextMode = () => {
    setTextMode(false);
    setSelectedBox(null);
    setEditingBox(null);
    setConnectFrom(null);
    setSelectedArrow(null);
  };

  /** 고치던 것을 모두 놓는다 (읽기 모드·타임머신으로 갈 때) */
  const letGo = () => {
    leaveTextMode();
    setVeilMode(false);
    setSelectedSticker(null);
    setCropping(false);
    setSelectedShape(null);
    setSelection(null);
    setSpacer(null);
    setShapeTool(null);
    setPopover(null);
    setMenu(null);
    setWheel(null);
  };
  /** 필기 타임머신 (v1.3): 여는 동안은 읽기 모드 */
  const openTimeMachine = (pageId?: string) => {
    if (pageId && pageId !== currentIdRef.current) setCurrentId(pageId);
    letGo();
    setGrowOpen(false);
    setRecPanel(false);
    setTimeOpen((v) => v ?? { before: reading });
    setReading(true);
  };
  const closeTimeMachine = useCallback(() => {
    setTimeOpen((v) => {
      if (v && !v.before) setReading(false);
      return null;
    });
  }, []);
  const commitMoment = (pageId: string, strokes: Stroke[], message: string) => {
    setInk((b) => applyInk(b, pageId, { type: "commit", strokes }));
    showToast(message, { label: "실행 취소", run: () => setInk((b) => applyInk(b, pageId, { type: "undo" })) });
  };
  const saveMoment = (pageId: string, strokes: Stroke[], when: string) => {
    const made = duplicatePage(pageId, strokes);
    if (!made) return;
    showToast(`${when}의 필기를 바로 뒤 새 페이지로 담았습니다`, {
      label: "보기",
      run: () => {
        closeTimeMachine();
        setCurrentId(made);
      },
    });
  };

  const toggleReading = () => {
    const on = !reading;
    if (on) letGo();
    setTimeOpen(null);
    setReading(on);
    showToast(on ? "읽기 모드: 펜으로 써지지 않습니다 (링크·팝업 그림은 눌러 볼 수 있어요)" : "다시 쓸 수 있습니다");
  };

  // ── 상자 화살표 ──
  /** 이 상자(또는 팝업 그림, v0.52)에서 화살표 시작: 다음에 누른 상자·팝업 그림으로 잇거나, 누른 곳(아무 곳)을 가리킨다 */
  const startConnect = (fromId: string) => {
    setTextMode(true);
    setSelectedBox(findBox(fromId) ? fromId : null);
    setEditingBox(null);
    setSelectedArrow(null);
    setSelectedSticker(null);
    setCropping(false);
    setConnectFrom(fromId);
  };
  const connectTo = (target: ArrowTarget) => {
    const from = connectFrom;
    setConnectFrom(null);
    if (!from || !currentPage) return;
    const pageId = currentPage.id;
    const color = findBox(from)?.color ?? "#111111";
    // 같은 두 상자를 이미 이었으면 그 화살표를 고른다
    const id = (typeof target === "string" && currentPage.arrows?.find((a) => a.from === from && a.to === target)?.id) || newId("a");
    setDoc((d) => ({ ...d, pages: addArrow(d.pages, pageId, from, target, color, id).pages }));
    setSelectedBox(null);
    setSelectedArrow(id);
    showToast(
      typeof target === "string"
        ? "화살표로 이었습니다. 가운데 동그라미를 끌면 휘고, 막대에서 방향·색을 바꿉니다"
        : "화살표를 그었습니다. 끝 동그라미로 옮기고, 가운데 동그라미를 끌면 휩니다",
    );
  };
  const editArrows = (fn: (pages: Page[], pageId: string) => Page[]) => {
    if (!currentPage) return;
    const pageId = currentPage.id;
    setDoc((d) => ({ ...d, pages: fn(d.pages, pageId) }));
  };
  const deleteArrow = (id: string) => {
    const pageId = currentPage?.id;
    const arrow = currentPage?.arrows?.find((a) => a.id === id);
    editArrows((pages, pid) => removeArrow(pages, pid, id));
    setSelectedArrow(null);
    showToast("화살표를 지웠습니다", {
      label: "되돌리기",
      run: () =>
        arrow &&
        setDoc((d) => ({ ...d, pages: d.pages.map((p) => (p.id === pageId ? { ...p, arrows: [...(p.arrows ?? []), arrow] } : p)) })),
    });
  };

  /** 상자가 들어 있는 페이지를 찾아 목록을 바꾼다 (편집 중에 페이지를 넘겨도 맞는 페이지에) */
  const editBoxes = (boxId: string, fn: (pages: Page[], pageId: string, box: TextBox) => Page[]) =>
    setDoc((d) => {
      for (const p of d.pages) {
        const box = p.boxes?.find((b) => b.id === boxId);
        if (box) return { ...d, pages: fn(d.pages, p.id, box) };
      }
      return d;
    });

  /** 베일 만들기 (v0.28): 끈 자리(페이지 대비), 톡 누름이면 그 자리가 가운데인 기본 크기 */
  const createVeil = (r: { x: number; y: number; w: number; h: number }) => {
    if (!currentPage) return;
    const veil = r.w > 0 && r.h > 0 ? { ...newVeil(r.x + r.w / 2, r.y + r.h / 2), x: r.x, y: r.y, w: Math.max(0.02, r.w), h: Math.max(0.015, r.h) } : newVeil(r.x, r.y);
    setDoc((d) => ({ ...d, pages: addBox(d.pages, currentPage.id, veil) }));
    setSelectedBox(veil.id);
    setEditingBox(null);
  };

  const createBox = (x: number, y: number) => {
    if (!currentPage) return;
    setVeilMode(false);
    const box: TextBox = {
      id: newId("b"),
      x,
      y,
      text: "",
      size: boxSize,
      color: textColor,
      ...(boxBg ? { bg: boxBg } : {}),
      ...(boxBorderStyle ? { border: boxBorderStyle } : {}),
      ...newBoxFormat(boxFormat),
    };
    setDoc((d) => ({ ...d, pages: addBox(d.pages, currentPage.id, onLayer(box)) }));
    setSelectedBox(box.id);
    setEditingBox(box.id);
  };

  /** 글을 다 쓰면: 글도 링크도 없는 상자는 지운다 */
  const endEdit = (id: string) => {
    setEditingBox((e) => (e === id ? null : e));
    editBoxes(id, (pages, pageId, box) => {
      // 베일은 글이 없어도 둔다 (베일 위에 "?")
      if (!box.text.trim() && !box.link && !box.veil) return removeBox(pages, pageId, id);
      // 크기가 정해진 상자도 고른 글자 크기(size)는 그대로 둔다 (v0.29: 넘치면 화면에서만 줄여 보임)
      return pages;
    });
  };

  /**
   * 크기가 정해진 상자의 글자 크기를 size로 (v0.29): 그 크기로 글이 다 안 들어가면 상자 폭은 두고 아래로 늘린다 (페이지 끝까지).
   * 크기가 정해지지 않은 상자는 글자 크기만
   */
  const setBoxFontSize = (pages: Page[], pageId: string, box: TextBox, size: number): Page[] => {
    if (box.w == null || box.h == null) return patchBox(pages, pageId, box.id, { size });
    const page = pages.find((p) => p.id === pageId)!;
    const ratio = 1 / pageAspect(page, docRef.current.assets);
    const need = heightForSize(box, boxLabel(box, pages, docRef.current.hidden), size, ratio, measureFor(box));
    const h = need > box.h ? Math.min(1 - box.y, need) : box.h;
    return patchBox(pages, pageId, box.id, h === box.h ? { size } : { size, h });
  };

  /** 글자 작게/크게: 지금 보이는 글자 크기에서 한 단계 (크기가 정해진 상자는 모자라면 아래로 늘림) */
  const resizeBox = (id: string, step: 1 | -1) =>
    editBoxes(id, (pages, pageId, box) => {
      const page = pages.find((p) => p.id === pageId)!;
      const shown = box.w != null && box.h != null ? fittedSize(box, boxLabel(box, pages, docRef.current.hidden), 1 / pageAspect(page, docRef.current.assets)) : box.size;
      return setBoxFontSize(pages, pageId, box, stepBoxSize(shown, step));
    });

  /** 서식 (v0.25): 글꼴·굵게·기울임·밑줄·줄 맞춤·세로 맞춤. 다음 새 상자에도 쓴다 */
  const formatTextBox = (id: string, patch: BoxFormat) => {
    setBoxFormat((f) => cleanToolFormat({ ...f, ...patch }));
    editBoxes(id, (pages, pageId) => formatBox(pages, pageId, id, patch));
  };

  /** 글자 크기 고르기 (v0.25 → v0.29): 글자는 그 크기로, 크기가 정해진 상자에 다 안 들어가면 상자를 아래로 늘린다 */
  const sizeTextBox = (id: string, size: number) => {
    setBoxSize(size);
    editBoxes(id, (pages, pageId, box) => setBoxFontSize(pages, pageId, box, size));
  };

  const deleteBox = (id: string, message = "상자를 지웠습니다") => {
    // 되돌리기용: 이 상자와, 이 상자가 만든 돌아가기 링크, 이 상자에 닿은 화살표
    const removed: { pageId: string; box: TextBox }[] = [];
    const removedArrows: { pageId: string; arrow: BoxArrow }[] = [];
    for (const p of docRef.current.pages) {
      for (const b of p.boxes ?? []) if (b.id === id || b.backOf === id) removed.push({ pageId: p.id, box: b });
      for (const a of p.arrows ?? []) if (a.from === id || a.to === id) removedArrows.push({ pageId: p.id, arrow: a });
    }
    editBoxes(id, (pages, pageId) => removeBox(pages, pageId, id));
    setSelectedBox(null);
    setEditingBox(null);
    showToast(message, {
      label: "되돌리기",
      run: () =>
        setDoc((d) => {
          const pages = removed.reduce((ps, r) => addBox(ps, r.pageId, r.box), d.pages);
          return {
            ...d,
            pages: pages.map((p) => {
              const back = removedArrows.filter((r) => r.pageId === p.id).map((r) => r.arrow);
              return back.length ? { ...p, arrows: [...(p.arrows ?? []), ...back] } : p;
            }),
          };
        }),
    });
  };

  // 복사·잘라내기·붙여넣기 (링크도 함께). 다른 문서에 붙여도 된다
  const findBox = (id: string) => docRef.current.pages.flatMap((p) => p.boxes ?? []).find((b) => b.id === id);

  /** 상자를 클립보드에 담는다. 시스템 클립보드에는 보이는 글자를 넣는다 (다른 앱에 붙일 수 있게) */
  const copyBox = (id: string, systemText = true): BoxClip | null => {
    const box = findBox(id);
    if (!box) return null;
    const clip = makeClip(docRef.current.id, [box], docRef.current.pages, docRef.current.hidden);
    putClip({ kind: "boxes", clip });
    if (systemText) navigator.clipboard?.writeText(clip.labels.join("\n")).catch(() => {});
    return clip;
  };

  const cutBox = (id: string, systemText = true) => {
    if (copyBox(id, systemText)) deleteBox(id, "상자를 잘라냈습니다. 붙일 곳에서 붙여넣기");
  };

  const pasteClip = (from: BoxClip | null = boxClip, at?: { x: number; y: number }) => {
    if (!from || !currentPage) return;
    const clip: BoxClip = { ...from, boxes: from.boxes.map((b) => (b.veil ? b : pastedHere(b))) };
    const target = currentPage.id;
    const r = pasteBoxes(docRef.current.pages, target, clip, docRef.current.id, at);
    if (!r.ids.length) return;
    // 미리 계산한 결과를 그대로 쓴다 (setBoxLink가 만드는 돌아가기 링크 id까지 같게)
    setDoc((d) => ({ ...d, pages: d.pages === docRef.current.pages ? r.pages : pasteBoxes(d.pages, target, clip, d.id, at).pages }));
    setTextMode(true);
    setSelectedBox(r.ids[r.ids.length - 1]);
    setEditingBox(null);
    if (r.unlinked) showToast("다른 문서의 페이지 링크는 글자만 붙였습니다");
  };

  /** 다른 앱에서 복사한 글: 새 글상자로 (웹 주소 하나면 링크 상자로) */
  const pasteText = (text: string, at?: { x: number; y: number }) => {
    if (!currentPage) return;
    const trimmed = text.trim().slice(0, 2000);
    if (!trimmed) return;
    const box = { ...textToBox(trimmed, textColor, undefined, boxBg), ...newBoxFormat(boxFormat) };
    const clip: BoxClip = { docId: docRef.current.id, boxes: [box], labels: [trimmed] };
    pasteClip(clip, at);
  };

  /** 상자를 그 자리 옆에 하나 더 (클립보드는 그대로) */
  const duplicateBox = (id: string) => {
    const box = findBox(id);
    if (!box || !currentPage) return;
    const clip = makeClip(docRef.current.id, [box], docRef.current.pages, docRef.current.hidden);
    pasteClip(clip);
  };

  // ── 이미지 스티커 ───────────────────────────────────────
  const findSticker = (id: string) => {
    for (const page of docRef.current.pages) {
      const sticker = page.stickers?.find((s) => s.id === id);
      if (sticker) return { page, sticker };
    }
    return null;
  };

  /** 스티커가 들어 있는 페이지를 찾아 목록을 바꾼다 */
  const editSticker = (id: string, fn: (pages: Page[], pageId: string) => Page[]) =>
    setDoc((d) => {
      const owner = d.pages.find((p) => p.stickers?.some((s) => s.id === id));
      return owner ? { ...d, pages: fn(d.pages, owner.id) } : d;
    });

  /** 팝업 그림 켜고 끄기 (v0.27): 작은 아이콘 ↔ 원래 크기, 가운데는 같은 자리 */
  const toggleStickerPopup = (id: string) => {
    const page = docRef.current.pages.find((p) => p.stickers?.some((s) => s.id === id));
    const s = page?.stickers?.find((x) => x.id === id);
    if (!page || !s) return;
    const asset = mediaAsset(docRef.current.assets, s.asset);
    const next = togglePopup(s, !s.popup, asset?.width || 4, asset?.height || 3, pageAspect(page, docRef.current.assets));
    setCropping(false);
    // 팝업을 끄면 그 아이콘에 이은 화살표도 지운다 (v0.52 — 원래 크기 스티커에는 화살표가 붙지 않는다)
    const dropped = next.popup ? [] : (page.arrows ?? []).filter((a) => a.from === id || a.to === id);
    editSticker(id, (pages, pageId) => replaceSticker(pages, pageId, next).map((p) => (p.id === pageId && dropped.length ? dropArrowsOf(p, id) : p)));
    if (next.popup) showToast(s.video ? "팝업 아이콘: 누르면 크게 재생합니다 (모서리로 아이콘 크기)" : "팝업 그림: 작은 아이콘을 누르면 크게 보입니다 (모서리로 아이콘 크기)");
    else if (!dropped.length) showToast("팝업을 껐습니다 (원래 크기)");
    else
      showToast(`팝업을 껐습니다 (원래 크기) · 이 그림의 화살표 ${dropped.length}개도 지웠습니다`, {
        label: "되돌리기",
        run: () =>
          setDoc((d) => ({
            ...d,
            pages: d.pages.map((p) =>
              p.id === page.id ? { ...p, stickers: (p.stickers ?? []).map((x) => (x.id === id ? s : x)), arrows: [...(p.arrows ?? []), ...dropped] } : p,
            ),
          })),
      });
  };

  const selectSticker = (id: string, style = false) => {
    if (findSticker(id)?.sticker.locked) return lockedNotice("sticker", id);
    setSelectedSticker(id);
    setCropping(false);
    setSelectedBox(null);
    setEditingBox(null);
    setPopover(null);
    if (style) setStickerStyleReq((n) => n + 1);
  };

  const deselectSticker = () => {
    setSelectedSticker(null);
    setCropping(false);
  };

  /** 그림 파일을 지금 페이지에 스티커로 붙인다 (at: 가운데로 둘 자리, 페이지 대비) */
  const insertStickers = async (files: File[], at?: { x: number; y: number }) => {
    const pageId = currentIdRef.current;
    let last: string | null = null;
    let i = 0;
    for (const file of files) {
      if (isVideoFile(file) || isAudioFile(file)) {
        await insertVideoStickers([file], true, at);
        continue;
      }
      try {
        if (/hei[cf]|tiff?$/i.test(file.name)) showToast(`${file.name} 변환 중…`);
        const prep = await prepareImage(file, STICKER_MAX_SIDE);
        const id = newId("img");
        await storeAsset(docRef.current.id, id, prep.blob);
        const asset: Asset = {
          kind: "image",
          id,
          name: prep.name,
          mime: prep.mime,
          width: prep.width,
          height: prep.height,
          url: URL.createObjectURL(prep.blob),
        };
        const page = docRef.current.pages.find((p) => p.id === pageId);
        if (!page) return;
        const sticker = onLayer(newSticker(id, prep.width, prep.height, pageAspect(page, docRef.current.assets), at, i++));
        setDoc((d) => ({ ...d, assets: { ...d.assets, [id]: asset }, pages: addStickers(d.pages, pageId, [sticker]) }));
        last = sticker.id;
      } catch (err) {
        console.error(err);
        showToast(`${file.name}: ${err instanceof Error ? err.message : "붙이지 못했습니다"}`);
      }
    }
    if (last) {
      selectSticker(last);
      showToast("스티커를 붙였습니다. 끌어서 옮기고, 모서리로 크기, 위 손잡이로 돌리기");
    }
  };

  /** 동영상·소리를 지금 페이지 위에 (v0.82): 장면 그림 스티커 + 재생할 원본. popup: 작은 아이콘으로 */
  const placeVideo = (scene: { id: string; blob: Blob; name: string; width: number; height: number }, video: NonNullable<Sticker["video"]>, extra: Asset | null, popup: boolean, at?: { x: number; y: number }, index = 0) => {
    const page = docRef.current.pages.find((p) => p.id === currentIdRef.current);
    if (!page) return;
    const aspect = pageAspect(page, docRef.current.assets);
    const asset: Asset = { kind: "image", id: scene.id, name: scene.name, mime: scene.blob.type, width: scene.width, height: scene.height, url: URL.createObjectURL(scene.blob) };
    let sticker: Sticker = { ...newSticker(scene.id, scene.width, scene.height, aspect, at, index), video };
    if (popup) sticker = togglePopup(sticker, true, scene.width, scene.height, aspect);
    sticker = onLayer(sticker);
    setDoc((d) => ({ ...d, assets: { ...d.assets, [scene.id]: asset, ...(extra ? { [extra.id]: extra } : {}) }, pages: addStickers(d.pages, page.id, [sticker]) }));
    setTextMode(false);
    selectSticker(sticker.id);
    showToast(popup ? "팝업 아이콘을 넣었습니다. 누르면 재생, 끌면 옮기기" : "동영상을 넣었습니다. 누르면 크게 재생, 끌면 옮기기");
  };

  const insertVideoStickers = async (files: File[], popup: boolean, at?: { x: number; y: number }) => {
    let i = 0;
    for (const file of files) {
      try {
        if (!isVideoFile(file) && !isAudioFile(file)) throw new Error("동영상·소리 파일이 아닙니다");
        showToast(`${file.name} 여는 중…`);
        const prep = await prepareVideo(file, true);
        if (!prep.still) throw new Error("장면 그림을 만들지 못했습니다");
        const [videoId, sceneId] = [newId("video"), newId("img")];
        const docId = docRef.current.id;
        await storeAsset(docId, videoId, prep.blob);
        await storeAsset(docId, sceneId, prep.still);
        const video: Asset = {
          kind: "video",
          id: videoId,
          name: prep.name,
          mime: prep.mime,
          width: prep.width,
          height: prep.height,
          duration: prep.duration,
          poster: prep.poster,
          url: URL.createObjectURL(prep.blob),
        };
        placeVideo({ id: sceneId, blob: prep.still, name: prep.name, width: prep.width, height: prep.height }, { asset: videoId }, video, popup, at, i++);
      } catch (err) {
        console.error(err);
        showToast(`${file.name}: ${err instanceof Error ? err.message : "넣지 못했습니다"}`);
      }
    }
  };

  /** 인터넷 영상 (v0.82): 미리 보기 그림을 받아 스티커로. 원본 주소만 적어 둔다 */
  const insertVideoLink = async (link: VideoLink, popup: boolean, at?: { x: number; y: number }) => {
    try {
      showToast("영상 정보를 가져오는 중…");
      const poster = await linkPoster(link);
      const id = newId("img");
      await storeAsset(docRef.current.id, id, poster.blob);
      placeVideo({ id, blob: poster.blob, name: poster.title, width: poster.width, height: poster.height }, { url: link.url }, null, popup, at);
    } catch (err) {
      console.error(err);
      showToast("영상 링크를 넣지 못했습니다");
    }
  };

  /** 필기 스티커 (v0.82): 고른 도안·색의 그림을 스티커로. 같은 것이 이미 문서에 있으면 그 원본을 함께 쓴다 */
  const packAsset = async (ref: PackRef): Promise<Asset & { kind: "image" }> => {
    const d = docRef.current;
    const have = packAssetIn(d.pages, ref, (id) => !!mediaAsset(d.assets, id));
    if (have) return mediaAsset(d.assets, have) as Asset & { kind: "image" };
    // 기능 스티커 (v1.4): 앱이 그린 그림
    const fnKind = FN_KINDS.find((m) => ref.id === `fn/${m.kind}`);
    if (fnKind) {
      const blob = new Blob([fnSvg(fnKind.kind)], { type: "image/svg+xml" });
      const id = newId("img");
      await storeAsset(d.id, id, blob);
      return { kind: "image", id, name: `${fnKind.name} 스티커`, mime: blob.type, width: 96, height: 96, url: URL.createObjectURL(blob) };
    }
    const pack = await loadStickerPack();
    const design = pack.designs.find((x) => x.id === ref.id);
    const picture = pack.pictures.find((x) => x.id === ref.id);
    let blob: Blob;
    let [width, height] = [0, 0];
    if (design) {
      const color = pack.colors.find((c) => c.id === ref.color) ?? pack.colors[0];
      blob = new Blob([packSvg(design, color)], { type: "image/svg+xml" });
      [width, height] = [design.w, design.h];
    } else {
      const url = picture && pictureUrl(picture.id);
      if (!url) throw new Error("없는 스티커입니다");
      blob = await fetch(url).then((r) => r.blob());
      const bmp = await createImageBitmap(blob);
      [width, height] = [bmp.width, bmp.height];
      bmp.close();
    }
    const id = newId("img");
    await storeAsset(d.id, id, blob);
    return { kind: "image", id, name: design?.name ?? picture!.name, mime: blob.type, width, height, url: URL.createObjectURL(blob) };
  };

  const insertPackSticker = async (ref: PackRef, at?: { x: number; y: number }) => {
    setStickerPicker(null);
    setSelection(null);
    const pageId = currentIdRef.current;
    try {
      const asset = await packAsset(ref);
      const page = docRef.current.pages.find((p) => p.id === pageId);
      if (!page) return;
      const aspect = pageAspect(page, docRef.current.assets);
      const n = (page.stickers ?? []).filter((x) => x.pack).length;
      const sticker: Sticker = { ...newSticker(asset.id, asset.width, asset.height, aspect, at, at ? 0 : n % 6, packWidth(ref.id, asset.width, asset.height, aspect)), pack: ref, ...layerTag() };
      setDoc((d) => ({ ...d, assets: { ...d.assets, [asset.id]: asset }, pages: addStickers(d.pages, pageId, [sticker]) }));
      try {
        localStorage.setItem(STICKER_RECENT_KEY, JSON.stringify(addRecent(parseRecent(readSetting(STICKER_RECENT_KEY)), ref)));
      } catch {
        // 최근 목록을 적지 못해도 스티커는 붙는다
      }
      setTextMode(false);
      selectSticker(sticker.id);
      showToast("스티커를 붙였습니다. 모서리를 끌어 크기, 위 손잡이로 돌리기, 붓 단추에서 색 바꾸기");
    } catch (err) {
      console.error(err);
      showToast("스티커를 붙이지 못했습니다");
    }
  };

  // ── 기능 스티커 (v1.4, SPEC 6장) ──
  const fns = useStickerFns({
    onLayer,
    docRef,
    inkRef,
    currentIdRef,
    setDoc,
    setCurrentId,
    packAsset,
    takeSelection: () => {
      const g = pageGeometry();
      const b = g && strokesBounds(selectedStrokes(), g.size, 0);
      return g && b ? { x: b.x0 / g.size.width, y: b.y0 / g.size.height, w: (b.x1 - b.x0) / g.size.width, h: (b.y1 - b.y0) / g.size.height } : null;
    },
    letGo: () => letGo(),
    follow: (link) => followLink(link),
    startRecord: async () => {
      setRecPanel(false);
      try {
        await startRecording(docRef.current.id);
        showToast("음성 메모를 녹음합니다. 스티커를 다시 누르면 마칩니다");
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : "녹음을 시작하지 못했습니다");
        return false;
      }
    },
    finishRecord: () => void finishRecording(),
    revealed,
  });
  fnsRef.current = fns;
  const [collect, setCollect] = useState<{ start?: CollectTab; tag?: string } | null>(null);
  const closeCollect = useCallback(() => setCollect(null), []);
  const [bookOpen, setBookOpen] = useState(false);
  const collectItem = { label: "모아 보기", note: "태그를 붙인 자료와 중요·질문·시험·오답·복습", icon: <Layers size={18} />, onSelect: () => setCollect({}) };
  const bookItem = { label: "단권화 노트", note: "여러 문서에서 형광펜으로 칠한 곳을 색별로 한데", icon: <BookMarked size={18} />, onSelect: () => setBookOpen(true) };
  const mapItem = { label: "개념 관계도", note: "선으로 이은 필기를 한 그림으로", icon: <Network size={18} />, onSelect: () => setMapOpen(true) };
  /** 영어 단어장 (v1.12). draft: 한꺼번에 담을 글 */
  const [wordBook, setWordBook] = useState<{ draft?: string } | null>(null);
  const openWordBook = useCallback(() => setWordBook({}), []);
  // 살아 있는 연표 (v1.13): 창을 닫고 쪽에서 필기 자리를 고른 뒤 쓰던 것을 이어서
  const [timeline, setTimeline] = useState<{ draft?: TimeDraft } | null>(null);
  const [timePick, setTimePick] = useState<TimeDraft | null>(null);
  const yearItem = { label: "연표", note: "노트에 적힌 연도와 사건이 저절로 모입니다", icon: <GitCommitHorizontal size={18} />, onSelect: () => setTimeline({}) };
  const pickedTime = (page: Page, r: { area: Area | null; at: { x: number; y: number } } | null) => {
    if (!timePick) return;
    const area = r && (r.area ?? areaAround(r.at, seenInk(page.id), pageAspect(page, doc.assets)));
    setTimeline({ draft: area ? { ...timePick, spot: { docId: doc.id, pageId: page.id, area } } : timePick });
    setTimePick(null);
  };
  // 본문에서 낱말 고르기 (v1.14): 쪽 위에서 골라 담는다. 다른 도구를 고르면 그만둔다
  const wordPick = useWordPick({
    docId: doc.id,
    openBook: openWordBook,
    onStart: () => {
      setWordBook(null);
      setTextMode(false);
      setSelectedBox(null);
      setEditingBox(null);
      setSelectedSticker(null);
      setSelectedShape(null);
      setSelection(null);
      setMenu(null);
      if (tool === "lasso" || tool === "scissors") setTool(activePreset.tool);
    },
  });
  const keptWords = useLibraryView()?.lib.words;
  const pickOn = wordPick.on;
  const cancelPick = wordPick.cancel;
  const toolNow = `${tool}|${activePresetId}|${textMode}|${!!shapeTool}|${lecture}|${!!timeOpen}|${!!fns.picking}|${!!timePick}`;
  const pickTool = useRef<string | null>(null);
  useEffect(() => {
    if (!pickOn) pickTool.current = null;
    else if (pickTool.current === null) pickTool.current = toolNow;
    else if (pickTool.current !== toolNow) cancelPick();
  }, [pickOn, toolNow, cancelPick]);
  const wordItem = { label: "영어 단어장", note: "외우고 싶은 낱말을 담아 외우기", icon: <Languages size={18} />, onSelect: openWordBook };
  const gatherItem = { label: "노트 정리", icon: <Layers size={18} />, children: [[collectItem, bookItem, mapItem, yearItem, wordItem]] };
  /** 글의 영어 낱말들: 하나면 바로 사전 · 담기, 여럿이면 고르기 (v1.12, 바로 담기 v1.14) */
  /** keep: 낱말 하나면 "단어장에 담기"까지. 글상자 메뉴는 길어서 사전 줄만 (사전 창에 담기 단추가 있다) */
  const dictItems = (text: string, keep = true): MenuRow => {
    const list = isEnglishTerm(text) ? [text.replace(/\s+/g, " ").trim()] : englishWords(text, 60).filter((w) => !isPlainWord(w));
    if (!list.length) return [];
    const look = (w: string): MenuItem => ({
      label: list.length > 1 ? w : `영어사전: ${w}`,
      note: termOf(readyDict(), w).m || undefined,
      icon: <BookA size={18} />,
      onSelect: () => openSearch(w, "en"),
    });
    if (list.length === 1) return [look(list[0]), keep && { label: "단어장에 담기", icon: <BookPlus size={18} />, onSelect: () => void wordPick.keepOne(list[0], currentPage?.id) }];
    return [
      {
        label: "영어 낱말",
        note: `사전에서 찾기 · 단어장에 담기`,
        icon: <BookA size={18} />,
        children: [
          list.slice(0, 7).map(look),
          [
            { label: "한꺼번에 단어장에", icon: <Languages size={18} />, onSelect: () => setWordBook({ draft: text }) },
            { label: "본문에서 고르기", icon: <TextSelect size={18} />, onSelect: () => wordPick.start() },
          ],
        ],
      },
    ];
  };
  // ── 자료 태그 (v1.11, SPEC 6장 "태그로 모아 보기") ──
  const [tagging, setTagging] = useState<{ id: string; what: string; known: string[] } | null>(null);
  const openTags = async (id: string, what: string) => {
    const here = tagCounts(collectTagged([docRef.current])).map((t) => t.tag);
    const used = await usedTags().catch(() => []);
    setTagging({ id, what, known: knownTags([...new Set([...here, ...used])]) });
  };
  const retagHere = (ids: ReadonlySet<string>, add: string[], remove: string[]) => setDoc((d) => ({ ...d, pages: retag(d.pages, ids, add, remove) }));
  const taggedNow = (id: string) => tagsIn(findBox(id) ?? findSticker(id)?.sticker ?? {});
  const taggedName = (x: Sticker) => TAGGED_KINDS.find((k) => k.kind === stickerKind(x))!.name;
  /** 길게 누르기 메뉴의 "태그" */
  const tagItem = (id: string, what: string): MenuRow[number] => {
    const now = taggedNow(id);
    return { label: "태그", note: now.length ? now.map((t) => `#${t}`).join(" ") : undefined, icon: <Tag size={18} />, onSelect: () => void openTags(id, what) };
  };
  /** 이 쪽의 빈자리 (가로 1000 좌표): 지금 화면에 보이는 곳 → 쪽 전체. 다 찼으면 가장 덜 겹치는 곳 */
  const emptyPlace = (page: Page, w: number, h: number, size: { width: number; height: number }) => {
    const taken = usedAreas(page, docRef.current, inkRef.current[page.id]?.present ?? NO_STROKES, size);
    const edge = 20;
    const whole = { x0: edge, y0: edge, x1: size.width - edge, y1: size.height - edge };
    const r = pageGeometry()?.rect;
    const area = document.querySelector(".page-area")?.getBoundingClientRect();
    const seen = r?.width &&
      area && {
        x0: Math.max(whole.x0, ((area.left - r.left) / r.width) * size.width + edge),
        y0: Math.max(whole.y0, ((area.top - r.top) / r.height) * size.height + edge),
        x1: Math.min(whole.x1, ((area.right - r.left) / r.width) * size.width - edge),
        y1: Math.min(whole.y1, ((area.bottom - r.top) / r.height) * size.height - edge),
      };
    if (seen && seen.x1 - seen.x0 >= w && seen.y1 - seen.y0 >= h) {
      const at = clearSpot(w, h, seen, taken);
      if (!taken.some((t) => t.x1 > at.x && t.x0 < at.x + w && t.y1 > at.y && t.y0 < at.y + h)) return at;
    }
    return clearSpot(w, h, whole, taken);
  };
  /** 모아 보기에서 "이 쪽에 넣기" */
  const insertTagged = async (it: TagItem) => {
    setCollect(null);
    try {
      const got = await takeTagged(it, docRef.current);
      const page = docRef.current.pages.find((p) => p.id === currentIdRef.current);
      if (!got || !page) {
        showToast("자료를 찾지 못했습니다");
        return;
      }
      const size = { width: 1000, height: 1000 / pageAspect(page, docRef.current.assets) };
      if ("box" in got) {
        const r = boxRectPx(got.box.boxes[0], got.box.labels[0], size, true);
        const to = emptyPlace(page, r.w, r.h, size);
        pasteClip(got.box, { x: to.x / size.width, y: to.y / size.height });
      } else {
        const { stickers, heights } = got.sticker;
        const icon = stickers[0].popup?.w;
        const [w, h] = icon ? [icon * size.width, icon * size.width] : [stickers[0].w * size.width, heights[0] * size.height];
        const to = emptyPlace(page, w, h, size);
        // 붙여넣기는 큰 그림의 가운데를 이 자리에 맞춘다
        await pasteStickers(got.sticker, { x: to.x / size.width + stickers[0].w / 2, y: to.y / size.height + heights[0] / 2 });
      }
      showToast(`${it.docId === docRef.current.id ? `${it.pageNo ?? "숨긴 "}쪽` : `‘${it.title}’`}의 자료를 이 쪽에 넣었습니다. 끌어서 옮기세요`);
    } catch (err) {
      console.error(err);
      showToast("자료를 넣지 못했습니다");
    }
  };
  // 모아 보기·기기 알림에서 "그 쪽으로": 이 문서면 넘기고, 다른 문서면 저장하고 연다
  const goPlaceRef = useRef<(to: Place) => void>(() => undefined);
  goPlaceRef.current = (to) => {
    if (to.docId !== docRef.current.id) {
      landAt(to);
      void switchDoc(to.docId);
      return;
    }
    if (!docRef.current.pages.some((p) => p.id === to.pageId)) return;
    setCurrentId(to.pageId);
    if (to.area) fns.light(to.pageId, to.area);
  };
  useEffect(() => {
    if (aiMode) return;
    const land = takeLanding(doc.id);
    if (land?.area) fnsRef.current?.light(land.pageId, land.area);
    return onGoTo((to) => goPlaceRef.current(to));
  }, [doc.id, aiMode]);
  const voiceLength = (id: string) => {
    const rec = doc.recordings?.find((r) => r.id === id);
    return rec && doc.assets[rec.asset]?.kind === "audio" ? rec.parts.reduce((s, [, l]) => s + l, 0) / 1000 : null;
  };
  const fnItems = (id: string): MenuRow => {
    const fn = fnOf(findSticker(id)?.sticker);
    if (aiMode) return [];
    return [
      fn && { label: "메모 · 설정", icon: <Settings2 size={18} />, onSelect: () => fns.openCard(id) },
      {
        label: fn ? "기능 바꾸기" : "기능 지정",
        note: fn ? undefined : "누르면 모으기 · 복습 · 알림 · 연결 · 녹음…",
        icon: <Zap size={18} />,
        children: [
          FN_KINDS.map((m) => ({ label: m.name, icon: <img className="fn-menu-icon" src={fnIcon(m.kind)} alt="" />, checked: fn?.kind === m.kind, onSelect: () => fns.assign(id, m.kind) })),
          [!!fn && { label: "기능 빼기", icon: <Trash2 size={18} />, onSelect: () => fns.assign(id, null) }],
        ],
      },
    ];
  };

  /** 붙인 필기 스티커의 색 바꾸기 (자리·크기는 그대로) */
  const recolorSticker = async (id: string, color: string) => {
    const found = findSticker(id);
    if (!found?.sticker.pack?.color || found.sticker.pack.color === color) return;
    const ref = { id: found.sticker.pack.id, color };
    try {
      const asset = await packAsset(ref);
      const s = findSticker(id)?.sticker;
      if (!s) return;
      setDoc((d) => ({ ...d, assets: { ...d.assets, [asset.id]: asset }, pages: replaceSticker(d.pages, found.page.id, { ...s, asset: asset.id, pack: ref }) }));
    } catch (err) {
      console.error(err);
      showToast("색을 바꾸지 못했습니다");
    }
  };

  /** 수식·그래프 (v0.80): 그림을 만들어 스티커로 넣거나, 고친 그림으로 바꾼다 */
  const saveMath = async (math: MathSpec, picture: { svg: string; width: number; height: number; em?: number }) => {
    const target = mathDialog;
    setMathDialog(null);
    const pageId = currentIdRef.current;
    try {
      const blob = new Blob([picture.svg], { type: "image/svg+xml" });
      const id = newId("img");
      await storeAsset(docRef.current.id, id, blob);
      const name = math.kind === "graph" ? "함수 그래프" : "수식";
      const asset: Asset = { kind: "image", id, name, mime: blob.type, width: picture.width, height: picture.height, url: URL.createObjectURL(blob) };
      const old = target?.id ? findSticker(target.id) : null;
      if (old) {
        // 글자 크기가 그대로이게 그림 폭의 비율만큼. 자르기는 새 그림에 맞지 않으므로 뺀다
        const was = mediaAsset(docRef.current.assets, old.sticker.asset)?.width || picture.width;
        const w = Math.max(MIN_STICKER_W, Math.min(math.kind === "graph" ? 1 : 1.5, (old.sticker.w * picture.width) / was));
        const { crop: _crop, ...rest } = old.sticker;
        void _crop;
        setDoc((d) => ({ ...d, assets: { ...d.assets, [id]: asset }, pages: replaceSticker(d.pages, old.page.id, { ...rest, asset: id, w, math }) }));
        selectSticker(old.sticker.id);
        return;
      }
      const page = docRef.current.pages.find((p) => p.id === pageId);
      if (!page) return;
      const aspect = pageAspect(page, docRef.current.assets);
      const at = target?.at ?? visibleSpot();
      const first = newSticker(id, picture.width, picture.height, aspect, at);
      // 그래프는 가로 60%(세로로 길면 절반 높이까지), 수식은 글자 크기에 맞춘 폭
      const w = math.kind === "graph" ? Math.min(0.6, (0.5 * picture.width) / picture.height / aspect) : Math.min(0.9, ((picture.em ?? 4) * FORMULA_EM) / 1000);
      const h = (w * aspect * picture.height) / picture.width;
      const inside = (c: number, len: number) => Math.max(0, Math.min(1 - len, c - len / 2));
      const taken = stickersOf(page).map((s) => {
        const a = mediaAsset(docRef.current.assets, s.asset);
        return { x: s.x, y: s.y, w: s.w, h: a ? stickerHeight(s, a.width, a.height, aspect) : 0 };
      });
      const sticker: Sticker = { ...first, w, ...freeSpot({ x: inside(at?.x ?? 0.5, w), y: inside(at?.y ?? 0.5, h) }, w, h, taken), math, ...layerTag() };
      setDoc((d) => ({ ...d, assets: { ...d.assets, [id]: asset }, pages: addStickers(d.pages, pageId, [sticker]) }));
      selectSticker(sticker.id);
      showToast(`${math.kind === "graph" ? "그래프를" : "수식을"} 넣었습니다. 끌어서 옮기고, "고치기"로 다시 열기`);
    } catch (err) {
      console.error(err);
      showToast(math.kind === "graph" ? "그래프를 넣지 못했습니다" : "수식을 넣지 못했습니다");
    }
  };
  const editMath = (id: string) => {
    const math = findSticker(id)?.sticker.math;
    if (math) setMathDialog({ kind: math.kind, id });
  };
  /** 지금 화면에 보이는 페이지 부분의 가운데와 높이 (페이지 대비) */
  const visibleSpot = (): { x: number; y: number; high: number } | undefined => {
    const g = pageGeometry();
    const area = document.querySelector(".page-area")?.getBoundingClientRect();
    if (!g?.rect.width || !area) return undefined;
    const mid = (a0: number, a1: number, b0: number, b1: number) => (Math.max(a0, b0) + Math.min(a1, b1)) / 2;
    return {
      x: Math.max(0, Math.min(1, (mid(g.rect.left, g.rect.right, area.left, area.right) - g.rect.left) / g.rect.width)),
      y: Math.max(0, Math.min(1, (mid(g.rect.top, g.rect.bottom, area.top, area.bottom) - g.rect.top) / g.rect.height)),
      high: Math.max(0, Math.min(1, (Math.min(g.rect.bottom, area.bottom) - Math.max(g.rect.top, area.top)) / g.rect.height)),
    };
  };
  /** 자·삼각자·각도기·컴퍼스를 보이는 곳 가운데에 꺼내기. 여러 개면 조금씩 비켜서 */
  const takeOutTool = (kind: Instrument) => {
    const g = pageGeometry();
    const at = visibleSpot();
    if (!g || !at) return;
    if (tool !== "pen" && tool !== "highlighter") setTool(activePreset.tool);
    if (textMode) leaveTextMode();
    if (onInteractive) setWebMode("ink");
    const u = pxPerCm(g.size);
    const n = getMathTools().pageId === currentIdRef.current ? getMathTools().tools.length : 0;
    // 이미 꺼낸 것이 있으면 위·아래로 번갈아 (보이는 높이의 1/3까지) 비켜 놓는다
    const step = Math.min(5.5, (at.high * g.size.height) / u / 3) * [0, -1, 1, -0.5, 0.5][n % 5];
    placeTool(kind, currentIdRef.current, (at.x * g.size.width) / u - (kind === "compass" ? 1.5 : 0), (at.y * g.size.height) / u + step + (kind === "protractor" || kind === "compass" ? 2 : 0));
    // 컴퍼스 머리·각도기 위쪽이 보이는 곳 밖으로 나가지 않게 (자리가 모자라면 아래 끝 가까이까지만)
    const put = getMathTools().tools.find((t) => t.kind === kind);
    const up = put && (kind === "compass" ? 1 - hinge(put.size)[1] : kind === "protractor" ? put.size + 1 : 0);
    if (put && up) {
      const [high, low] = [at.y - at.high / 2, at.y + at.high / 2].map((v) => (v * g.size.height) / u);
      changeTool(kind, { y: Math.max(put.y, Math.min(high + up, low - 2)) });
    }
    showToast(
      kind === "compass"
        ? "컴퍼스: 빨간 바늘을 옮기고, ↔로 벌리고, 연필을 끌어 돌리면 호가 그려집니다"
        : kind === "protractor"
          ? "각도기: 팔 끝을 끌면 각을 읽습니다. 물결 단추로 그 각을 그립니다"
          : `${INSTRUMENTS.find((i) => i.kind === kind)!.label}: 손가락으로 옮기고, 변에 펜을 대고 그으세요`,
    );
  };

  const deleteSticker = (id: string, message = "스티커를 지웠습니다") => {
    const found = findSticker(id);
    if (!found) return;
    const { page, sticker } = found;
    const index = stickersOf(page).findIndex((s) => s.id === id);
    // 팝업 그림에 이은 화살표도 함께 지워지므로 되돌리기에 함께 (v0.52)
    const dropped = (page.arrows ?? []).filter((a) => a.from === id || a.to === id);
    editSticker(id, (pages, pageId) => removeSticker(pages, pageId, id));
    deselectSticker();
    showToast(message, {
      label: "되돌리기",
      run: () =>
        setDoc((d) => ({
          ...d,
          pages: d.pages.map((p) => {
            if (p.id !== page.id) return p;
            const list = [...(p.stickers ?? [])];
            list.splice(index, 0, sticker);
            return dropped.length ? { ...p, stickers: list, arrows: [...(p.arrows ?? []), ...dropped] } : { ...p, stickers: list };
          }),
        })),
    });
  };

  const makeStickerClip = async (id: string): Promise<StickerClip | null> => {
    const found = findSticker(id);
    if (!found) return null;
    const { page, sticker } = found;
    const d = docRef.current;
    const asset = mediaAsset(d.assets, sticker.asset);
    const aspect = pageAspect(page, d.assets);
    return {
      docId: d.id,
      stickers: [sticker],
      assets: await collectAssets(d.id, stickerAssetIds(sticker), d.assets),
      heights: [asset ? stickerHeight(sticker, asset.width, asset.height, aspect) : sticker.w * aspect],
    };
  };

  const copySticker = async (id: string, cut = false) => {
    const c = await makeStickerClip(id);
    if (!c) return;
    putClip({ kind: "stickers", clip: c });
    if (cut) deleteSticker(id, "스티커를 잘라냈습니다. 붙일 곳(다른 문서도)에서 붙여넣기");
    else showToast("스티커를 복사했습니다. 붙일 곳(다른 문서도)을 길게 눌러 붙여넣기");
  };

  /** 스티커 붙이기: 다른 문서의 스티커면 그림 원본도 이 문서에 넣는다 */
  const pasteStickers = async (c: StickerClip, at?: { x: number; y: number }) => {
    const pageId = currentIdRef.current;
    try {
      const imported = await importAssets(docRef.current, c.docId, c.assets, {}, !aiMode);
      const page = docRef.current.pages.find((p) => p.id === pageId);
      if (!page) return;
      const placed = placePasted(stickersOf(page), c.stickers, imported.assetMap, at, c.heights).map(pastedHere);
      setDoc((d) => ({ ...d, assets: { ...d.assets, ...imported.added }, pages: addStickers(d.pages, pageId, placed) }));
      const last = placed.at(-1);
      if (last) selectSticker(last.id);
    } catch (err) {
      console.error(err);
      showToast("스티커를 붙이지 못했습니다");
    }
  };

  const duplicateSticker = async (id: string) => {
    const c = await makeStickerClip(id);
    if (c) await pasteStickers(c);
  };

  /** 화면 좌표의 스티커 (위에 있는 것부터, 돌린 모양 그대로) */
  const stickerAt = (clientX: number, clientY: number): string | null => {
    const pageEl = document.querySelector<HTMLElement>(".page.current");
    const found = docRef.current.pages.find((p) => p.id === currentIdRef.current);
    const page = found && seenPage(found);
    if (!pageEl || !page?.stickers?.length) return null;
    const r = pageEl.getBoundingClientRect();
    const size = { width: pageEl.offsetWidth, height: pageEl.offsetHeight };
    const px = ((clientX - r.left) * size.width) / Math.max(1, r.width);
    const py = ((clientY - r.top) * size.height) / Math.max(1, r.height);
    for (const s of [...page.stickers].reverse()) {
      const b = shownBox(s, mediaAsset(docRef.current.assets, s.asset), size);
      const dx = px - b.cx;
      const dy = py - b.cy;
      const lx = dx * Math.cos(b.angle) + dy * Math.sin(b.angle);
      const ly = -dx * Math.sin(b.angle) + dy * Math.cos(b.angle);
      const pad = 6;
      if (Math.abs(lx) <= b.width / 2 + pad && Math.abs(ly) <= b.height / 2 + pad) return s.id;
    }
    return null;
  };

  /** 그 자리의 스티커를 고른다 (텍스트 모드에서 누르기, 고른 스티커 밖 누르기). 골랐으면 true */
  const pickStickerAt = (clientX: number, clientY: number): boolean => {
    const id = stickerAt(clientX, clientY);
    if (!id) return false;
    // 잠긴 그림 (v0.57): 고르지 않고 알린다
    if (findSticker(id)?.sticker.locked) {
      lockedNotice("sticker", id);
      return true;
    }
    if (id !== selectedSticker) selectSticker(id);
    return true;
  };

  // ── 잠금 (v0.57, SPEC 5장 boxes·stickers `locked`): 옮기기·크기·고치기·지우기를 막는다 ──
  const setBoxLocked = (id: string, on: boolean) => {
    editBoxes(id, (pages, pageId) => patchBox(pages, pageId, id, { locked: on ? true : undefined }));
    if (on) {
      setSelectedBox(null);
      setEditingBox(null);
      setSelectedArrow(null);
    }
    showToast(on ? "글상자를 잠갔습니다 — 옮기거나 고치지 않습니다 (길게 눌러 잠금 풀기)" : "글상자 잠금을 풀었습니다");
  };
  const setStickerLocked = (id: string, on: boolean) => {
    editSticker(id, (pages, pageId) => patchSticker(pages, pageId, id, { locked: on ? true : undefined }));
    if (on) deselectSticker();
    showToast(on ? "그림을 잠갔습니다 — 옮기거나 크기를 바꾸지 않습니다 (길게 눌러 잠금 풀기)" : "그림 잠금을 풀었습니다");
  };
  /** 잠긴 것을 눌렀을 때: 알림의 단추로 풀 수 있게 */
  const lockedNotice = (kind: "box" | "sticker", id: string) =>
    showToast(kind === "box" ? "잠긴 글상자입니다" : "잠긴 그림입니다", {
      label: "잠금 풀기",
      run: () => (kind === "box" ? setBoxLocked(id, false) : setStickerLocked(id, false)),
    });

  /** 클립보드에 든 것을 지금 페이지에 붙인다 (페이지면 지금 페이지 뒤에) */
  const pasteAny = (at?: { x: number; y: number }) => {
    const c = getClip();
    if (c?.kind === "boxes") pasteClip(c.clip, at);
    else if (c?.kind === "stickers") void pasteStickers(c.clip, at);
    else if (c?.kind === "ink") pasteInk(c.clip, at);
    else if (c?.kind === "pages") void pastePages(docRef.current.pages.findIndex((p) => p.id === currentIdRef.current) + 1);
  };

  // ── 다른 앱에서 복사한 것 (SPEC 5장): 앱 안 클립보드와 둘 중 나중에 복사한 쪽 ──────────
  /** 앱 안 클립보드에 담은 뒤 앱을 떠났거나 입력칸에서 복사했으면(또는 앱 안 클립보드가 비었으면) 기기 클립보드 먼저 */
  const preferSystem = () => !getClip() || leaveSeq.current > clipSeq.current;
  /**
   * 붙일 때 기기 클립보드를 먼저 읽을지 (v0.64): 위에 더해 안드로이드 앱은 기기 클립보드에 담긴 시각으로 — 앱 안에서 S펜으로
   * 캡처해 복사한 것(앱을 떠나지 않음)도 앱 안 클립보드보다 나중이면 그것을 붙인다
   */
  const systemFirst = async () => preferSystem() || !!systemIsNewer(await systemClipStamp(), clipCopiedAt());
  /** 기기 클립보드 글이 앱 안에서 복사한 상자의 글자 그대로면(복사할 때 함께 쓴 것) 상자를 붙인다 */
  const ownBoxText = (text: string) => {
    const c = getClip();
    return c?.kind === "boxes" && text === c.clip.labels.join("\n");
  };

  const nothingToPaste = (sys: SystemClip) =>
    showToast(sys.kind === "denied" ? sys.message : "붙여넣을 것이 없습니다. 다른 앱에서 그림·링크·글을 복사해 오세요");

  /** 페이지 안에 붙이기: 그림 → 스티커, 웹 주소 → 링크 상자, 글 → 글상자 */
  const pasteHere = async (at?: { x: number; y: number }) => {
    if (!(await systemFirst())) {
      pasteAny(at);
      return;
    }
    const sys = await readSystemClipboard();
    if (sys.kind === "image") await insertStickers([sys.file], at);
    else if (sys.kind === "text" && !ownBoxText(sys.text)) pasteText(sys.text, at);
    else if (getClip()) pasteAny(at);
    else nothingToPaste(sys);
  };

  /** 옆 페이지와 같은 비율의 빈 페이지 */
  const blankPage = (index: number): Extract<Page, { kind: "blank" }> => {
    const { pages, assets } = docRef.current;
    const neighbor = pages[index - 1] ?? pages[index];
    return { id: newPageId(), kind: "blank", background: "plain", aspect: neighbor ? basePageAspect(neighbor, assets) : A4_PORTRAIT };
  };

  /** 다른 앱의 글로 새 페이지: 유튜브·웹 주소 하나면 그 페이지, 아니면 빈 페이지 위 글상자 */
  const newPageFromText = (index: number, text: string) => {
    const trimmed = text.trim().slice(0, NEW_PAGE_TEXT_MAX);
    if (!/\s/.test(trimmed) && (parseYouTube(trimmed) || normalizeUrl(trimmed))) {
      addLink(index, trimmed);
      return;
    }
    const page = { ...blankPage(index), boxes: [{ ...textToBox(trimmed, textColor, { x: 0.06, y: 0.05 }, boxBg), ...newBoxFormat(boxFormat) }] };
    addAssetAndPages(null, index, [page]);
    showToast("복사한 글로 새 페이지를 만들었습니다");
  };

  /** 앱 안 클립보드를 새 페이지로: 페이지는 그대로, 글상자·스티커는 그것을 담은 빈 페이지 */
  const pasteClipAsPages = async (c: AppClip, index: number) => {
    if (c.kind === "pages") {
      await pastePages(index);
      return;
    }
    const blank = blankPage(index);
    if (c.kind === "ink") {
      // 올가미로 복사한 필기 (v0.43): 그 획을 담은 빈 페이지 (가로 기준 같은 크기·자리)
      const to = { width: 1000, height: 1000 / blank.aspect };
      const from = { width: 1000, height: 1000 * c.clip.aspect };
      const strokes = transformStrokes(c.clip.strokes, pasteAffine(c.clip.strokes, from, to, null, false), from, to).map((s) => ({ ...untwin(plain(s)), id: newId("s") }));
      setDoc((d) => ({ ...d, pages: insertPages(d.pages, index, [blank]) }));
      setInk((b) => ({ ...b, [blank.id]: { past: [], present: strokes, future: [] } }));
    } else if (c.kind === "boxes") {
      setDoc((d) => ({ ...d, pages: pasteBoxes(insertPages(d.pages, index, [blank]), blank.id, c.clip, d.id).pages }));
    } else {
      const imported = await importAssets(docRef.current, c.clip.docId, c.clip.assets, {}, !aiMode);
      const page = { ...blank, stickers: placePasted([], c.clip.stickers, imported.assetMap) };
      setDoc((d) => ({ ...d, assets: { ...d.assets, ...imported.added }, pages: insertPages(d.pages, index, [page]) }));
    }
    setCurrentId(blank.id);
  };

  /** 페이지 바에서 붙이기: 새 페이지로 (그림 → 이미지 페이지, 링크 → 웹 주소·유튜브 페이지, 글 → 글상자 페이지) */
  const pasteAsNewPage = async (index: number) => {
    const app = getClip();
    if (app && !(await systemFirst())) {
      await pasteClipAsPages(app, index);
      return;
    }
    const sys = await readSystemClipboard();
    if (sys.kind === "image") await addFiles([sys.file], index);
    else if (sys.kind === "text" && !ownBoxText(sys.text)) newPageFromText(index, sys.text);
    else if (app) await pasteClipAsPages(app, index);
    else nothingToPaste(sys);
  };

  /** 메뉴 이름: 무엇을 붙일지 (기기 클립보드는 읽기 전에는 모르므로 "복사한 그림·링크·글") */
  /** 메뉴 이름은 짧게 (무엇을 붙일지는 붙이고 나서 보인다). 페이지 안에서 복사한 페이지는 지금 페이지 뒤에 */
  // ── 크게 본 그림 위 판서 (v0.64, SPEC 5장 stickers "크게 본 그림 위 판서"): 펜 바의 지금 펜·지우개 그대로, 굵기는 페이지에서 보이던 만큼 ──
  /** 고른 동영상을 톡 눌러 열기 (v0.82) */
  const [popupReq, setPopupReq] = useState<{ id: string } | null>(null);
  const popupFrames = useMemo(() => docFrameUrls(doc.pages), [doc.pages]);
  const popupInkTool = tool !== "lasso" && tool !== "scissors" && !reading;
  const popupInk: PopupInk = {
    pen: popupInkTool,
    finger: popupInkTool && fingerDraw,
    onChange: (id, strokes) => {
      const st = docRef.current.pages.flatMap((p) => p.stickers ?? []).find((x) => x.id === id);
      if (!st) return;
      const { ink: _old, ...rest } = st;
      void _old;
      editSticker(id, (pages, pageId) => replaceSticker(pages, pageId, strokes.length ? { ...rest, ink: strokes } : rest));
    },
    tools: reading
      ? undefined
      : {
          palette: paletteOpen,
          onPalette: () => {
            setPopover(null);
            setPaletteOpen((v) => !v);
          },
          erasing,
          onEraser: () => (erasing ? selectPreset(activePresetId) : setTool("eraser")),
          color: activePreset.color,
        },
    render: ({ strokes, page: p, zoom: z, scale, onCommit }) => (
      <InkCanvas
        key={lowLatency ? "ll" : "std"}
        page={p}
        zoom={z}
        strokes={strokes}
        tool={tool}
        color={activePreset.color}
        width={activePreset.width * scale}
        eraserSize={eraserSize * scale}
        eraserTarget={eraserTarget}
        eraserMode={eraserMode}
        straightLine={activePreset.tool === "highlighter" && !!activePreset.straight}
        fixedWidth={evenPen}
        nib={activePreset.tool === "pen" ? activePreset.nib : undefined}
        opacity={activePreset.tool === "pen" ? activePreset.opacity : undefined}
        stabilize={stabilize}
        penButton={penButton}
        buttonHighlighter={buttonHighlighter ? { ...buttonHighlighter, width: buttonHighlighter.width * scale } : undefined}
        fingerDraw={fingerDraw}
        lowLatency={lowLatency}
        straighten={straighten}
        shapeOnLift={shapeOnLift}
        beautify={beautify}
        active={popupInkTool}
        onPenDoubleTap={reading || !penDoubleTap ? undefined : openWheel}
        onCommit={onCommit}
        shapeTool={shapeTool}
      />
    ),
  };

  /** 형성평가의 답 쓰는 칸 (v1.1): 지금 펜 그대로. 쓴 답은 창을 닫으면 사라진다 */
  const renderQuizInk = ({ strokes, page: p, erase, onCommit }: { strokes: Stroke[]; page: PageSize; erase: boolean; onCommit: (s: Stroke[]) => void }) => {
    // 굵기는 폭 900px 페이지에 쓸 때만큼
    const scale = 900 / Math.max(1, p.width);
    return (
      <InkCanvas
        page={p}
        zoom={1}
        strokes={strokes}
        tool={erase ? "eraser" : activePreset.tool}
        color={activePreset.color}
        width={activePreset.width * scale}
        eraserSize={eraserSize * scale}
        eraserMode={eraserMode}
        fixedWidth={evenPen}
        nib={activePreset.tool === "pen" ? activePreset.nib : undefined}
        opacity={activePreset.tool === "pen" ? activePreset.opacity : undefined}
        stabilize={stabilize}
        penButton="eraser"
        fingerDraw={fingerDraw}
        lowLatency={lowLatency}
        beautify={beautify}
        active
        onCommit={onCommit}
      />
    );
  };

  /** 임시 연습장의 필기층 (v1.8): 지금 펜·지우개 그대로, 본문에 쓸 때와 같은 굵기로. 가위로는 쓸 수 없으니 펜으로 */
  const renderPadInk = ({ strokes, page: p, scale, picking, onCommit, onLasso }: PadInk) => (
    <InkCanvas
      key={lowLatency ? "ll" : "std"}
      page={p}
      zoom={1}
      strokes={strokes}
      tool={picking ? "lasso" : tool === "scissors" ? activePreset.tool : tool}
      color={activePreset.color}
      width={activePreset.width * scale}
      eraserSize={eraserSize * scale}
      eraserTarget={eraserTarget}
      eraserMode={eraserMode}
      straightLine={activePreset.tool === "highlighter" && !!activePreset.straight}
      fixedWidth={evenPen}
      nib={activePreset.tool === "pen" ? activePreset.nib : undefined}
      opacity={activePreset.tool === "pen" ? activePreset.opacity : undefined}
      stabilize={stabilize}
      penButton={penButton}
      buttonHighlighter={buttonHighlighter ? { ...buttonHighlighter, width: buttonHighlighter.width * scale } : undefined}
      fingerDraw={fingerDraw}
      lowLatency={lowLatency}
      straighten={straighten}
      shapeOnLift={shapeOnLift}
      beautify={beautify}
      active
      onCommit={onCommit}
      onLasso={onLasso}
      shapeTool={shapeTool}
    />
  );
  /** 연습장에서 본문으로 (v1.8): 화면에서 보이던 크기 그대로, 연습장에 가리지 않은 자리 가운데에 */
  const insertPad = (list: Stroke[], from: PageSize, covered: number) => {
    const g = pageGeometry();
    const area = document.querySelector(".page-area")?.getBoundingClientRect();
    const b = strokesBounds(list, from);
    if (!g || !area || !b || !g.rect.width) return;
    const fit = Math.min(1, (g.rect.width * 0.94) / (b.x1 - b.x0), (g.rect.height * 0.94) / (b.y1 - b.y0));
    const w = (b.x1 - b.x0) * fit;
    const h = (b.y1 - b.y0) * fit;
    // 화면에 보이는 종이 (좁으면 종이 안에서 넘치는 만큼 넓힌다). 이미 있는 필기·글상자·스티커와 겹치지 않는 자리로
    const span = (lo: number, hi: number, len: number, min: number, max: number): [number, number] =>
      hi - lo >= len ? [lo, hi] : [Math.max(min, Math.min(lo, max - len)), Math.max(min, Math.min(lo, max - len)) + len];
    const [x0, x1] = span(Math.max(area.left, g.rect.left) + 6, Math.min(area.right - covered, g.rect.right) - 6, w, g.rect.left, g.rect.right);
    const [y0, y1] = span(Math.max(area.top, g.rect.top) + 6, Math.min(area.bottom, g.rect.bottom) - 6, h, g.rect.top, g.rect.bottom);
    const z = g.rect.width / g.size.width;
    const taken = [
      ...shownStrokes(strokesRef.current).flatMap((s) => {
        const t = strokesBounds([s], g.size, 0);
        return t ? [{ x0: g.rect.left + t.x0 * z, y0: g.rect.top + t.y0 * z, x1: g.rect.left + t.x1 * z, y1: g.rect.top + t.y1 * z }] : [];
      }),
      ...[...document.querySelectorAll(".page.current :is([data-box-id], [data-sticker-id], .fold-icon)")].map((el) => {
        const r = el.getBoundingClientRect();
        return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
      }),
    ];
    const at = clearSpot(w, h, { x0, y0, x1, y1 }, taken);
    const sh = inkShift();
    const k = fit / z;
    const tx = (at.x - g.rect.left) / z + sh.x * g.size.width - k * b.x0;
    const ty = (at.y - g.rect.top) / z + sh.y * g.size.height - k * b.y0;
    const placed = transformStrokes(list, [k, 0, 0, k, tx, ty], from, g.size).map((s) => pastedHere({ ...untwin(plain(s)), id: newId("s") }));
    inkAction({ type: "commit", strokes: [...strokesRef.current, ...placed] });
    if (lecture) showToast("본문에 넣었습니다", { label: "실행 취소", run: () => undoRef.current() });
    else {
      letGo();
      selectStrokes(placed);
      showToast("본문에 넣었습니다. 끌어서 자리를 옮기세요");
    }
  };

  const pasteHereLabel = (): string => (!aiMode && !preferSystem() && getClip()?.kind === "pages" ? "페이지 붙여넣기" : "붙여넣기");

  // 길게 누르기(펜·손가락)·오른쪽 클릭: 글상자 위면 상자 메뉴, 아니면 페이지 메뉴
  const onLongPress = (p: LongPress) => {
    setPopover(null);
    setAddMenu(null);
    // 손가락으로 연 메뉴는 손끝에 가리지 않게 조금 비켜서 연다 (자리 계산은 누른 점 그대로)
    const offset = p.pointerType === "touch" ? 18 : 0;
    const menuAt = { x: p.clientX + offset, y: p.clientY + offset };
    // 평소에는 링크 아닌 글상자가 누름을 통과시키므로 자리로 찾는다
    const hit = [...document.querySelectorAll<HTMLElement>(".page.current .text-box[data-box-id]")].reverse().find((el) => {
      const r = el.getBoundingClientRect();
      return p.clientX >= r.left - 4 && p.clientX <= r.right + 4 && p.clientY >= r.top - 4 && p.clientY <= r.bottom + 4;
    });
    if (hit) {
      setEditingBox(null);
      setMenu({ kind: "box", ...menuAt, boxId: hit.dataset.boxId! });
      return;
    }
    const shape = shapeAtClient(p.clientX, p.clientY);
    if (shape) {
      setEditingBox(null);
      setMenu({ kind: "shape", ...menuAt, strokeId: shape.id });
      return;
    }
    const sticker = stickerAt(p.clientX, p.clientY);
    if (sticker) {
      setEditingBox(null);
      setMenu({ kind: "sticker", ...menuAt, stickerId: sticker });
      return;
    }
    const pageEl = document.querySelector(".page.current");
    const r = pageEl?.getBoundingClientRect();
    const inside = r && p.clientX >= r.left && p.clientX <= r.right && p.clientY >= r.top && p.clientY <= r.bottom;
    setMenu({
      kind: "page",
      ...menuAt,
      at: inside ? { x: (p.clientX - r.left) / r.width, y: (p.clientY - r.top) / r.height } : undefined,
    });
    if (inside) void wordAt((p.clientX - r.left) / r.width, (p.clientY - r.top) / r.height).then((word) => word && setMenu((m) => (m?.kind === "page" && m.x === menuAt.x && m.y === menuAt.y ? { ...m, word } : m)));
  };
  /** 쪽의 이 자리에 있는 PDF 영어 낱말 (v1.12 사전). 쪽의 글자는 그때 읽고 남기지 않는다 */
  const pdfOf = (page: Page) => {
    const asset = page.kind === "pdf" ? doc.assets[page.asset] : undefined;
    return page.kind === "pdf" && asset?.kind === "pdf" ? { doc: asset.doc, index: page.pageIndex } : undefined;
  };
  const wordAt = async (x: number, y: number): Promise<string> => {
    const asset = !aiMode && currentPage?.kind === "pdf" ? doc.assets[currentPage.asset] : undefined;
    if (currentPage?.kind !== "pdf" || asset?.kind !== "pdf") return "";
    const f = cutFrameOf(currentPage);
    const runs = await pdfRuns(asset.doc, currentPage.pageIndex).catch(() => []);
    const word = wordUnder(runs, f.x + x * f.w, f.y + y * f.h);
    if (isPlainWord(word)) return "";
    // 메뉴에 뜻도 보이게 사전을 연다 (처음 한 번만 걸린다. 오래 걸리면 뜻 없이)
    await Promise.race([loadDict().catch(() => null), new Promise((done) => setTimeout(done, 600))]);
    return word;
  };

  /** 팝업 검색창 (v1.0): 상단 바·강의 바·글상자 메뉴·Ctrl+K. 문서를 나가면 닫는다 */
  const searchOpen = useSearch().open;
  useEffect(() => () => setSearch({ open: false }), []);
  /** 수업 도구 (v0.79): 페이지 메뉴·⋮ 더보기·강의 모드 넘기기 바 */
  const openClassTools = () => setClassTools({ open: true, small: false });
  /** 형성평가에 보일 문서: 감춘 레이어의 글상자·스티커는 뺀다 (v1.6) */
  const quizDoc = useMemo(() => {
    if (!quizOpen) return doc;
    const hiddenOf = (id: string) => (mirrored ? classHidden(classLayers, answered.has(id)) : myHidden);
    return { ...doc, pages: doc.pages.map((p) => shownPage(p, hiddenOf(p.id))) };
  }, [quizOpen, doc, mirrored, classLayers, answered, myHidden]);
  const openQuiz = () => {
    setPopover(null);
    setQuizOpen(true);
  };
  const quizItem = { label: "베일 형성평가", note: "베일로 가린 곳만 모아 문제로", icon: <ListChecks size={18} />, onSelect: openQuiz };
  const quizReady = useMemo(() => doc.pages.some((p) => !doc.hidden.includes(p.id) && canQuiz(p) && p.boxes?.some((b) => b.veil)), [doc.pages, doc.hidden]);
  const timeItem = (pageId?: string) => ({ label: "필기 타임머신", short: "타임머신", note: "필기한 과정을 돌려 보고 재생하기", icon: <History size={18} />, onSelect: () => openTimeMachine(pageId) });
  const padTab = usePadPrefs().tab;
  const openScratch = () => {
    const area = document.querySelector(".page-area");
    if (area) openPad({ width: area.clientWidth, height: area.clientHeight });
  };
  const padItem = { label: "연습장", note: "계산·낙서 뒤 버리거나 본문에", icon: <NotebookPen size={18} />, onSelect: openScratch };
  const toolsItem = { label: "수업 도구", note: "타이머 · 초시계 · 번호 뽑기", icon: <Timer size={18} />, onSelect: openClassTools };
  const menuGroups = (): { title?: string; quick?: MenuRow; groups: MenuGroups } => {
    if (!menu) return { groups: [] };
    if (menu.kind === "box") {
      const box = findBox(menu.boxId);
      if (!box) return { groups: [] };
      const id = box.id;
      const dangling = isDangling(box, doc.pages);
      const openLink = box.link &&
        !dangling && {
          label: box.link.type === "url" ? "링크 열기" : `${pageNumberLabel(doc.pages, doc.hidden, box.link.pageId)}으로 가기`,
          icon: box.link.type === "url" ? <ExternalLink size={18} /> : <Link2 size={18} />,
          onSelect: () => (box.link!.type === "url" ? openExternal(box.link!.url) : followLink(box.link!)),
        };
      // 잠긴 상자 (v0.57): 풀기·링크·화살표·복사만
      if (box.locked) {
        return {
          title: `${box.veil ? "베일" : box.link ? "링크" : "글상자"} (잠김)`,
          quick: [
            {
              label: "복사",
              icon: <Copy size={18} />,
              hint: "Ctrl+C",
              onSelect: () => {
                copyBox(id);
                showToast("상자를 복사했습니다. 붙일 곳을 길게 누르세요");
              },
            },
            { label: "복제", icon: <CopyPlus size={18} />, onSelect: () => duplicateBox(id) },
            { label: pasteHereLabel(), short: "붙여넣기", icon: <ClipboardPaste size={18} />, hint: "Ctrl+V", onSelect: () => void pasteHere() },
          ],
          groups: [
            [
              openLink,
              { label: "잠금 풀기", icon: <LockOpen size={18} />, onSelect: () => setBoxLocked(id, false) },
              !aiMode && !!box.veil && quizItem,
              !aiMode && boxTaggable(box) && tagItem(id, "글상자"),
              !box.veil && {
                label: "화살표",
                icon: <MoveUpRight size={18} />,
                onSelect: () => {
                  startConnect(id);
                  showToast("화살표 끝을 둘 곳이나 이을 상자·팝업 그림을 누르세요");
                },
              },
            ],
          ],
        };
      }
      return {
        title: box.veil ? "베일" : box.link ? "링크" : "글상자",
        quick: [
          {
            label: "복사",
            icon: <Copy size={18} />,
            hint: "Ctrl+C",
            onSelect: () => {
              copyBox(id);
              showToast("상자를 복사했습니다. 붙일 곳을 길게 누르세요");
            },
          },
          { label: "잘라내기", icon: <Scissors size={18} />, hint: "Ctrl+X", onSelect: () => cutBox(id) },
          { label: "복제", icon: <CopyPlus size={18} />, onSelect: () => duplicateBox(id) },
          { label: pasteHereLabel(), short: "붙여넣기", icon: <ClipboardPaste size={18} />, hint: "Ctrl+V", onSelect: () => void pasteHere() },
        ],
        groups: [
          [
            box.link &&
              !dangling && {
                label: box.link.type === "url" ? "링크 열기" : `${pageNumberLabel(doc.pages, doc.hidden, box.link.pageId)}으로 가기`,
                icon: box.link.type === "url" ? <ExternalLink size={18} /> : <Link2 size={18} />,
                onSelect: () => (box.link!.type === "url" ? openExternal(box.link!.url) : followLink(box.link!)),
              },
            {
              label: "글 고치기",
              icon: <Pencil size={18} />,
              onSelect: () => {
                setTextMode(true);
                setSelectedBox(id);
                setEditingBox(id);
              },
            },
            !aiMode && !!box.veil && quizItem,
            !aiMode && !box.veil && !!box.text.trim() && { label: "검색", icon: <Search size={18} />, onSelect: () => openSearch(box.text) },
            ...(!aiMode && !box.veil ? dictItems(box.text, false) : []),
            !box.veil && {
              label: "링크",
              icon: <Link2 size={18} />,
              onSelect: () => setLinkDialog({ boxId: id, created: false }),
            },
            !box.veil && {
              label: "화살표",
              icon: <MoveUpRight size={18} />,
              onSelect: () => {
                startConnect(id);
                showToast("화살표 끝을 둘 곳이나 이을 상자·팝업 그림을 누르세요");
              },
            },
            {
              label: "크기·위치",
              icon: <Type size={18} />,
              onSelect: () => {
                setTextMode(true);
                setSelectedBox(id);
              },
            },
            !aiMode && boxTaggable(box) && tagItem(id, "글상자"),
            !aiMode && !box.veil && layerItem(layerOf(box), (to) => editBoxes(id, (pages, pageId) => boxToLayer(pages, pageId, id, to))),
            { label: "잠그기", icon: <Lock size={18} />, onSelect: () => setBoxLocked(id, true) },
          ],
          [{ label: "지우기", icon: <Trash2 size={18} />, danger: true, onSelect: () => deleteBox(id) }],
        ],
      };
    }
    if (menu.kind === "shape") {
      const s = strokes.find((x) => x.id === menu.strokeId);
      if (!s || !hasShape(s)) return { groups: [] };
      const id = s.id;
      return {
        title: shapeName(s.shape),
        groups: [
          [
            { label: "크기·회전", icon: <Move size={18} />, onSelect: () => setSelectedShape(id) },
            { label: "지금 펜 색·굵기로", icon: <Paintbrush size={18} />, onSelect: () => restyleShape(id) },
            { label: "복제", icon: <CopyPlus size={18} />, onSelect: () => duplicateShape(id) },
          ],
          [{ label: "지우기", icon: <Trash2 size={18} />, danger: true, onSelect: () => deleteShape(id) }],
        ],
      };
    }
    if (menu.kind === "sticker") {
      const id = menu.stickerId;
      const found = findSticker(id);
      if (!found) return { groups: [] };
      // 잠긴 그림 (v0.57): 풀기·화살표(팝업)·복사만
      if (found.sticker.locked) {
        return {
          title: found.sticker.popup ? (found.sticker.video ? "팝업 동영상 (잠김)" : "팝업 그림 (잠김)") : found.sticker.video ? "동영상 (잠김)" : "스티커 (잠김)",
          quick: [
            { label: "복사", icon: <Copy size={18} />, hint: "Ctrl+C", onSelect: () => void copySticker(id) },
            { label: "복제", icon: <CopyPlus size={18} />, onSelect: () => void duplicateSticker(id) },
            { label: pasteHereLabel(), short: "붙여넣기", icon: <ClipboardPaste size={18} />, hint: "Ctrl+V", onSelect: () => void pasteHere() },
          ],
          groups: [
            fnItems(id),
            [
              { label: "잠금 풀기", icon: <LockOpen size={18} />, onSelect: () => setStickerLocked(id, false) },
              !aiMode && stickerTaggable(found.sticker) && tagItem(id, taggedName(found.sticker)),
              found.sticker.popup && {
                label: "화살표",
                icon: <MoveUpRight size={18} />,
                onSelect: () => {
                  startConnect(id);
                  showToast("화살표 끝을 둘 곳이나 이을 상자·팝업 그림을 누르세요");
                },
              },
            ],
          ],
        };
      }
      return {
        title: found.sticker.video ? "동영상" : "스티커",
        quick: [
          { label: "복사", icon: <Copy size={18} />, hint: "Ctrl+C", onSelect: () => void copySticker(id) },
          { label: "잘라내기", icon: <Scissors size={18} />, hint: "Ctrl+X", onSelect: () => void copySticker(id, true) },
          { label: "복제", icon: <CopyPlus size={18} />, onSelect: () => void duplicateSticker(id) },
          { label: pasteHereLabel(), short: "붙여넣기", icon: <ClipboardPaste size={18} />, hint: "Ctrl+V", onSelect: () => void pasteHere() },
        ],
        groups: [
          fnItems(id),
          [
            found.sticker.math && { label: found.sticker.math.kind === "graph" ? "그래프 고치기" : "수식 고치기", icon: <Pencil size={18} />, onSelect: () => editMath(id) },
            { label: "크기·위치", icon: <Move size={18} />, onSelect: () => selectSticker(id) },
            {
              label: found.sticker.video ? (found.sticker.popup ? "큰 그림으로" : "작은 아이콘으로") : found.sticker.popup ? "팝업 끄기" : "팝업 (누르면 크게)",
              icon: <Maximize2 size={18} />,
              onSelect: () => toggleStickerPopup(id),
            },
            // 팝업 그림은 아이콘이라 자르기는 팝업을 끄고 (원래 크기에서)
            ...(findSticker(id)?.sticker.popup
              ? []
              : [
                  {
                    label: "자르기",
                    icon: <Crop size={18} />,
                    onSelect: () => {
                      selectSticker(id);
                      setCropping(true);
                    },
                  },
                ]),
            { label: "꾸미기", icon: <Paintbrush size={18} />, onSelect: () => selectSticker(id, true) },
            {
              label: "순서",
              icon: <BringToFront size={18} />,
              children: [
                [
                  { label: "맨 앞으로", icon: <BringToFront size={18} />, onSelect: () => editSticker(id, (pages, pageId) => reorderSticker(pages, pageId, id, "front")) },
                  { label: "맨 뒤로", icon: <SendToBack size={18} />, onSelect: () => editSticker(id, (pages, pageId) => reorderSticker(pages, pageId, id, "back")) },
                ],
              ],
            },
            !aiMode && stickerTaggable(found.sticker) && tagItem(id, taggedName(found.sticker)),
            !aiMode && layerItem(layerOf(found.sticker), (to) => editSticker(id, (pages, pageId) => stickerToLayer(pages, pageId, id, to))),
            { label: "잠그기", icon: <Lock size={18} />, onSelect: () => setStickerLocked(id, true) },
            // 팝업 그림에서 화살표 (v0.52)
            ...(findSticker(id)?.sticker.popup
              ? [
                  {
                    label: "화살표",
                    icon: <MoveUpRight size={18} />,
                    onSelect: () => {
                      startConnect(id);
                      showToast("화살표 끝을 둘 곳이나 이을 상자·팝업 그림을 누르세요");
                    },
                  },
                ]
              : []),
          ],
          [{ label: "지우기", icon: <Trash2 size={18} />, danger: true, onSelect: () => deleteSticker(id) }],
        ],
      };
    }
    if (menu.kind === "pageItem") {
      const id = menu.pageId;
      const i = doc.pages.findIndex((p) => p.id === id);
      if (i < 0) return { groups: [] };
      const isHidden = doc.hidden.includes(id);
      return {
        title: `${i + 1}쪽`,
        quick: [
          { label: "복사", icon: <Copy size={18} />, onSelect: () => void copyPage(id) },
          { label: "잘라내기", icon: <Scissors size={18} />, disabled: doc.pages.length <= 1, onSelect: () => void copyPage(id, true) },
          { label: "복제", icon: <CopyPlus size={18} />, onSelect: () => duplicatePage(id) },
          { label: isHidden ? "보이기" : "숨기기", icon: isHidden ? <Eye size={18} /> : <EyeOff size={18} />, onSelect: () => toggleHidden(id) },
        ],
        groups: [
          [
            {
              label: "붙여넣기",
              icon: <ClipboardPaste size={18} />,
              children: [
                [
                  { label: "앞에 붙여넣기", short: "앞에", icon: <ClipboardPaste size={18} />, onSelect: () => void pasteAsNewPage(i) },
                  { label: "뒤에 붙여넣기", short: "뒤에", icon: <ClipboardPaste size={18} />, onSelect: () => void pasteAsNewPage(i + 1) },
                ],
              ],
            },
            canTemplateCopy(doc.pages[i]) && { label: "같은 바탕으로 새 페이지", icon: <FileStack size={18} />, onSelect: () => templateCopy(id) },
            canGrow(doc.pages[i]) && { label: "페이지 늘리기", icon: <Expand size={18} />, onSelect: () => openGrow(doc.pages[i]) },
            !aiMode && { ...timeItem(id), note: undefined },
            doc.pages[i].kind === "blank" && { label: "바탕 바꾸기", icon: <LayoutTemplate size={18} />, onSelect: () => openTemplatePicker(id, menu.x, menu.y) },
            { label: thumbPageId === id ? "썸네일에서 빼기" : "썸네일로 고르기", icon: <BookImage size={18} />, onSelect: () => void chooseThumb(id) },
            { label: "그림으로 내보내기", icon: <ImageDown size={18} />, onSelect: () => void exportPageImage(id) },
          ],
          [{ label: "삭제", icon: <Trash2 size={18} />, danger: true, disabled: doc.pages.length <= 1, onSelect: () => deletePage(id) }],
        ],
      };
    }
    if (menu.kind === "page") {
      const at = menu.at;
      return {
        title: currentPage ? (pageNumberLabel(doc.pages, doc.hidden, currentPage.id) ?? undefined) : undefined,
        quick: [
          { label: pasteHereLabel(), short: "붙여넣기", icon: <ClipboardPaste size={18} />, hint: "Ctrl+V", onSelect: () => void pasteHere(at) },
          { label: "실행 취소", icon: <Undo2 size={18} />, hint: "Ctrl+Z", disabled: !canUndo, onSelect: undo },
          { label: "다시 실행", icon: <Redo2 size={18} />, hint: "Ctrl+Y", disabled: !pageInk?.future.length, onSelect: () => inkAction({ type: "redo" }) },
          // 펜 원형 메뉴 (v0.67): 펜으로 같은 자리를 빠르게 두 번 눌러도 열린다
          (tool === "pen" || tool === "highlighter") && { label: "펜 메뉴", icon: <PenTool size={18} />, hint: "펜 두 번 톡", onSelect: () => openWheel(menu.x, menu.y) },
        ],
        groups: [
          !!menu.word && dictItems(menu.word),
          [
            {
              label: "넣기",
              icon: <Plus size={18} />,
              children: [
                [
                  at && {
                    label: "글상자",
                    icon: <Type size={18} />,
                    onSelect: () => {
                      setTextMode(true);
                      createBox(at.x, at.y);
                    },
                  },
                  { label: "이미지", icon: <ImagePlus size={18} />, onSelect: () => pickFile("sticker", pageIndex, at) },
                  { label: "스티커", icon: <StickerIcon size={18} />, onSelect: () => setStickerPicker({ at: at ?? undefined }) },
                  !aiMode && { label: "동영상", icon: <Film size={18} />, onSelect: () => setVideoDialog({ at: at ?? undefined, index: pageIndex + 1 }) },
                  { label: "도형", icon: <Shapes size={18} />, onSelect: () => setPopover({ kind: "shapes", ...pickerAt(menu.x, menu.y) }) },
                  { label: "수식", icon: <Sigma size={18} />, onSelect: () => setMathDialog({ kind: "formula", at: at ?? undefined }) },
                  { label: "함수 그래프", short: "그래프", icon: <ChartSpline size={18} />, onSelect: () => setMathDialog({ kind: "graph", at: at ?? undefined }) },
                  !aiMode && { label: "자·각도기·컴퍼스", short: "수학 도구", icon: <DraftingCompass size={18} />, onSelect: () => setPopover({ kind: "math", ...pickerAt(menu.x, menu.y) }) },
                  at && !aiMode && { label: "링크", icon: <Link2 size={18} />, onSelect: () => createLinkBox(at) },
                  at && {
                    label: "베일 (가리기)",
                    short: "베일",
                    icon: <Blinds size={18} />,
                    onSelect: () => {
                      setTextMode(true);
                      createVeil({ x: at.x, y: at.y, w: 0, h: 0 });
                    },
                  },
                  at && strokes.length > 0 && { label: "여백 넣기", short: "여백", icon: <UnfoldVertical size={18} />, onSelect: () => openSpacer(at.y) },
                ],
              ],
            },
            !aiMode && {
              label: "새 페이지",
              icon: <FilePlus2 size={18} />,
              children: [
                [
                  {
                    label: "빈 페이지 추가",
                    short: "빈 페이지",
                    icon: <FilePlus2 size={18} />,
                    // 빈 페이지에서는 같은 바탕(템플릿)으로 (v0.45)
                    onSelect: () => addBlank(pageIndex + 1, currentPage?.kind === "blank" ? currentPage.background : "plain"),
                  },
                  canTemplateCopy(currentPage) &&
                    currentPage?.kind !== "blank" && { label: "같은 바탕으로 새 페이지", short: "같은 바탕", icon: <FileStack size={18} />, onSelect: () => templateCopy(currentPage!.id) },
                  currentPage && { label: "페이지 복제", short: "복제", icon: <CopyPlus size={18} />, onSelect: () => duplicatePage(currentPage.id) },
                ],
              ],
            },
            !aiMode &&
              currentPage && {
                label: "이 페이지",
                icon: <FileStack size={18} />,
                children: [
                  [
                    { label: "페이지 복사", short: "복사", icon: <Copy size={18} />, onSelect: () => void copyPage(currentPage.id) },
                    { label: "페이지 잘라내기", short: "잘라내기", icon: <Scissors size={18} />, disabled: doc.pages.length <= 1, onSelect: () => void copyPage(currentPage.id, true) },
                  ],
                  [
                    currentPage.kind === "blank" && { label: "바탕 바꾸기", icon: <LayoutTemplate size={18} />, onSelect: () => openTemplatePicker(currentPage.id, menu.x, menu.y) },
                    { label: thumbPageId === currentPage.id ? "썸네일에서 빼기" : "썸네일로 고르기", short: "썸네일", icon: <BookImage size={18} />, onSelect: () => void chooseThumb(currentPage.id) },
                    canGrow(currentPage) && { label: "페이지 늘리기", short: "늘리기", note: "칸이 부족할 때 위·아래·옆에 종이 붙이기", icon: <Expand size={18} />, onSelect: () => openGrow(currentPage) },
                    !aiMode && timeItem(),
                    hasCutShape(currentPage.cut) && { label: "자르기 전 모양으로", icon: <Scissors size={18} />, onSelect: () => cutter.uncut(currentPage.id) },
                    { label: "그림으로 내보내기", short: "그림으로", icon: <ImageDown size={18} />, onSelect: () => void exportPageImage(currentPage.id) },
                  ],
                ],
              },
            !aiMode && isWebPage(currentPage) && { label: "새로고침", icon: <RotateCw size={18} />, onSelect: reloadWebPage },
          ],
          [
            !aiMode &&
              (lecture
                ? { label: "강의 끝내기", icon: <Minimize2 size={18} />, hint: "Esc", onSelect: exitLecture }
                : { label: "강의 모드", icon: <Presentation size={18} />, hint: "F5", onSelect: enterLecture }),
            !aiMode && toolsItem,
            !aiMode && padItem,
            !paletteOpen && { label: "펜 바 보이기", icon: <Palette size={18} />, onSelect: () => setPaletteOpen(true) },
            !aiMode && onAi && { label: "AI로 보내기", icon: <AiIcon size={18} />, onSelect: () => void startAi() },
          ],
          [strokes.length > 0 && { label: "필기 지우기", icon: <Eraser size={18} />, danger: true, onSelect: () => inkAction({ type: "clear" }) }],
        ],
      };
    }
    return {
      groups: [
        [
          { label: "이름 바꾸기", icon: <Pencil size={18} />, onSelect: rename },
          {
            label: "내보내기",
            icon: <Share2 size={18} />,
            children: [
              [
                { label: "레슨덱 파일로", short: "레슨덱 파일", note: "다른 기기·선생님과 나누기 (필기까지 그대로)", icon: <Share2 size={18} />, onSelect: exportDoc },
                { label: "PDF로 내보내기", short: "PDF", icon: <FileDown size={18} />, onSelect: () => setPdfOpen(true) },
                currentPage && { label: "이 페이지 그림으로", short: "그림", icon: <ImageDown size={18} />, onSelect: () => void exportPageImage(currentPage.id) },
              ],
            ],
          },
          !aiMode && libraryView && { label: "문서 정보 · 진도", icon: <NotebookPen size={18} />, onSelect: () => setInfoOpen(true) },
          !aiMode && { label: "문서 복제", icon: <CopyPlus size={18} />, onSelect: () => void duplicateThisDoc() },
        ],
        [
          !aiMode && toolsItem,
          !aiMode && padItem,
          !aiMode && quizItem,
          !aiMode && gatherItem,
          !aiMode && currentPage && timeItem(),
          {
            label: "보기",
            icon: <Eye size={18} />,
            children: [
              [
                {
                  label: "이어 보기 (세로 스크롤)",
                  short: "이어 보기",
                  icon: <Rows3 size={18} />,
                  checked: viewMode === "scroll",
                  onSelect: () => {
                    const next = viewMode === "scroll" ? "single" : "scroll";
                    setViewMode(next);
                    showToast(next === "scroll" ? "이어 보기: 페이지를 위아래로 스크롤합니다" : "한 장씩 보기: 옆으로 넘깁니다");
                  },
                },
                { label: "펜 바", icon: <PenTool size={18} />, checked: paletteOpen, onSelect: () => setPaletteOpen((v) => !v) },
                !aiMode && { label: "연습장 손잡이", icon: <NotebookPen size={18} />, checked: padTab, onSelect: () => setPadPrefs({ tab: !padTab }) },
                { label: "페이지 바", icon: <PanelLeft size={18} />, checked: pagePanelOpen, onSelect: () => setPagePanelOpen((v) => !v) },
              ],
              [{ label: "테마 · 화면 밝기", short: "테마", icon: <Palette size={18} />, onSelect: () => setThemeOpen(true) }],
            ],
          },
          {
            label: "필기 설정",
            icon: <Sparkles size={18} />,
            children: [
              [
                { label: "도형 보정", icon: <Ruler size={18} />, checked: straighten, onSelect: () => setStraighten((v) => !v) },
                { label: "필기 보정", icon: <Sparkles size={18} />, checked: beautify, onSelect: () => setBeautify((v) => !v) },
                { label: "입력 디버그", icon: <Activity size={18} />, checked: debugOpen, onSelect: () => setDebugOpen((v) => !v) },
              ],
            ],
          },
        ],
      ],
    };
  };

  /** "링크 만들기": 링크 상자를 만들고 바로 연결할 곳을 고른다 */
  const createLinkBox = (at?: { x: number; y: number }) => {
    if (!currentPage) return;
    setPopover(null);
    setTextMode(true);
    // 링크를 여러 개 만들어도 겹치지 않게 왼쪽 아래부터 위로 쌓는다
    let y = 0.86;
    const others = boxesOf(currentPage);
    while (y > 0.1 && others.some((b) => Math.abs(b.y - y) < 0.045 && Math.abs(b.x - 0.06) < 0.25)) y -= 0.06;
    const box: TextBox = { id: newId("b"), x: at?.x ?? 0.06, y: at?.y ?? y, text: "", size: DEFAULT_BOX_SIZE, color: LINK_COLOR };
    setDoc((d) => ({ ...d, pages: addBox(d.pages, currentPage.id, onLayer(box)) }));
    setSelectedBox(box.id);
    setEditingBox(null);
    setLinkDialog({ boxId: box.id, created: true, wasTextMode: textMode });
  };

  const applyLink = (link: BoxLink, addBack: boolean) => {
    if (!linkDialog) return;
    const { boxId } = linkDialog;
    const before = docRef.current.pages;
    const targetBoxes = (pages: Page[]) => (link.type === "page" ? boxesOf(pages.find((p) => p.id === link.pageId)).length : 0);
    const owner = before.find((p) => p.boxes?.some((b) => b.id === boxId));
    if (owner && link.type === "page" && addBack) {
      const after = setBoxLink(before, owner.id, boxId, link, addBack);
      if (targetBoxes(after) > targetBoxes(before)) {
        showToast(`${pageNumberLabel(after, docRef.current.hidden, link.pageId)}에 "돌아가기" 링크를 넣었습니다`);
      }
    }
    editBoxes(boxId, (pages, pageId) => setBoxLink(pages, pageId, boxId, link, addBack));
    setLinkDialog(null);
  };

  const removeLink = () => {
    if (!linkDialog) return;
    const { boxId } = linkDialog;
    editBoxes(boxId, (pages, pageId, box) => {
      const unlinked = setBoxLink(pages, pageId, boxId, undefined);
      return box.text.trim() ? unlinked : removeBox(unlinked, pageId, boxId);
    });
    setLinkDialog(null);
  };

  const closeLinkDialog = () => {
    if (!linkDialog) return;
    const { boxId, created, wasTextMode } = linkDialog;
    // 링크 만들기를 취소하면 빈 상자를 남기지 않고 원래 모드로 돌아간다
    if (created) {
      editBoxes(boxId, (pages, pageId, box) => (!box.link && !box.text.trim() ? removeBox(pages, pageId, boxId) : pages));
      if (wasTextMode) setSelectedBox(null);
      else leaveTextMode();
    }
    setLinkDialog(null);
  };

  /** 지금 웹 페이지를 처음 상태로 다시 불러오기 (퀴즈 진행 등은 사라진다) */
  const reloadWebPage = () => {
    if (!isWebPage(currentPage)) return;
    const id = currentPage.id;
    setWebReloads((m) => ({ ...m, [id]: (m[id] ?? 0) + 1 }));
    showToast("페이지를 다시 불러왔습니다");
  };

  const followLink = (link: BoxLink) => {
    if (link.type !== "page" || !docRef.current.pages.some((p) => p.id === link.pageId)) return;
    if (lectureRef.current) {
      // 강의 중 링크로 갔다가 돌아오면 그 쪽은 "본 쪽" (다음·이전으로 넘길 때 건너뜀)
      const r = followDetour(detours.current, currentIdRef.current, link.pageId);
      detours.current = r.trail;
      const seen = r.seen;
      if (seen) setSeenViaLink((list) => (list.includes(seen) ? list : [...list, seen]));
    }
    setCurrentId(link.pageId);
  };

  // ── 도구 ───────────────────────────────────────────────
  const selectPreset = (id: string) => {
    const p = presets.find((x) => x.id === id);
    if (!p) return;
    setShapeTool(null);
    leaveTextMode();
    setActivePresetId(id);
    setTool(p.tool);
    setLastByTool((m) => ({ ...m, [p.tool]: id }));
    setPopover(null);
    // 웹앱·동영상 페이지에서 펜을 고르면 판서할 생각이므로 판서 모드로 바꾼다
    if (onInteractive) setWebMode("ink");
  };

  const openPresetSettings = (id: string, rect: DOMRect) => {
    setPopover({ kind: "preset", id, left: rect.right + 10, top: Math.max(8, rect.top - 20) });
  };

  const onToolButton = (t: InkTool | "eraser", e: MouseEvent<HTMLButtonElement>) => {
    // 도형 모드에서 펜·형광펜·지우개를 누르면 도형 모드를 끝내고 그 도구로
    if (shapeTool) {
      setShapeTool(null);
      setPopover(null);
      if (t !== "eraser") {
        selectPreset(lastByTool[t]);
        return;
      }
    }
    if (textMode) {
      leaveTextMode();
      if (t !== "eraser") {
        selectPreset(lastByTool[t]);
        return;
      }
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const anchor = { left: Math.max(8, rect.left - 40), top: rect.bottom + 8 };
    if (t === "eraser") {
      if (tool === "eraser") setPopover(popover ? null : { kind: "eraser", ...anchor });
      else {
        setTool("eraser");
        setPopover(null);
      }
      if (onInteractive) setWebMode("ink");
      return;
    }
    if (tool === t) {
      if (onInteractive) setWebMode("ink");
      setPopover(popover ? null : { kind: "preset", id: activePresetId, ...anchor });
    } else {
      selectPreset(lastByTool[t]);
    }
  };

  const patchPreset = (id: string, patch: Partial<PenPreset>) => {
    setPresets((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };
  /** 펜 설정 창·원형 메뉴에서 고침: 필압을 다시 켜면 "모든 펜에서 끄기"도 푼다 (v0.78) */
  const changePen = (id: string, patch: Partial<PenPreset>) => {
    if (pressureOff && "fixedWidth" in patch && !patch.fixedWidth) setPressureOff(false);
    patchPreset(id, patch);
  };

  /** 레이저 펜 (v0.33, 펜 바): 그은 자국은 잠깐 뒤 사라짐. 다시 누르면 쓰던 펜으로 */
  const toggleLaser = () => {
    if (tool === "laser") {
      selectPreset(activePresetId);
      return;
    }
    setShapeTool(null);
    leaveTextMode();
    setTool("laser");
    setPopover(null);
    if (onInteractive) setWebMode("ink");
    showToast("레이저 펜: 그은 자국은 잠깐 뒤 사라집니다 (저장 안 함). 펜을 띄우면 빨간 점");
  };

  /** 베일 그리기 (v0.28, v0.33부터 펜 바): 끌어서 가릴 곳을 덮는다. 다시 누르면 끝 */
  const toggleVeilMode = () => {
    if (textMode && veilMode) {
      leaveTextMode();
      return;
    }
    setPopover(null);
    setSelectedBox(null);
    setEditingBox(null);
    setTextMode(true);
    setVeilMode(true);
    showToast("가릴 곳을 끌어서 베일을 씌우세요. 강의 모드에서 누르면 걷힙니다");
  };

  const closePopover = useCallback(() => setPopover(null), []);

  // 스포이트는 Esc로도 그만둔다
  useEffect(() => {
    if (!eyedrop) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setEyedrop(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [eyedrop]);

  /** 스포이트 (v0.42): 누른 자리의 색을 그 펜에 */
  const pickEyedrop = async (x: number, y: number) => {
    const target = eyedrop;
    const page = docRef.current.pages.find((p) => p.id === currentIdRef.current);
    const preset = target && presets.find((p) => p.id === target.presetId);
    if (!target || !page || !preset) {
      setEyedrop(null);
      return;
    }
    const res = await pickColorAt(x, y, { page: seenPage(page), doc: docRef.current, strokes: seenInk(page.id), shift: inkShift() }).catch(
      () => ({ error: "unavailable" as const }),
    );
    if ("error" in res) {
      showToast(res.error === "outside" ? "페이지 안을 눌러 주세요" : "이 자리의 색은 가져올 수 없습니다 (필기 색은 됩니다)");
      return;
    }
    setEyedrop(null);
    patchPreset(preset.id, { color: res.color });
    rememberColor(preset.tool, res.color, true);
    setPopover({ kind: "preset", id: preset.id, left: target.left, top: target.top });
    showToast(`색을 가져왔습니다 ${res.color}`);
  };
  /** 도형 고르기 창 자리 (화면 안으로) */
  const pickerAt = (x: number, y: number) => ({
    left: Math.max(8, Math.min(x, window.innerWidth - 316)),
    top: Math.max(8, Math.min(y, window.innerHeight - 330)),
  });
  const closeAddMenu = useCallback(() => setAddMenu(null), []);

  // PC 키보드: 고른 상자·스티커 Ctrl+C·Ctrl+X, 어디서든 Ctrl+V (글 입력 중에는 평소대로)
  const clipRef = useRef({
    copyBox,
    cutBox,
    pasteClip,
    pasteText,
    pasteAny,
    pasteHere,
    copySticker,
    insertStickers,
    selectedBox,
    editingBox,
    selectedSticker,
    clip,
    selection,
    copySelection,
  });
  clipRef.current = {
    copyBox,
    cutBox,
    pasteClip,
    pasteText,
    pasteAny,
    pasteHere,
    copySticker,
    insertStickers,
    selectedBox,
    editingBox,
    selectedSticker,
    clip,
    selection,
    copySelection,
  };
  useEffect(() => {
    const onCopyCut = (e: ClipboardEvent) => {
      const c = clipRef.current;
      if (keysTaken(e) || c.editingBox || window.getSelection()?.toString()) return;
      // 올가미로 고른 필기 (v0.43): 시스템 클립보드는 비워 둔다
      if (c.selection) {
        c.copySelection(e.type === "cut");
        e.clipboardData?.setData("text/plain", "");
        e.preventDefault();
        return;
      }
      if (c.selectedSticker) {
        // 시스템 클립보드는 비워 둔다 (붙일 때 예전에 복사한 글이 대신 붙지 않게)
        void c.copySticker(c.selectedSticker, e.type === "cut");
        e.clipboardData?.setData("text/plain", "");
        e.preventDefault();
        return;
      }
      if (!c.selectedBox) return;
      if (e.type === "cut") c.cutBox(c.selectedBox, false);
      else c.copyBox(c.selectedBox, false);
      const now = getClip();
      if (now?.kind !== "boxes") return;
      e.clipboardData?.setData("text/plain", now.clip.labels.join("\n"));
      e.preventDefault();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (keysTaken(e)) return;
      const c = clipRef.current;
      // 복사한 그림(스크린샷 등) → 스티커
      const images = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (images.length) {
        void c.insertStickers(images);
        e.preventDefault();
        return;
      }
      // 안드로이드 앱 (v0.64): 웹뷰의 paste 이벤트에는 S펜 캡처 같은 그림(content URI)이 오지 않는다 — 네이티브로 읽는 붙여넣기와 같게
      if (isNativeApp) {
        void c.pasteHere();
        e.preventDefault();
        return;
      }
      const text = e.clipboardData?.getData("text/plain") ?? "";
      const app = c.clip;
      if (app?.kind === "boxes") {
        // 시스템 클립보드 글이 마지막으로 복사한 상자 글과 같으면 상자(링크·모양 그대로)를, 아니면 그 글을 붙인다
        if (!text || text === app.clip.labels.join("\n")) c.pasteClip();
        else if (text.trim()) c.pasteText(text);
        else return;
      } else if (app && (!text.trim() || leaveSeq.current < clipSeq.current)) {
        // 스티커·페이지: 그 뒤에 다른 앱에서 글을 복사해 온 게 아니면 앱 안 클립보드를
        c.pasteAny();
      } else if (text.trim()) c.pasteText(text);
      else return;
      e.preventDefault();
    };
    // 다른 앱으로 갔다 오면(분할 화면 포함) 그쪽에서 복사했을 수 있다. 웹 페이지(iframe)를 누른 것은 앱을 떠난 게 아니다
    const onBlur = () =>
      setTimeout(() => {
        if (document.activeElement?.tagName !== "IFRAME") leaveSeq.current = nextSeq();
      });
    const onHidden = () => document.visibilityState === "hidden" && (leaveSeq.current = nextSeq());
    // 입력칸 등에서 글을 복사한 것도 기기 클립보드 쪽 (상자·스티커 복사는 뒤이어 앱 안 클립보드에 담겨 더 나중이 된다)
    const onAnyCopy = () => (leaveSeq.current = nextSeq());
    document.addEventListener("copy", onAnyCopy, true);
    document.addEventListener("cut", onAnyCopy, true);
    document.addEventListener("copy", onCopyCut);
    document.addEventListener("cut", onCopyCut);
    document.addEventListener("paste", onPaste);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("copy", onAnyCopy, true);
      document.removeEventListener("cut", onAnyCopy, true);
      document.removeEventListener("copy", onCopyCut);
      document.removeEventListener("cut", onCopyCut);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // PC에서 시험할 때 쓰는 단축키
  const stickerKeys = useRef({ selectedSticker, cropping, deleteSticker, deselectSticker });
  stickerKeys.current = { selectedSticker, cropping, deleteSticker, deselectSticker };
  const arrowKeys = useRef({ selectedArrow, connectFrom, deleteArrow });
  arrowKeys.current = { selectedArrow, connectFrom, deleteArrow };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 글을 쓰는 중이거나 창이 떠 있으면 단축키를 쓰지 않는다
      if (keysTaken(e)) return;
      // 누르고 있어 반복되는 넘김 키는 무시한다: S펜 버튼·리모컨·키보드를 누르고 있으면 키가 자동으로 되풀이돼
      // 끝 쪽까지 쭉 넘어갔다 (Enter·Space도 막아 고른 단추가 되풀이해 눌리지 않게)
      const pageKey = e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "PageDown" || e.key === "PageUp";
      if (e.repeat && (pageKey || e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && e.key.toLowerCase() === "k" && !aiMode) {
        e.preventDefault();
        openSearch();
        return;
      }
      // 읽기 모드에서는 되돌리기·지우기 키도 쓰지 않는다 (넘기기·강의 모드 키는 그대로)
      if (readingRef.current && (mod || e.key === "Delete" || e.key === "Backspace")) return;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) inkAction({ type: "redo" });
        else undoRef.current();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        inkAction({ type: "redo" });
      } else if ((e.key === "Delete" || e.key === "Backspace") && stickerKeys.current.selectedSticker && !stickerKeys.current.cropping) {
        e.preventDefault();
        stickerKeys.current.deleteSticker(stickerKeys.current.selectedSticker);
      } else if (e.key === "Escape" && stickerKeys.current.selectedSticker) {
        if (stickerKeys.current.cropping) setCropping(false);
        else stickerKeys.current.deselectSticker();
      } else if ((e.key === "Delete" || e.key === "Backspace") && arrowKeys.current.selectedArrow) {
        e.preventDefault();
        arrowKeys.current.deleteArrow(arrowKeys.current.selectedArrow);
      } else if (e.key === "Escape" && (arrowKeys.current.connectFrom || arrowKeys.current.selectedArrow)) {
        setConnectFrom(null);
        setSelectedArrow(null);
      } else if ((e.key === "Delete" || e.key === "Backspace") && selectedBox && !editingBox) {
        e.preventDefault();
        deleteBox(selectedBox);
      } else if (e.key === "F5") {
        // 파워포인트처럼 F5로 강의 시작, Esc로 끝 (AI 창에서는 쓰지 않음)
        e.preventDefault();
        if (!aiMode) enterLecture();
      } else if (e.key === "Escape" && lecture) {
        exitLecture();
      } else if (pageKey && penButtonRecently()) {
        // 화면 가까이에서 S펜 버튼(지우개)을 누를 때 블루투스 S펜이 함께 보내는 넘김 키는 무시
        e.preventDefault();
      } else if (e.key === "ArrowRight" || e.key === "PageDown") {
        goTo(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
        goTo(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inkAction, goTo, enterLecture, exitLecture, lecture, selectedBox, editingBox]);

  const popoverPreset = popover?.kind === "preset" ? presets.find((p) => p.id === popover.id) : undefined;
  /** 펜 설정 창과 펜 원형 메뉴(v0.67)가 같이 쓰는 보정 켜고 끄기·손떨림 보정 세기 */
  const correctionProps = {
    straighten,
    beautify,
    shape: shapeCorrection,
    onShape: setShapeCorrection,
    onStraighten: (on: boolean) => setShapeCorrection(on ? (shapeLift ? "lift" : "hold") : "off"),
    onBeautify: (on: boolean) => {
      setBeautify(on);
      showToast(on ? "필기 보정: 펜을 뗄 때 글씨를 반듯하게 다듬습니다" : "필기 보정을 껐습니다");
    },
  };
  const stabilizeProps = {
    level: stabilize,
    onChange: (l: StabilizeLevel) => {
      setStabilize(l);
      showToast(
        `손떨림 보정: ${STABILIZE_LEVELS.find((x) => x.id === l)?.label}${l === 0 ? " — 쓴 그대로 그립니다 (떨림도 그대로)" : l > 2 ? " — 떨림이 더 줄지만 작은 글씨의 꺾인 곳은 조금 둥글어집니다" : ""}`,
      );
    },
    // 내 필기에 맞추기 (v0.72): 설정 창·원형 메뉴를 닫고 따라 쓰는 화면을 연다
    onCalibrate: () => {
      setPopover(null);
      setWheel(null);
      setHandCalib(true);
    },
    profile: handProfile,
    onResetHand: () => {
      saveHandProfile(null);
      clearLearn();
      const learnt = !!loadLetters();
      saveLetters(null);
      setHandProfileState(null);
      showToast(`맞춘 필기 설정${learnt ? "과 배운 글씨를" : "을"} 지웠습니다 — 필압은 펜이 보낸 그대로 · 다듬기 보통 · 튐 잇기 기본 · 손바닥·작은 획 기준 기본`);
    },
    // 내 글씨로 다듬기 (v1.7): 배운 글씨가 있을 때 설정 창에서 바로 끄거나 바꾼다
    tidy: (hasLetters ? (handProfile?.tidy ?? 0) : null) as TidyLevel | null,
    onTidy: (t: TidyLevel) => {
      const p = loadHandProfile() ?? { v: 1 as const, gamma: 1, at: new Date().toISOString() };
      const { tidy: _, ...rest } = p;
      const next: HandProfile = { ...rest, ...(t ? { tidy: t } : {}) };
      saveHandProfile(next);
      setHandProfileState(next);
      showToast(t ? `내 글씨로 다듬기: ${TIDY_LABELS[t]}` : "내 글씨로 다듬기를 껐습니다 — 쓴 그대로 남습니다");
    },
  };
  /**
   * 내 필기에 맞추기 결과 적용 (v0.72): 필압 곡선·다듬기·튐 잇기(v0.73)·손바닥 기준·작은 획 기준·평소 필기로 맞추기(v0.74)는
   * 기기 필기 프로필에, 손떨림 보정은 기기 설정에. 이미 쓴 획은 그대로. 평소 필기로 맞추기를 끄면 모아 둔 필압 숫자도 지운다
   */
  const applyHand = ({ gamma, level, trim, bounce, palm, small, learn, tidy, letters, reading }: HandApply) => {
    const next: HandProfile = {
      v: 1,
      gamma,
      at: new Date().toISOString(),
      ...(reading.median !== null ? { median: Math.round(reading.median * 1000) / 1000 } : {}),
      ...(reading.jitter !== null ? { jitter: Math.round(reading.jitter * 1000) / 1000 } : {}),
      ...(trim !== 1 ? { trim } : {}),
      ...(bounce !== 0 ? { bounce } : {}),
      ...(palm ? { palm } : {}),
      ...(small !== SMALL_PX ? { small } : {}),
      ...(learn ? { learn: true as const } : {}),
      ...(tidy && (letters ?? loadLetters()) ? { tidy } : {}),
    };
    // 다시 맞추면 모아 둔 숫자는 새 곡선 기준이 아니다
    clearLearn();
    // 이번에 배우지 못했으면 전에 배운 글씨 그대로
    if (letters) saveLetters(letters);
    saveHandProfile(next);
    setHandProfileState(next);
    setStabilize(level);
    setHandCalib(false);
    const extra = [
      trim !== 1 ? `다듬기: ${TRIM_LABELS[trim]}` : "",
      bounce !== 0 ? `튐 잇기: ${BOUNCE_LABELS[bounce]}` : "",
      palm ? `손바닥: ${palmText(palm)}` : "",
      small !== SMALL_PX ? `작은 획: ${small}px` : "",
      learn ? "평소 필기로 맞춤" : "",
      letters ? `배운 자모 ${letters.jamo.length}가지` : "",
      next.tidy ? `내 글씨로 다듬기: ${TIDY_LABELS[next.tidy]}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    showToast(`내 필기에 맞췄습니다 — 필압: ${gammaWord(gamma)} · 손떨림 보정: ${STABILIZE_LEVELS.find((x) => x.id === level)?.label}${extra ? ` · ${extra}` : ""}`);
  };
  /** 견줄 때 쓸 펜: 펜 바의 지금 펜(형광펜이면 첫 펜), 필압이 보이게 고른 굵기는 뺀다 */
  const handPen = (() => {
    const p = activePreset.tool === "pen" ? activePreset : (presets.find((x) => x.tool === "pen") ?? null);
    return p ? { color: p.color, width: p.width, nib: p.nib, opacity: p.opacity } : { color: "#222222", width: 3 };
  })();
  /** 펜 원형 메뉴 열기 (v0.67): 펜 두 번 톡·길게 누르기 메뉴 "펜 메뉴" — 펜·형광펜일 때만 */
  const openWheel = (x: number, y: number) => {
    if (tool !== "pen" && tool !== "highlighter") return;
    setPopover(null);
    setMenu(null);
    setAddMenu(null);
    setWheel({ x, y });
  };

  /** 고치는 수식·그래프의 내용 */
  const mathOf = <K extends MathSpec["kind"]>(id: string | undefined, kind: K): Extract<MathSpec, { kind: K }> | undefined => {
    const math = id ? findSticker(id)?.sticker.math : undefined;
    return math?.kind === kind ? (math as Extract<MathSpec, { kind: K }>) : undefined;
  };

  /** 이어 보기 (v0.44): 강의 모드는 늘 한 장씩 */
  const scrollView = viewMode === "scroll" && !lecture;
  // 꺼내 놓은 자·컴퍼스 (v0.80): 한 장씩 볼 때는 넘긴 페이지로 따라온다. 이어 보기는 놓은 페이지에 그대로 (다른 문서를 열면 치움)
  useEffect(() => {
    const t = getMathTools();
    if (aiMode || !t.tools.length || t.pageId === currentId) return;
    if (!docRef.current.pages.some((p) => p.id === t.pageId)) setMathTools({ tools: [] });
    else if (!scrollView) setMathTools({ pageId: currentId });
  }, [aiMode, scrollView, currentId]);
  /** 맨 아래에서 밀어 올려 새 페이지: 마지막 페이지와 같은 비율·바탕(빈 페이지면) */
  const addPageAtEnd = () => {
    const last = docRef.current.pages[docRef.current.pages.length - 1];
    addBlank(docRef.current.pages.length, last?.kind === "blank" ? last.background : "plain");
    showToast("새 페이지를 더했습니다");
  };
  // 페이지 위에 그릴 것 (v0.44: 이어 보기는 페이지마다 — 고치는 화면은 지금 페이지만)
  const renderUnderlay = (size: PageSize, full: Page, current: boolean) => {
    const page = shownPage(full, hiddenIn(full.id));
    return (
              <>
                <StickerLayer page={page} assets={doc.assets} size={size} live={current ? liveSticker : null} hiddenId={current && cropping ? selectedSticker : null} />
                {timeOpen && current && <ReplayInk page={size} pageId={page.id} shift={() => inkShiftRef.current[page.id] ?? { x: 0, y: 0 }} />}
              </>
    );
  };
  const renderOverlay = (size: PageSize, full: Page, current: boolean) => {
    // 감춘 레이어의 글상자·스티커는 그리지 않는다 (고치기는 id로 원래 페이지에)
    const page = shownPage(full, hiddenIn(full.id));
    return (
              <>
                <BoxLayer
                  page={page}
                  pages={doc.pages}
                  hidden={doc.hidden}
                  size={size}
                  editMode={current && textMode}
                  selectedId={current ? selectedBox : null}
                  editingId={current ? editingBox : null}
                  onCreate={createBox}
                  onSelect={(id) => {
                    setSelectedBox(id);
                    // 막대 안 글 칸 등에 포커스가 있던 입력도 평소처럼 끝낸다 (빈 상자는 지움, v0.48)
                    if (!id && editingBox) endEdit(editingBox);
                    if (!id) setEditingBox(null);
                  }}
                  onStartEdit={(id) => {
                    setSelectedBox(id);
                    setEditingBox(id);
                  }}
                  onText={(id, text, caret) =>
                    // 글자 일부 색 (v0.48): 고친 자리에 맞춰 색 구간을 옮긴다
                    editBoxes(id, (pages, pageId, box) => patchBox(pages, pageId, id, box.spans ? { text, spans: editSpans(box.text, text, box.spans, caret) } : { text }))
                  }
                  onSpanColor={(id, start, end, color) =>
                    editBoxes(id, (pages, pageId, box) => {
                      // 글 전체를 골라 칠하면 상자 글자색 (따로 칠한 구간은 없앰)
                      if (start <= 0 && end >= box.text.length) {
                        setTextColor(color);
                        return patchBox(pages, pageId, id, { color, spans: undefined });
                      }
                      return patchBox(pages, pageId, id, { spans: paintSpans(box.spans, start, end, color, box.color, box.text.length) });
                    })
                  }
                  onEndEdit={endEdit}
                  onMove={(id, x, y) => editBoxes(id, (pages, pageId) => patchBox(pages, pageId, id, { x, y }))}
                  onFollow={followLink}
                  onLink={(id) => {
                    // 입력하는 중에 링크 (v0.48): 입력을 끝내고 창으로. 아직 빈 상자는 "링크 만들기"처럼 취소하면 지운다
                    const b = findBox(id);
                    const empty = editingBox === id && !!b && !b.text.trim() && !b.link;
                    setEditingBox(null);
                    setLinkDialog({ boxId: id, created: empty, wasTextMode: true });
                  }}
                  onResize={(id, step) => {
                    const b = findBox(id);
                    if (b && b.w == null) setBoxSize(stepBoxSize(b.size, step));
                    resizeBox(id, step);
                  }}
                  onFontSize={sizeTextBox}
                  onFormat={formatTextBox}
                  onBoxSize={(id, r) => editBoxes(id, (pages, pageId) => patchBox(pages, pageId, id, r))}
                  onColor={(id, color) => {
                    setTextColor(color);
                    // 따로 칠한 글자는 그대로 (새 글자색과 같은 구간만 없어짐, v0.48)
                    editBoxes(id, (pages, pageId, box) =>
                      patchBox(pages, pageId, id, box.spans ? { color, spans: normalizeSpans(box.spans, box.text.length, color) } : { color }),
                    );
                  }}
                  onBg={(id, bg) => {
                    setBoxBg(bg);
                    editBoxes(id, (pages, pageId) => patchBox(pages, pageId, id, { bg }));
                  }}
                  onBorder={(id, border) => {
                    setBoxBorderStyle(border);
                    editBoxes(id, (pages, pageId) => patchBox(pages, pageId, id, { border }));
                  }}
                  onAnim={(id, anim) => editBoxes(id, (pages, pageId) => animBox(pages, pageId, id, anim))}
                  veilDraw={current && veilMode}
                  fingerDraw={fingerDraw}
                  liveSticker={current ? liveSticker : null}
                  // 텍스트 모드에서 이미지를 바로 끌어 옮기고 길게 눌러 메뉴 (v0.52)
                  grabs={
                    current && textMode && !veilMode && !connectFrom && !selectedSticker && !cropping
                      ? stickersOf(page).map((s) => {
                          const b = shownBox(s, mediaAsset(doc.assets, s.asset), size);
                          return { id: s.id, left: b.left, top: b.top, width: b.width, height: b.height, angle: b.angle, x: s.x, y: s.y, locked: !!s.locked };
                        })
                      : undefined
                  }
                  onGrabLive={(g) => {
                    const st = g && stickersOf(page).find((x) => x.id === g.id);
                    setLiveSticker(st ? { ...st, x: g.x, y: g.y } : null);
                  }}
                  onGrabMove={(id, x, y) => editSticker(id, (pages, pageId) => patchSticker(pages, pageId, id, { x, y }))}
                  onCreateVeil={createVeil}
                  onVeilColor={(id, color) => editBoxes(id, (pages, pageId) => patchBox(pages, pageId, id, { veil: { color } }))}
                  lecture={lecture}
                  revealed={revealed}
                  studied={aiMode ? undefined : studiedVeils(page)}
                  veilReq={fns.veilReq}
                  onReveal={(id, open) =>
                    setRevealed((prev) => {
                      const next = new Set(prev);
                      if (open) next.add(id);
                      else next.delete(id);
                      return next;
                    })
                  }
                  onStartConnect={(id) => {
                    startConnect(id);
                    showToast("화살표 끝을 둘 곳이나 이을 상자·팝업 그림을 누르세요");
                  }}
                  connectFrom={current ? connectFrom : null}
                  onConnect={connectTo}
                  onCancelConnect={() => setConnectFrom(null)}
                  selectedArrow={current ? selectedArrow : null}
                  onSelectArrow={(id) => {
                    setSelectedArrow(id);
                    if (id) setSelectedBox(null);
                  }}
                  onArrowFlip={(id) => editArrows((pages, pid) => flipArrow(pages, pid, id))}
                  onArrowPatch={(id, patch) => editArrows((pages, pid) => patchArrow(pages, pid, id, patch))}
                  onArrowEnd={(id, target) => editArrows((pages, pid) => moveArrowEnd(pages, pid, id, target))}
                  onArrowDelete={deleteArrow}
                  onCopy={(id) => {
                    copyBox(id);
                    showToast("상자를 복사했습니다. 붙일 곳에서 붙여넣기");
                  }}
                  onCut={(id) => cutBox(id)}
                  onDelete={(id) => deleteBox(id)}
                  onPickAt={pickStickerAt}
                  onLock={(id) => setBoxLocked(id, true)}
                  onLockedTap={(id) => lockedNotice("box", id)}
                />
                <PopupLayer
                  page={page}
                  assets={doc.assets}
                  size={size}
                  live={current ? liveSticker : null}
                  interactive={current && !textMode && !selectedSticker && !selectedShape && !selection && !connectFrom}
                  onMoveIcon={(id, x, y) => editSticker(id, (pages, pageId) => patchSticker(pages, pageId, id, { x, y }))}
                  connectFrom={current ? connectFrom : null}
                  ink={current ? popupInk : undefined}
                  frameUrls={popupFrames}
                  openReq={current ? popupReq : null}
                  onOpen={(id) => setPopupOpen((p) => (id ? { pageId: page.id, id } : p?.pageId === page.id ? null : p))}
                />
                <FnLayer
                  page={page}
                  assets={doc.assets}
                  size={size}
                  live={current ? liveSticker : null}
                  interactive={current && !aiMode && !textMode && !selectedSticker && !selectedShape && !selection && !connectFrom && !timeOpen && !fns.picking && !timePick && !pickOn}
                  openId={current ? fns.card : null}
                  pinned={fns.pins}
                  voice={fns.voice}
                  flash={fns.flash}
                  voiceLength={voiceLength}
                  onTap={fns.tap}
                  onMove={(id, x, y) => editSticker(id, (pages, pageId) => patchSticker(pages, pageId, id, { x, y }))}
                />
                {!aiMode && page.folds && (
                  <FoldLayer
                    page={page}
                    size={size}
                    strokes={visibleStrokes(ink[page.id]?.present ?? NO_STROKES, hiddenLayers(page.id))}
                    flips={folds.flips}
                    interactive={!textMode && !selectedSticker && !selectedShape && !selection && !connectFrom && !timeOpen && !fns.picking && !timePick && !pickOn}
                    fixed={lecture || reading}
                    onToggle={(id) => folds.toggle(page.id, id)}
                    onMove={(id, x, y) => folds.patch(page.id, id, { x, y })}
                    onCard={(id) => {
                      setCurrentId(page.id);
                      folds.openCard(page.id, id);
                    }}
                  />
                )}
                {!aiMode && !lecture && !reading && twins.live.size > 0 && (
                  <TwinLayer
                    size={size}
                    strokes={visibleStrokes(ink[page.id]?.present ?? NO_STROKES, hiddenIn(page.id))}
                    live={twins.live}
                    pulse={twins.pulse}
                    interactive={!textMode && !selectedSticker && !selectedShape && !selection && !connectFrom && !timeOpen && !fns.picking && !timePick && !pickOn}
                    onCard={(at) => {
                      setCurrentId(page.id);
                      twins.openCard({ pageId: page.id, at });
                    }}
                  />
                )}
                {fns.picking && <AreaPicker onPick={(r) => fns.picked(page.id, r.area, r.at)} />}
                {timePick && <AreaPicker onPick={(r) => pickedTime(page, r)} />}
                {pickOn && (
                  <WordPicker
                    pageId={page.id}
                    pdf={pdfOf(page)}
                    cut={page.cut}
                    size={size}
                    boxes={page.boxes}
                    state={wordPick.state}
                    kept={keptWords}
                    fingerDraw={fingerDraw}
                    onEdit={wordPick.edit}
                  />
                )}
                {!aiMode && (
                  <InstrumentLayer
                    pageId={page.id}
                    size={size}
                    strokes={current ? strokes : NO_STROKES}
                    preset={activePreset}
                    canDraw={(tool === "pen" || tool === "highlighter") && !reading && !textMode}
                    fingerDraw={fingerDraw}
                    onDraw={(added) => {
                      const sh = inkShiftRef.current[page.id] ?? { x: 0, y: 0 };
                      onCommitPage(page.id, [...(inkRef.current[page.id]?.present ?? []), ...added.map((s) => onLayer(shiftStroke(s, sh.x, sh.y)))]);
                    }}
                  />
                )}
                {current && (() => {
                  const sticker = stickersOf(page).find((s) => s.id === selectedSticker);
                  if (!sticker) return null;
                  const id = sticker.id;
                  return (
                    <StickerEditor
                      key={id}
                      sticker={sticker}
                      asset={mediaAsset(doc.assets, sticker.asset)}
                      size={size}
                      cropping={cropping}
                      openStyle={stickerStyleReq}
                      onLive={setLiveSticker}
                      onChange={(patch) => editSticker(id, (pages, pageId) => patchSticker(pages, pageId, id, patch))}
                      onCropMode={setCropping}
                      onPickAt={pickStickerAt}
                      onDeselect={deselectSticker}
                      onCopy={() => void copySticker(id)}
                      onCut={() => void copySticker(id, true)}
                      onDuplicate={() => void duplicateSticker(id)}
                      onDelete={() => deleteSticker(id)}
                      onOrder={(to) => editSticker(id, (pages, pageId) => reorderSticker(pages, pageId, id, to))}
                      onPopup={() => toggleStickerPopup(id)}
                      onEditMath={sticker.math ? () => editMath(id) : undefined}
                      onPlay={
                        sticker.video
                          ? () => {
                              deselectSticker();
                              setPopupReq({ id });
                            }
                          : undefined
                      }
                      onRecolor={sticker.pack?.color ? (color) => void recolorSticker(id, color) : undefined}
                      onLock={() => setStickerLocked(id, true)}
                      onArrow={() => {
                        startConnect(id);
                        showToast("화살표 끝을 둘 곳이나 이을 상자·팝업 그림을 누르세요");
                      }}
                    />
                  );
                })()}
                {current && (() => {
                  const saved = selectedShape ? strokes.find((x) => x.id === selectedShape) : undefined;
                  if (!saved || !hasShape(saved)) return null;
                  // HTML 페이지가 스크롤돼 있으면 화면 좌표로 옮겨 고치고, 저장할 때 되돌린다 (v0.36)
                  const sh = inkShift();
                  const s = shiftStroke(saved, -sh.x, -sh.y);
                  return (
                    <ShapeEditor
                      key={s.id}
                      stroke={s}
                      size={size}
                      onLive={setShapeDraft}
                      onChange={(next) => replaceStroke(shiftStroke(next, sh.x, sh.y))}
                      onDuplicate={() => duplicateShape(s.id)}
                      onDelete={() => deleteShape(s.id)}
                      onDone={() => setSelectedShape(null)}
                    />
                  );
                })()}
                {current && (() => {
                  // 올가미로 고른 필기 (v0.43): 화면에 보이는 좌표로 고치고 저장할 때 되돌린다
                  if (!selection || selection.pageId !== page.id) return null;
                  const picked = selShown;
                  if (!picked.length) return null;
                  const tool = recolorTool(picked);
                  const colors = picked.filter((x) => x.tool === tool).map((x) => x.color);
                  return (
                    <SelectionEditor
                      strokes={picked}
                      frame={selection.frame}
                      size={size}
                      onLive={setSelDragging}
                      onTransform={transformSelection}
                      onCut={() => copySelection(true)}
                      onCopy={() => copySelection()}
                      onDuplicate={duplicateSelection}
                      onDelete={deleteSelection}
                      colors={{
                        palette: tool === "pen" ? PEN_COLORS : HIGHLIGHTER_COLORS,
                        current: colors.every((c) => c === colors[0]) ? colors[0] : null,
                      }}
                      onRecolor={recolorSelection}
                      onRewidth={rewidthSelection}
                      onOrder={reorderSelection}
                      onFold={aiMode || isInteractivePage(page) ? undefined : foldSelection}
                      onTwin={aiMode || !canHoldTwin(page) ? undefined : twinSelection}
                      onDone={() => setSelection(null)}
                    />
                  );
                })()}
                {current &&
                  spacer &&
                  spacer.pageId === page.id &&
                  (() => {
                    const moving = strokesBelow(shownStrokes(strokes), spacer.y, size);
                    return (
                      <SpaceEditor
                        key={spacer.y}
                        y={spacer.y}
                        size={size}
                        moving={moving}
                        onLive={(on) => setSpaceHide(on ? moving.map((s) => s.id) : null)}
                        onCommit={commitSpace}
                        onDone={() => setSpacer(null)}
                      />
                    );
                  })()}
              </>
    );
  };
  const lectureNav =
            lecture && (
              <>
                <span className="page-nav-sep" />
                <button aria-label="실행 취소" disabled={!canUndo} onClick={undo}>
                  <Undo2 size={20} />
                </button>
                <button
                  aria-label="지우개"
                  aria-pressed={erasing}
                  className={erasing ? "on" : undefined}
                  onClick={() => {
                    if (tool === "eraser") selectPreset(activePresetId);
                    else {
                      setTool("eraser");
                      if (onInteractive) setWebMode("ink");
                    }
                  }}
                >
                  <Eraser size={20} />
                </button>
                {isWebPage(currentPage) && (
                  <button aria-label="페이지 새로고침" onClick={reloadWebPage}>
                    <RotateCw size={20} />
                  </button>
                )}
                {onInteractive && (
                  <button
                    aria-label={webMode === "ink" ? "조작 모드로" : "판서 모드로"}
                    className={webMode === "ink" ? "on" : undefined}
                    onClick={() => setWebMode((m) => (m === "ink" ? "interact" : "ink"))}
                  >
                    {webMode === "ink" ? <PenLine size={20} /> : <MousePointer2 size={20} />}
                  </button>
                )}
                <button
                  aria-label={paletteOpen ? "펜 바 감추기" : "펜 바 보이기"}
                  className={paletteOpen ? "on" : undefined}
                  onClick={() => setPaletteOpen((v) => !v)}
                >
                  <Palette size={20} />
                </button>
                {!aiMode && (
                  <button
                    aria-label={`필기 레이어 (${layerInfo(layer).name})`}
                    title={`필기 레이어: 지금 ${layerInfo(layer).name}에 씁니다`}
                    className={`layer-btn${layersOpen ? " on" : ""}`}
                    data-keeps-pick
                    onClick={() => setLayersOpen((v) => !v)}
                  >
                    <Layers size={20} />
                    <LayerDot id={layer} size={15} />
                  </button>
                )}
                {hasAnswer && !aiMode && (
                  <button aria-label={answerOn ? "정답 가리기" : "정답 공개"} title={answerOn ? "교실에서 정답 가리기" : "교실에 정답 공개"} aria-pressed={answerOn} className={`answer-btn${answerOn ? " on" : ""}`} onClick={toggleAnswer}>
                    <KeyRound size={20} />
                  </button>
                )}
                <button
                  aria-label="수업 도구"
                  title="수업 도구: 타이머 · 초시계 · 번호 뽑기"
                  className={classToolsOpen ? "on" : undefined}
                  onClick={() => (classToolsOpen ? setClassTools({ open: false }) : openClassTools())}
                >
                  <Timer size={20} />
                </button>
                {quizReady && !aiMode && (
                  <button aria-label="베일 형성평가" title="베일 형성평가: 가린 곳만 모아 문제로" onClick={openQuiz}>
                    <ListChecks size={20} />
                  </button>
                )}
                <button aria-label="검색" title="검색 (Ctrl+K)" className={searchOpen ? "on" : undefined} onClick={() => (searchOpen ? setSearch({ open: false }) : openSearch())}>
                  <Search size={20} />
                </button>
                <button
                  data-math-open
                  aria-label="수학 도구"
                  title="수학 도구: 자 · 각도기 · 컴퍼스 · 수식 · 그래프"
                  className={mathOut || popover?.kind === "math" ? "on" : undefined}
                  disabled={!currentPage || reading}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setPopover(popover?.kind === "math" ? null : { kind: "math", left: pickerAt(r.left - 150, 0).left, top: Math.max(8, r.top - 350) });
                  }}
                >
                  <DraftingCompass size={20} />
                </button>
                {onAi && (
                  <button aria-label="AI로 보내기" disabled={aiBusy} onClick={() => void startAi()}>
                    {aiBusy ? <span className="spinner" aria-hidden="true" /> : <AiIcon size={20} />}
                  </button>
                )}
                <button
                  aria-label={spotOn ? "스포트라이트 끄기" : "스포트라이트"}
                  title="스포트라이트: 펜·손가락이 있는 곳만 밝게"
                  aria-pressed={spotOn}
                  className={spotOn ? "on" : undefined}
                  onClick={() => setSpotOn((v) => !v)}
                >
                  <Flashlight size={20} />
                </button>
                {spotOn && (
                  <>
                    <button aria-label="스포트라이트 작게" disabled={spotStep === 0} onClick={() => stepSpot(-1)}>
                      <Minus size={18} />
                    </button>
                    <button aria-label="스포트라이트 크게" disabled={spotStep === SPOTLIGHT_SIZES.length - 1} onClick={() => stepSpot(1)}>
                      <Plus size={18} />
                    </button>
                  </>
                )}
                <span className="page-nav-sep" />
                <button aria-label="강의 모드 끝내기" title="강의 모드 끝내기 (Esc)" onClick={exitLecture}>
                  <Minimize2 size={20} />
                </button>
              </>
            )
  ;
  const viewChildren = (
    <>
          {doc.pages.length === 0 && (
            <div className="page-area-message">
              <div>
                <img src={art("states/no-pages", theme)} alt="" draggable={false} />
                페이지가 없습니다. 페이지를 추가해 주세요.
              </div>
            </div>
          )}

          {paletteOpen && !reading && (
            <PenPalette
              presets={presets.map(shownPreset)}
              activeId={erasing || textMode || tool === "laser" || tool === "lasso" || tool === "scissors" ? null : activePresetId}
              onSelect={selectPreset}
              onOpenSettings={openPresetSettings}
              laserActive={tool === "laser" && !textMode}
              onLaser={toggleLaser}
              veilActive={textMode && veilMode}
              onVeil={currentPage ? toggleVeilMode : undefined}
              onHide={() => {
                setPaletteOpen(false);
                setPopover(null);
                showToast("펜 바를 감췄습니다", { label: "다시 보이기", run: () => setPaletteOpen(true) });
              }}
            />
          )}

          {!aiMode && fns.pins.length > 0 && (
            <PinBoard
              pins={fns.pinItems(doc, ink).map((p) => ({ ...p, page: shownPage(p.page, hiddenIn(p.page.id)), strokes: visibleStrokes(p.strokes, hiddenIn(p.page.id)) }))}
              doc={doc}
              onGo={(p) => {
                setCurrentId(p.page.id);
                fns.light(p.page.id, p.area);
              }}
              onClose={fns.unpin}
            />
          )}
          {fns.picking && (
            <AreaBanner
              kind={fns.picking.kind}
              text={fns.picking.for === "target" ? "연결할 필기를 끌어서 감싸세요" : FN_KINDS.some((m) => m.area && m.kind === fns.picking!.kind) ? "모을 곳을 끌어서 감싸세요" : "스티커를 붙일 곳을 누르세요"}
              hint={fns.picking.for !== "new" || FN_KINDS.some((m) => m.area && m.kind === fns.picking!.kind) ? "톡 누르면 가까운 필기를 알아서 감쌉니다" : undefined}
              onWhole={fns.picking.for !== "new" || FN_KINDS.some((m) => m.area && m.kind === fns.picking!.kind) ? fns.pickWhole : undefined}
              onCancel={fns.cancelPick}
              cancelLabel={fns.picking.for === "target" ? "쪽만 연결" : undefined}
            />
          )}
          {timePick && currentPage && <AreaBanner icon={<GitCommitHorizontal size={22} />} text={`${timePick.t ? `‘${timePick.t}’ ` : "사건"}필기를 끌어서 감싸세요`} hint="톡 누르면 가까운 필기를 알아서 감쌉니다" onCancel={() => pickedTime(currentPage, null)} />}
          {pickOn && <WordPickPanel state={wordPick.state} kept={keptWords} fingerDraw={fingerDraw} onDrop={wordPick.drop} onSwap={wordPick.swap} onJoin={wordPick.join} onKeep={() => void wordPick.keep()} onCancel={wordPick.cancel} />}
          {!aiMode && <ClassTools />}
          {!aiMode && <ScratchPad render={renderPadInk} onInsert={reading || !currentPage ? undefined : insertPad} pageWidth={() => pageGeometry()?.rect.width ?? 0} />}
          {!aiMode && <SearchPanel from={currentPage && { doc: doc.id, page: currentPage.id }} onBook={openWordBook} />}
          {timeOpen && currentPage && !aiMode && (
            <Suspense fallback={null}>
              <TimeMachine
                docId={doc.id}
                pageId={currentPage.id}
                present={pageInk?.present ?? NO_STROKES}
                hidden={pageHidden}
                frame={cutFrameOf(currentPage)}
                aspect={pageAspect(currentPage, doc.assets)}
                remap={(list, from) => moveStrokes(list, from, cutFrameOf(currentPage), basePageAspect(currentPage, doc.assets))}
                recordings={recordingItems}
                onSavePage={(list, when) => saveMoment(currentPage.id, list, when)}
                onCommit={(list, message) => commitMoment(currentPage.id, list, message)}
                onClose={closeTimeMachine}
                notify={showToast}
              />
            </Suspense>
          )}
          {!aiMode && layersOpen && currentPage && (
            <LayerPanel
              layer={layer}
              counts={layerCounts(currentPage, pageInk?.present ?? NO_STROKES)}
              hidden={myHidden}
              classLayers={classLayers}
              mirrored={mirrored}
              only={layerOnly}
              picked={pickedForLayer()}
              answer={hasAnswer ? answerOn : null}
              cls={cls}
              follow={classFollow}
              blank={classBlank}
              canPdf={usedLayers}
              onLayer={pickLayer}
              onHide={(id, hide) => setMyHidden((h) => withLayer(h, id, hide))}
              onClass={setClassLayer}
              onOnly={setLayerOnly}
              onMove={movePicked}
              onAnswer={toggleAnswer}
              onClassScreen={toggleClassScreen}
              onFollow={(on) => {
                setClassFollow(on);
                localStorage.setItem("lessondeck.classFollow", on ? "1" : "0");
              }}
              onBlank={setClassBlank}
              onPdf={studentPdf}
              onClose={closeLayers}
            />
          )}
          {!aiMode && growOpen && canGrow(currentPage) && (
            <GrowPanel
              page={currentPage!}
              baseAspect={basePageAspect(currentPage!, doc.assets)}
              canUndo={canUndo}
              onGrow={growHere}
              onTrim={() => cutter.trim(currentPage!.id)}
              onUndo={undo}
              onClose={closeGrow}
            />
          )}

          {cutter.piece && (
            <CutFloat
              key={cutter.piece.id}
              start={cutter.piece.start}
              ring={cutter.piece.outline}
              url={cutter.piece.url}
              canSplit={!aiMode}
              closing={!scissorsOn}
              onAction={(action, at, select) => void cutter.act(action, at, select)}
            />
          )}

          {debugOpen && !lecture && (
            <DebugPanel lowLatency={lowLatency} onLowLatency={setLowLatency} pdfRenderMs={pdfRenderMs} onClose={() => setDebugOpen(false)} />
          )}
    </>
  );

  return (
    <div className={`app${lecture ? " lecture" : ""}${aiMode ? " ai-mode" : ""}`}>
      {lecture && (
        // 강의 모드 화면 위: 링크로 보고 돌아온 쪽을 다음·이전에서 건너뛸지
        <button
          className={`lecture-skip${skipLinked ? " on" : ""}`}
          aria-pressed={skipLinked}
          title="페이지 링크로 보고 돌아온 쪽은 다음·이전으로 넘길 때 건너뜁니다"
          data-no-gesture
          onClick={() => {
            const on = !skipLinked;
            setSkipLinked(on);
            showToast(on ? "링크로 보고 돌아온 쪽은 다음으로 넘길 때 건너뜁니다" : "링크로 본 쪽도 다음으로 넘길 때 보여 줍니다");
          }}
        >
          <SkipForward size={14} />
          링크로 본 쪽 건너뛰기
          <span className="ls-state">{skipLinked ? "켬" : "끔"}</span>
          {skipLinked && seenViaLink.length > 0 && <span className="ls-count">{seenViaLink.length}쪽</span>}
        </button>
      )}
      {aiMode ? (
        <AiBar
          app={aiApp}
          onApp={setAiApp}
          text={aiText}
          onText={setAiText}
          sending={aiSending}
          onSend={() => void sendToAi()}
          onClose={closeAi}
          fingerDraw={fingerDraw}
          onFingerDraw={() => setFingerDraw((v) => !v)}
        />
      ) : (
      <>
      {!lecture && onOpenDoc && <DocTabs currentId={doc.id} currentTitle={doc.title} onSwitch={(id) => void switchDoc(id)} onHome={() => void goHome()} />}
      <header className="topbar">
        <div className="topbar-left">
          <IconButton label="문서 목록" onClick={goHome}>
            <Icon name="previous" size={26} />
          </IconButton>
          <button className="doc-title" title="이름 바꾸기" onClick={rename}>
            {doc.title}
            <button className="phase-chip version-btn" title="업데이트 확인" onClick={openUpdateDialog}>
              v{__APP_VERSION__}
            </button>
          </button>
        </div>
        <div className="topbar-right">
          {headerExtra}
          <button className="lecture-btn" aria-label="강의 모드 (F5)" title="강의 모드 (F5)" onClick={enterLecture} disabled={!currentPage}>
            <Icon name="lecture" size={20} /> 강의 모드
          </button>
          <span className="topbar-sep" />
          {!aiMode && (
            <IconButton label="검색 (Ctrl+K)" active={searchOpen} onClick={() => (searchOpen ? setSearch({ open: false }) : openSearch())}>
              <Search size={23} />
            </IconButton>
          )}
          <IconButton label="페이지 바" active={pagePanelOpen} onClick={() => setPagePanelOpen((v) => !v)}>
            <Icon name="page-panel" size={24} />
          </IconButton>
          <IconButton
            label="페이지 추가"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              // 버튼 바로 아래에 메뉴를 연다
              setPopover(null);
              setAddMenu({ index: pageIndex + 1, left: r.left - 80, top: r.bottom + 8 });
            }}
            disabled={!currentPage}
          >
            <Icon name="page-add" size={24} />
          </IconButton>
          <IconButton label={reading ? "읽기 모드 끄기 (쓰기)" : "읽기 모드 (실수로 쓰지 않게)"} active={reading} disabled={!currentPage} onClick={toggleReading}>
            <BookOpen size={23} />
          </IconButton>
          <IconButton
            label={fingerDraw ? "손가락 필기 끄기" : "손가락으로도 필기"}
            active={fingerDraw}
            onClick={() => {
              setFingerDraw((v) => !v);
              showToast(fingerDraw ? "S펜으로만 필기합니다 (손가락은 넘기기·확대)" : "손가락으로도 필기합니다 (두 손가락으로 확대)");
            }}
          >
            <Icon name="hand" size={24} />
          </IconButton>
          <IconButton
            label="더보기"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setPopover(null);
              setMenu({ kind: "more", x: r.right - 250, y: r.bottom + 6 });
            }}
          >
            <Icon name="more" size={24} />
          </IconButton>
        </div>
      </header>
      </>
      )}
      <input
        ref={scanCamRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        data-scan="camera"
        onChange={(e) => {
          onScanFile(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={scanPickRef}
        type="file"
        accept={IMAGE_ACCEPT}
        hidden
        data-scan="album"
        onChange={(e) => {
          onScanFile(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept={fileAccept}
        multiple
        hidden
        onChange={(e) => {
          onPickFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {reading ? (
        <nav className="toolrow reading-row" aria-label="읽기 모드">
          <span className="reading-note">
            <BookOpen size={18} /> 읽기 모드 <small>펜으로 써지지 않습니다 · 링크·팝업 그림은 눌러 보기</small>
          </span>
          {!aiMode && recordingItems.length > 0 && (
            <IconButton label={`녹음 ${recordingItems.length}개 듣기`} active={recPanel} onClick={() => setRecPanel((v) => !v)}>
              <Headphones size={22} />
              <span className="rec-count" aria-hidden="true">
                {recordingItems.length}
              </span>
            </IconButton>
          )}
          <button className="btn primary reading-exit" onClick={toggleReading}>
            <PenLine size={18} /> 쓰기
          </button>
        </nav>
      ) : (
      <nav className="toolrow" aria-label="필기 도구">
        <IconButton label="실행 취소" disabled={!canUndo} onClick={undo}>
          <Icon name="undo" />
        </IconButton>
        <IconButton label="다시 실행" disabled={!pageInk?.future.length} onClick={() => inkAction({ type: "redo" })}>
          <Icon name="redo" />
        </IconButton>
        <span className="toolrow-sep" />
        <IconButton label="펜" active={tool === "pen" && !sideEraser && !textMode && !shapeTool} onClick={(e) => onToolButton("pen", e)}>
          <Icon name="pen" />
          {tool === "pen" && <span className="tool-color-dot" style={{ background: activePreset.color }} />}
        </IconButton>
        <IconButton label="형광펜" active={tool === "highlighter" && !sideEraser && !textMode && !shapeTool} onClick={(e) => onToolButton("highlighter", e)}>
          <Icon name="highlighter" />
          {tool === "highlighter" && <span className="tool-color-dot" style={{ background: activePreset.color }} />}
        </IconButton>
        <IconButton
          label={`${sideEraser ? "지우개 (사이드 버튼)" : "지우개"}${eraserTarget === "all" ? "" : ` · ${eraserTargetLabel}`}${eraserMode === "area" ? " · 부분" : eraserMode === "pixel" ? " · 픽셀" : ""}`}
          active={erasing && !textMode}
          onClick={(e) => onToolButton("eraser", e)}
        >
          <Icon name="eraser" />
          {isColorTarget(eraserTarget) && <span className="tool-color-dot" style={{ background: eraserTarget }} />}
          {sideEraser && <span className="side-badge" aria-hidden="true" />}
        </IconButton>
        <IconButton label="올가미" active={tool === "lasso" && !textMode && !shapeTool} disabled={!currentPage} onClick={toggleLasso}>
          <Lasso size={23} />
        </IconButton>
        <IconButton label="가위 (잘라서 옮기기)" active={scissorsOn} disabled={!currentPage} onClick={toggleScissors}>
          <Scissors size={22} />
        </IconButton>
        <IconButton
          label="텍스트 상자"
          active={textMode && !veilMode}
          disabled={!currentPage}
          onClick={() => {
            if (textMode && !veilMode) {
              leaveTextMode();
              return;
            }
            setPopover(null);
            setVeilMode(false);
            setTextMode(true);
            showToast("페이지를 누르면 글상자가 생깁니다. 상자를 누르면 옮기기·고치기·링크");
          }}
        >
          <Icon name="text" />
        </IconButton>
        {!aiMode && (
          <IconButton label="링크 만들기" disabled={!currentPage} onClick={() => createLinkBox()}>
            <Icon name="link" />
          </IconButton>
        )}
        <IconButton label="이미지 스티커" disabled={!currentPage} onClick={() => pickFile("sticker", pageIndex)}>
          <Icon name="image-add" />
        </IconButton>
        <IconButton label="스티커 (필기 꾸미기)" keepsPick active={!!stickerPicker} disabled={!currentPage} onClick={() => setStickerPicker({})}>
          <StickerIcon size={22} />
        </IconButton>
        {!aiMode && (
          <IconButton label="동영상 넣기 (파일·링크)" active={!!videoDialog} disabled={!currentPage} onClick={() => setVideoDialog({ index: pageIndex + 1 })}>
            <Film size={22} />
          </IconButton>
        )}
        <IconButton
          label={shapeTool ? `도형 모드 (${SHAPE_NAMES[shapeTool]})` : shapeOnLift ? "도형 (도형 보정: 뗄 때마다)" : "도형"}
          // 도형 보정 "뗄 때마다"가 켜져 있으면 켜진 색 (v0.68 — 글씨도 바뀔 수 있으니 눈에 보이게)
          active={!!shapeTool || shapeOnLift || popover?.kind === "shapes"}
          disabled={!currentPage}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setPopover(popover?.kind === "shapes" ? null : { kind: "shapes", ...pickerAt(r.left - 120, r.bottom + 8) });
          }}
        >
          <Icon name="shapes" />
        </IconButton>
        {!aiMode && (
          <span data-math-open style={{ display: "contents" }}>
            <IconButton
              label="수학 도구 (자·각도기·컴퍼스·수식·그래프)"
              active={mathOut || popover?.kind === "math"}
              disabled={!currentPage}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setPopover(popover?.kind === "math" ? null : { kind: "math", ...pickerAt(r.left - 120, r.bottom + 8) });
              }}
            >
              <DraftingCompass size={22} />
            </IconButton>
          </span>
        )}
        <IconButton label={pasteHereLabel()} disabled={!currentPage} onClick={() => void pasteHere()}>
          <ClipboardPaste size={22} />
        </IconButton>
        <span className="toolrow-sep" />
        {!aiMode && (
          <IconButton label={`필기 레이어 (${layerInfo(layer).name})`} keepsPick active={layersOpen} disabled={!currentPage} onClick={() => setLayersOpen((v) => !v)}>
            <Layers size={22} />
            <LayerDot id={layer} size={16} />
          </IconButton>
        )}
        <IconButton label="필기 지우기" disabled={strokes.length === 0} onClick={() => inkAction({ type: "clear" })}>
          <Icon name="trash" />
        </IconButton>
        <IconButton label={paletteOpen ? "펜 바 감추기" : "펜 바 보이기"} active={paletteOpen} onClick={() => setPaletteOpen((v) => !v)}>
          <Icon name="palette" />
        </IconButton>
        {!aiMode && (
          <IconButton label={recordingHere ? "녹음 마치기" : "녹음 (필기와 함께)"} active={recordingHere} disabled={!recordingHere && recState.phase !== "idle"} onClick={toggleRecord}>
            <Mic size={22} className={recordingHere ? "rec-on" : undefined} />
          </IconButton>
        )}
        {!aiMode && recordingItems.length > 0 && (
          <IconButton label={`녹음 ${recordingItems.length}개 듣기`} active={recPanel} disabled={recordingHere} onClick={() => setRecPanel((v) => !v)}>
            <Headphones size={22} />
            <span className="rec-count" aria-hidden="true">
              {recordingItems.length}
            </span>
          </IconButton>
        )}
        {onAi && (
          <IconButton label="AI로 보내기" disabled={!currentPage || aiBusy} onClick={() => void startAi()}>
            {aiBusy ? <span className="spinner" aria-hidden="true" /> : <Icon name="ai" />}
          </IconButton>
        )}
        {onInteractive && (
          <>
            <span className="toolrow-sep" />
            {/* SPEC F6: 웹앱·동영상 페이지에서만 보이는 판서 ↔ 조작 스위치 */}
            <div className="mode-switch" role="radiogroup" aria-label="웹앱·동영상 페이지 모드">
              <button role="radio" aria-checked={webMode === "interact"} onClick={() => setWebMode("interact")}>
                <MousePointer2 size={18} /> 조작
              </button>
              <button role="radio" aria-checked={webMode === "ink"} onClick={() => setWebMode("ink")}>
                <PenLine size={18} /> 판서
              </button>
            </div>
            {isWebPage(currentPage) && (
              <IconButton label="페이지 새로고침" onClick={reloadWebPage}>
                <RotateCw size={22} />
              </IconButton>
            )}
          </>
        )}
      </nav>
      )}

      {recordingHere && <RecordBar state={recState} onPause={pauseRecording} onResume={resumeRecording} onStop={() => void finishRecording()} />}
      {recPanel && !recordingHere && recordingItems.length > 0 && (
        <RecordingsPanel items={recordingItems} onRename={renameRecording} onDelete={deleteRecording} onClose={() => setRecPanel(false)} notify={showToast} />
      )}
      <div
        className="workspace"
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={(e) => {
          // PC: 그림 파일을 페이지에 끌어 놓으면 놓은 자리에 스티커로, 동영상·소리는 팝업 아이콘으로, 그 밖의 파일은 지금 페이지 뒤에 새 페이지로 (v0.82)
          const files = Array.from(e.dataTransfer.files);
          if (!files.length || !currentPage) return;
          e.preventDefault();
          const over = (f: File) => ["image", "video"].includes(classifyFile(f).kind ?? "");
          const r = document.querySelector(".page.current")?.getBoundingClientRect();
          const inside = r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
          const onPage = files.filter(over);
          const asPages = files.filter((f) => !over(f));
          void (async () => {
            if (onPage.length) await insertStickers(onPage, inside ? { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } : undefined);
            if (asPages.length && !aiMode) await addFiles(asPages, pageIndex + 1);
          })();
        }}
      >
        {pagePanelOpen && !lecture && !aiMode && doc.pages.length > 0 && (
          <PagePanel
            doc={doc}
            ink={ink}
            currentId={currentPage?.id ?? ""}
            onSelect={setCurrentId}
            onAdd={openAddMenu}
            onDuplicate={duplicatePage}
            onMove={(id, delta) => setDoc((d) => ({ ...d, pages: movePage(d.pages, id, delta) }))}
            onReorder={(id, toIndex) => setDoc((d) => ({ ...d, pages: movePageTo(d.pages, id, toIndex) }))}
            onDelete={deletePage}
            onToggleHidden={toggleHidden}
            onCycleAspect={cycleAspect}
            onPageMenu={(id, x, y) => {
              setPopover(null);
              setMenu({ kind: "pageItem", x, y, pageId: id });
            }}
            thumbPageId={thumbPageId}
            onClose={() => setPagePanelOpen(false)}
          />
        )}

        {scrollView ? (
          <ScrollView
            doc={doc}
            currentId={currentId}
            strokesFor={(id) => (id === currentId ? canvasStrokes : visibleStrokes(ink[id]?.present ?? NO_STROKES, hiddenIn(id)))}
            onShapeDrawn={setSelectedShape}
            onPenDoubleTap={reading || !penDoubleTap ? undefined : openWheel}
            shapeTool={shapeTool}
            onLasso={onLasso}
            tool={tool}
            color={activePreset.color}
            width={activePreset.width}
            eraserSize={eraserSize}
            eraserTarget={eraserTarget}
            eraserMode={eraserMode}
            layer={layer}
            eraserLayer={layerOnly ? layer : undefined}
            straightLine={activePreset.tool === "highlighter" && !!activePreset.straight}
            fixedWidth={evenPen}
            nib={activePreset.tool === "pen" ? activePreset.nib : undefined}
            opacity={activePreset.tool === "pen" ? activePreset.opacity : undefined}
            stabilize={stabilize}
            penButton={penButton}
            buttonHighlighter={buttonHighlighter}
            fingerDraw={fingerDraw && !reading}
            lowLatency={lowLatency}
            straighten={straighten}
            shapeOnLift={shapeOnLift}
            beautify={beautify}
            webMode={webMode}
            onCommit={onCommitPage}
            onCurrentChange={onScrollCurrent}
            onNavigate={goTo}
            onAddPage={addPageAtEnd}
            onPdfRendered={setPdfRenderMs}
            inkOff={reading || textMode || !!selectedSticker}
            webReloads={webReloads}
            onLongPress={reading ? undefined : onLongPress}
            penLongPress={!erasing && !reading}
            onInkShift={onInkShift}
            pageUnderlay={renderUnderlay}
            pageOverlay={renderOverlay}
          >
            {viewChildren}
          </ScrollView>
        ) : (
          <PageView
            doc={doc}
            pageIndex={pageIndex}
            strokes={canvasStrokes}
            onShapeDrawn={setSelectedShape}
            onPenDoubleTap={reading || !penDoubleTap ? undefined : openWheel}
            shapeTool={shapeTool}
            onLasso={onLasso}
            tool={tool}
            color={activePreset.color}
            width={activePreset.width}
            eraserSize={eraserSize}
            eraserTarget={eraserTarget}
            eraserMode={eraserMode}
            layer={layer}
            eraserLayer={layerOnly ? layer : undefined}
            straightLine={activePreset.tool === "highlighter" && !!activePreset.straight}
            fixedWidth={evenPen}
            nib={activePreset.tool === "pen" ? activePreset.nib : undefined}
            opacity={activePreset.tool === "pen" ? activePreset.opacity : undefined}
            stabilize={stabilize}
            penButton={penButton}
            buttonHighlighter={buttonHighlighter}
            fingerDraw={fingerDraw && !reading}
            lowLatency={lowLatency}
            straighten={straighten}
            shapeOnLift={shapeOnLift}
            beautify={beautify}
            webMode={webMode}
            onCommit={onCommit}
            onNavigate={goTo}
            onPdfRendered={setPdfRenderMs}
            lecture={lecture}
            spotlight={lecture && spotOn ? SPOTLIGHT_SIZES[spotStep] : null}
            inkOff={reading || textMode || !!selectedSticker}
            webReloads={webReloads}
            onLongPress={reading ? undefined : onLongPress}
            penLongPress={!erasing && !reading}
            onInkShift={onInkShift}
            onFingerTapWeb={() => {
              setWebMode("interact");
              showToast("조작 모드로 바꿨습니다. 웹 페이지를 다시 눌러 주세요 (S펜은 판서)");
            }}
            pageUnderlay={(size) => currentPage && renderUnderlay(size, currentPage, true)}
            pageOverlay={(size) => currentPage && renderOverlay(size, currentPage, true)}
            navExtra={lectureNav}
          >
            {viewChildren}
          </PageView>
        )}
      </div>

      {eyedrop && (
        <div
          className="eyedrop-layer"
          role="dialog"
          aria-label="스포이트"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest(".eyedrop-banner")) return;
            e.preventDefault();
            e.stopPropagation();
            void pickEyedrop(e.clientX, e.clientY);
          }}
        >
          <div className="eyedrop-banner">
            <Pipette size={16} /> 색을 가져올 곳을 누르세요
            <button onClick={() => setEyedrop(null)}>취소</button>
          </div>
        </div>
      )}
      {popover?.kind === "preset" && popoverPreset && (
        <ToolSettings
          kind="preset"
          anchor={popover}
          preset={shownPreset(popoverPreset)}
          pressureAll={{
            on: pressureOff,
            onChange: (on) => {
              setPressureOff(on);
              // 이 펜만으로 돌려도 이 펜의 필압은 꺼진 채
              if (!on) patchPreset(popoverPreset.id, { fixedWidth: true });
              showToast(on ? "이 기기의 모든 펜·모든 문서에서 같은 굵기로 씁니다" : "이 펜만 필압을 끕니다 (다른 펜은 저마다의 설정대로)");
            },
          }}
          onChange={(patch) => {
            changePen(popoverPreset.id, patch);
            if (patch.color) rememberColor(popoverPreset.tool, patch.color);
          }}
          recent={recentColors[popoverPreset.tool]}
          meaning={popoverPreset.tool === "highlighter" ? markMeaning(popoverPreset.color) : undefined}
          onEyedropper={() => {
            setEyedrop({ presetId: popoverPreset.id, left: popover.left, top: popover.top });
            setPopover(null);
          }}
          stabilize={stabilizeProps}
          penButton={{ action: penButton, onChange: (a) => {
            setPenButton(a);
            showToast(`S펜 버튼을 누른 채 쓰면: ${PEN_BUTTON_ACTIONS.find((x) => x.id === a)?.label}`);
          } }}
          correction={correctionProps}
          penHover={{
            on: penHover,
            onChange: (on) => {
              setPenHover(on);
              showToast(on ? "펜 띄워 미리보기: S펜을 화면 위에 띄우면 단추 이름·문서 정보가 보입니다" : "펜 띄워 미리보기를 껐습니다");
            },
          }}
          penDoubleTap={{
            on: penDoubleTap,
            onChange: (on) => {
              setPenDoubleTap(on);
              showToast(on ? "펜으로 같은 자리를 빠르게 두 번 톡 하면 펜 메뉴가 열립니다" : "두 번 톡 펜 메뉴를 껐습니다 (길게 누르기 메뉴의 \"펜 메뉴\"로 열 수 있어요)");
            },
          }}
          onClose={closePopover}
        />
      )}
      {wheel && (tool === "pen" || tool === "highlighter") && (
        <PenWheel
          x={wheel.x}
          y={wheel.y}
          preset={shownPreset(activePreset)}
          onChange={(patch) => {
            changePen(activePreset.id, patch);
            if (patch.color) rememberColor(activePreset.tool, patch.color);
          }}
          correction={correctionProps}
          stabilize={stabilizeProps}
          recent={recentColors[activePreset.tool]}
          onMore={(anchor) => {
            setWheel(null);
            setPopover({ kind: "preset", id: activePreset.id, ...anchor });
          }}
          onClose={() => setWheel(null)}
        />
      )}
      {popover?.kind === "template" &&
        (() => {
          const target = doc.pages.find((p) => p.id === popover.pageId);
          return target?.kind === "blank" ? (
            <TemplatePicker
              anchor={popover}
              current={target.background}
              onPick={(bg) => {
                setBackground(target.id, bg);
                setPopover(null);
                showToast(`바탕: ${templateLabel(bg)}`);
              }}
              onClose={closePopover}
            />
          ) : null;
        })()}
      {popover?.kind === "shapes" && (
        <ShapePicker
          anchor={popover}
          current={shapeTool}
          solids={popover.solids}
          correction={shapeCorrection}
          onCorrection={setShapeCorrection}
          onPick={enterShapeMode}
          onOff={() => {
            setShapeTool(null);
            setPopover(null);
            showToast("도형 모드를 껐습니다");
          }}
          onClose={closePopover}
        />
      )}
      {popover?.kind === "math" && currentPage && (
        <MathPanel
          anchor={popover}
          pageId={currentPage.id}
          onTool={takeOutTool}
          onFormula={() => {
            setPopover(null);
            setMathDialog({ kind: "formula" });
          }}
          onGraph={() => {
            setPopover(null);
            setMathDialog({ kind: "graph" });
          }}
          onSolid={() => setPopover({ ...popover, kind: "shapes", solids: true })}
          onClose={closePopover}
        />
      )}
      {mathDialog && (
        <Suspense
          fallback={
            <div className="modal-backdrop">
              <span className="spinner" role="status" aria-label="여는 중" />
            </div>
          }
        >
          {mathDialog.kind === "graph" ? (
            <GraphDialog
              initial={mathOf(mathDialog.id, "graph")}
              onDone={(math, picture) => void saveMath(math, picture)}
              onClose={() => setMathDialog(null)}
            />
          ) : (
            <FormulaDialog
              initial={mathOf(mathDialog.id, "formula")}
              onDone={(math, picture) => void saveMath(math, picture)}
              onClose={() => setMathDialog(null)}
            />
          )}
        </Suspense>
      )}
      {(() => {
        const at = twins.card;
        const spots = at && at.pageId === currentPage?.id ? twins.live.get(twinPlaces(pageInk?.present).get(at.at)?.g ?? "") : undefined;
        if (!at || !spots) return null;
        const count = twinPlaces(pageInk?.present).get(at.at)!.strokes.length;
        return (
          <TwinCard
            key={at.at}
            spot={at}
            spots={spots.map((spot) => ({ spot, label: pageNumberLabel(doc.pages, doc.hidden, spot.pageId) ?? "" }))}
            onGo={(to) => {
              twins.closeCard();
              setCurrentId(to.pageId);
              const page = doc.pages.find((p) => p.id === to.pageId);
              const a = page && twinArea(twinPlaces(ink[to.pageId]?.present).get(to.at)?.strokes ?? NO_STROKES, { width: 1000, height: 1000 / pageAspect(page, doc.assets) });
              if (a) fns.light(to.pageId, { x: a.x0, y: a.y0, w: a.x1 - a.x0, h: a.y1 - a.y0 });
            }}
            onMore={() => twins.ask(at.pageId, { at: at.at })}
            onRelease={() => {
              twins.release(at);
              showToast("이제 여기는 따로 고쳐집니다");
            }}
            onRemove={() => {
              twins.remove(at);
              showToast(`여기의 필기 ${count}획을 지웠습니다. 다른 쪽은 그대로입니다`, { label: "실행 취소", run: () => undoRef.current() });
            }}
            onClose={twins.closeCard}
          />
        );
      })()}
      {twins.placing && (
        <TwinPicker
          doc={{ ...doc, pages: doc.pages.map(seenPage) }}
          pageId={twins.placing.pageId}
          inkOf={seenInk}
          placed={twins.placedOn(twins.placing.pageId, twins.placing.ids)}
          onPlace={placeTwins}
          onClose={twins.cancel}
        />
      )}
      {(() => {
        const at = folds.card;
        const fold = at && at.pageId === currentPage?.id ? foldsOf(currentPage).find((f) => f.id === at.id) : undefined;
        const count = fold ? (foldInk(pageInk?.present ?? NO_STROKES).get(fold.id)?.length ?? 0) : 0;
        if (!at || !fold || !count) return null;
        return (
          <FoldCard
            key={fold.id}
            fold={fold}
            open={isOpen(fold, folds.flips)}
            count={count}
            onPatch={(p) => folds.patch(at.pageId, fold.id, p)}
            onToggle={() => {
              folds.toggle(at.pageId, fold.id);
              folds.closeCard();
            }}
            onRelease={() => {
              folds.release(at.pageId, fold.id);
              showToast("묶음을 풀었습니다. 필기는 제자리에 그대로 있습니다", { label: "실행 취소", run: () => undoRef.current() });
            }}
            onDelete={() => showToast(`접힌 필기 ${folds.remove(at.pageId, fold.id)}획을 지웠습니다`, { label: "실행 취소", run: () => undoRef.current() })}
            onClose={folds.closeCard}
          />
        );
      })()}
      {(() => {
        const found = fns.card && !fns.picking ? findSticker(fns.card) : null;
        const fn = fnOf(found?.sticker);
        if (!found || !fn || found.page.id !== currentPage?.id) return null;
        const id = found.sticker.id;
        const veils = fn.kind === "hide" ? veilsUnder(found.page, fn.area) : [];
        const to = fn.to;
        return (
          <FnCard
            key={`${id}:${fn.kind}`}
            id={id}
            fn={fn}
            locked={!!found.sticker.locked}
            linkLabel={!to ? null : to.type === "url" ? to.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40) : pageNumberLabel(doc.pages, doc.hidden, to.pageId)}
            covered={veils.length ? veils.some((v) => !revealed.has(v)) : null}
            pinned={fns.pins.includes(id)}
            voice={fns.voice?.id === id ? fns.voice.mode : null}
            hasVoice={!!fns.voiceUrl(fn)}
            progress={fn.kind === "done" ? progressOf(doc) : null}
            onPatch={(change) => fns.patch(id, change)}
            onReviewed={() => {
              fns.markReviewed(id);
              showToast("복습을 표시했습니다");
            }}
            onArea={() => fns.repick(id)}
            onLink={() => fns.setLinkFor(id)}
            onRun={() => fns.run(id)}
            onRerecord={() => fns.rerecord(id)}
            onQuiz={() => {
              fns.closeCard();
              openQuiz();
            }}
            onAlarm={(at) => void fns.setAlarm(id, at)}
            onCollect={() => {
              fns.closeCard();
              setCollect({ start: fn.kind });
            }}
            onDelete={() => {
              fns.closeCard();
              deleteSticker(id);
            }}
            onClose={fns.closeCard}
          />
        );
      })()}
      {fns.linkFor && currentPage && (
        <LinkDialog
          plain
          pages={doc.pages}
          hidden={doc.hidden}
          assets={doc.assets}
          fromPageId={currentPage.id}
          current={fnOf(findSticker(fns.linkFor)?.sticker)?.to}
          onApply={(link) => fns.applyLink(fns.linkFor!, link)}
          onRemove={() => {
            fns.patch(fns.linkFor!, { to: undefined, toArea: undefined });
            fns.setLinkFor(null);
          }}
          onClose={() => fns.setLinkFor(null)}
        />
      )}
      {collect && (
        <Suspense
          fallback={
            <div className="modal-backdrop">
              <span className="spinner" role="status" aria-label="여는 중" />
            </div>
          }
        >
          <CollectDialog
            live={{ doc, inkOf: (id) => inkRef.current[id]?.present ?? NO_STROKES }}
            start={collect.start}
            tag={collect.tag}
            onGo={(to) => {
              setCollect(null);
              goToPlace(to);
            }}
            onPatch={(id, fn) => editSticker(id, (pages, pageId) => patchSticker(pages, pageId, id, { fn }))}
            onRetag={retagHere}
            onInsert={(it) => void insertTagged(it)}
            onClose={closeCollect}
          />
        </Suspense>
      )}
      {tagging && (
        <TagDialog
          titles={[tagging.what]}
          docTags={[taggedNow(tagging.id)]}
          known={tagging.known}
          about={objectTagText(tagging.what)}
          onGather={
            taggedNow(tagging.id).length
              ? () => {
                  setTagging(null);
                  setCollect({ start: "tag", tag: taggedNow(tagging.id)[0] });
                }
              : undefined
          }
          onClose={() => setTagging(null)}
          onSave={(add, remove) => {
            retagHere(new Set([tagging.id]), add, remove);
            setTagging(null);
            showToast(tagsToast(add, remove));
          }}
        />
      )}
      {bookOpen && (
        <Suspense
          fallback={
            <div className="modal-backdrop">
              <span className="spinner" role="status" aria-label="여는 중" />
            </div>
          }
        >
          <BookDialog
            live={{ doc, inkOf: (id) => inkRef.current[id]?.present ?? NO_STROKES }}
            onGo={(to) => {
              setBookOpen(false);
              goToPlace(to);
            }}
            onClose={() => setBookOpen(false)}
          />
        </Suspense>
      )}
      {wordBook && (
        <Suspense
          fallback={
            <div className="modal-backdrop">
              <span className="spinner" role="status" aria-label="여는 중" />
            </div>
          }
        >
          <WordBookDialog
            live={{ doc, inkOf: (id) => inkRef.current[id]?.present ?? NO_STROKES }}
            pageId={currentPage?.id}
            draft={wordBook.draft}
            onPick={currentPage ? () => wordPick.start() : undefined}
            onGo={(to) => {
              setWordBook(null);
              goToPlace(to);
            }}
            onClose={() => setWordBook(null)}
          />
        </Suspense>
      )}
      {mapOpen && currentPage && (
        <Suspense
          fallback={
            <div className="modal-backdrop">
              <span className="spinner" role="status" aria-label="여는 중" />
            </div>
          }
        >
          <MindMapDialog
            doc={doc}
            pageId={currentPage.id}
            inkOf={seenInk}
            scan={mind.scan}
            onPrefs={mind.patch}
            onGo={({ pageId, box }) => {
              setMapOpen(false);
              const h = 1000 / pageAspect(doc.pages.find((p) => p.id === pageId) ?? currentPage, doc.assets);
              goToPlace({ docId: doc.id, pageId, area: { x: (box.x0 - 10) / 1000, y: (box.y0 - 10) / h, w: (box.x1 - box.x0 + 20) / 1000, h: (box.y1 - box.y0 + 20) / h } });
            }}
            onPage={(map, at) => {
              const made = mind.toPage(map, at, currentPage.id);
              if (!made) return;
              setMapOpen(false);
              setCurrentId(made.id);
              showToast("관계도를 새 쪽에 옮겼습니다. 필기는 분신이라 함께 고쳐집니다", {
                label: "실행 취소",
                run: () => {
                  setCurrentId(currentPage.id);
                  made.undo();
                },
              });
            }}
            onClose={() => setMapOpen(false)}
          />
        </Suspense>
      )}
      {timeline && (
        <Suspense
          fallback={
            <div className="modal-backdrop">
              <span className="spinner" role="status" aria-label="여는 중" />
            </div>
          }
        >
          <TimelineDialog
            live={{ doc: { ...doc, pages: doc.pages.map(seenPage) }, inkOf: seenInk }}
            pageId={currentPage?.id}
            draft={timeline.draft}
            onPatch={(f) =>
              setDoc((d) => {
                const { timeline: was, ...rest } = d;
                const next = f(was ?? {});
                return next ? { ...rest, timeline: next } : rest;
              })
            }
            onPick={(draft) => {
              setTimeline(null);
              setTimePick(draft);
            }}
            onGo={(to) => {
              setTimeline(null);
              goToPlace(to);
            }}
            onClose={() => setTimeline(null)}
          />
        </Suspense>
      )}
      {quizOpen && (
        <Suspense
          fallback={
            <div className="modal-backdrop">
              <span className="spinner" role="status" aria-label="여는 중" />
            </div>
          }
        >
          <VeilQuiz
            doc={quizDoc}
            inkOf={seenInk}
            currentPageId={currentPage?.id}
            renderInk={renderQuizInk}
            onPaper={exportQuizPaper}
            onGoPage={(id) => {
              setQuizOpen(false);
              setCurrentId(id);
            }}
            onClose={() => setQuizOpen(false)}
          />
        </Suspense>
      )}
      {popover?.kind === "eraser" && (
        <ToolSettings
          kind="eraser"
          anchor={popover}
          eraserSize={eraserSize}
          onEraserSize={setEraserSize}
          eraserTarget={eraserTarget}
          onEraserTarget={setEraserTarget}
          pageColors={inkColors(strokes)}
          eraserMode={eraserMode}
          onEraserMode={(m) => {
            setEraserMode(m);
            showToast(m === "pixel" ? "지우개: 닿은 만큼만 깎습니다" : m === "area" ? "지우개: 문지른 부분만 지웁니다" : "지우개: 닿은 획을 통째로 지웁니다");
          }}
          onClearPage={() => {
            // 지울 것을 골라 두었으면 그것만 (펜만·형광펜만)
            if (eraserTarget === "all") inkAction({ type: "clear" });
            else {
              const rest = strokes.filter((s) => !eraserTakes(eraserTarget, s) || (layerOnly && layerOf(s) !== layer));
              if (rest.length !== strokes.length) inkAction({ type: "commit", strokes: rest });
            }
            setPopover(null);
          }}
          onClose={closePopover}
        />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} {...menuGroups()} onClose={() => setMenu(null)} />}
      {themeOpen && <ThemeDialog onClose={() => setThemeOpen(false)} />}
      {infoOpen &&
        libraryView &&
        (() => {
          const initial = infoOf(libraryView.lib, doc.id);
          return (
            <DocInfoDialog
              docId={doc.id}
              title={doc.title}
              manifest={doc}
              initial={initial}
              known={knownClasses(libraryView.lib, Object.keys(libraryView.lib.info ?? {}), initial.rows.map((r) => r.name))}
              currentPage={currentId}
              onOpenPage={(pageId) => {
                setInfoOpen(false);
                setCurrentId(pageId);
              }}
              onClose={() => setInfoOpen(false)}
            />
          );
        })()}
      {renameOpen && (
        <NameDialog
          title="문서 이름"
          initial={doc.title}
          submitLabel="저장"
          onClose={() => setRenameOpen(false)}
          onSubmit={(title) => {
            setRenameOpen(false);
            if (title !== doc.title) setDoc((d) => ({ ...d, title }));
          }}
        />
      )}
      {pdfOpen && (
        <PdfExportDialog
          title={doc.title}
          pageCount={doc.pages.length}
          hiddenCount={doc.pages.filter((p) => doc.hidden.includes(p.id)).length}
          hasVeil={hasVeils(doc.pages)}
          layers={usedLayers}
          onClose={() => setPdfOpen(false)}
          onExport={exportPdf}
        />
      )}
      {linkDialog && currentPage && (
        <LinkDialog
          pages={doc.pages}
          hidden={doc.hidden}
          assets={doc.assets}
          fromPageId={doc.pages.find((p) => p.boxes?.some((b) => b.id === linkDialog.boxId))?.id ?? currentPage.id}
          current={doc.pages.flatMap((p) => p.boxes ?? []).find((b) => b.id === linkDialog.boxId)?.link}
          onApply={applyLink}
          onRemove={removeLink}
          onClose={closeLinkDialog}
        />
      )}
      {handCalib && <HandCalibration pen={handPen} gamma={handProfile?.gamma ?? 1} level={stabilize} trim={handProfile?.trim ?? 1} bounce={handProfile?.bounce ?? 0} palm={handProfile?.palm ?? null} small={handProfile?.small ?? SMALL_PX} learn={!!handProfile?.learn} tidy={handProfile?.tidy ?? 0} onApply={applyHand} onClose={() => setHandCalib(false)} />}
      {scan && (
        <ScanDialog
          file={scan.file}
          onInsert={(file) => void insertScan(file, scan.index)}
          onRetake={(camera) => startScan(scan.index, camera)}
          onClose={closeScan}
        />
      )}
      {stickerPicker && (
        <StickerPicker
          onPick={(ref) => void insertPackSticker(ref, stickerPicker.at)}
          onFn={
            aiMode
              ? undefined
              : (kind) => {
                  setStickerPicker(null);
                  fns.choose(kind);
                }
          }
          onOwnImage={() => {
            setStickerPicker(null);
            pickFile("sticker", pageIndex, stickerPicker.at);
          }}
          onClose={closeStickerPicker}
        />
      )}
      {videoDialog && (
        <VideoDialog
          start={videoDialog.page ? "page" : undefined}
          onFile={(place) => {
            setVideoDialog(null);
            pickFile(place === "page" ? "video" : place === "big" ? "videoBig" : "videoPopup", videoDialog.index, videoDialog.at);
          }}
          onLink={(link, place) => {
            setVideoDialog(null);
            if (place === "page") {
              addLink(videoDialog.index, link.url, link.vertical);
              if (!link.youtube) showToast(link.audio ? "소리를 새 페이지로 넣었습니다. 인터넷이 연결되어 있어야 재생됩니다." : "영상을 새 페이지로 넣었습니다. 인터넷이 연결되어 있어야 재생됩니다.");
            } else void insertVideoLink(link, place === "popup", videoDialog.at);
          }}
          onClose={closeVideoDialog}
        />
      )}
      <ImportProgress />
      {addMenu && (
        <AddPageMenu
          left={addMenu.left}
          top={addMenu.top}
          onBlank={(bg) => {
            addBlank(addMenu.index, bg);
            setAddMenu(null);
          }}
          onFile={(kind) => {
            if (kind === "scan") startScan(addMenu.index);
            else pickFile(kind, addMenu.index);
            setAddMenu(null);
          }}
          onVideo={() => {
            setVideoDialog({ index: addMenu.index, page: true });
            setAddMenu(null);
          }}
          onLink={(text) => {
            const error = addLink(addMenu.index, text);
            if (!error) setAddMenu(null);
            return error;
          }}
          paste={{
            label: "붙여넣기",
            run: () => {
              void pasteAsNewPage(addMenu.index);
              setAddMenu(null);
            },
          }}
          onClose={closeAddMenu}
        />
      )}
    </div>
  );
}

/** 붙인 글 → 글상자 (웹 주소 하나면 웹 주소 링크 상자). bg: 새 글상자 배경 (기본 자동) */
function textToBox(text: string, color: string, at = { x: 0.08, y: 0.08 }, bg: string | undefined = "auto"): TextBox {
  const url = !/\s/.test(text) ? normalizeUrl(text) : null;
  return url
    ? { id: newId("b"), ...at, text: "", size: DEFAULT_BOX_SIZE, color: LINK_COLOR, link: { type: "url", url } }
    : { id: newId("b"), ...at, text, size: DEFAULT_BOX_SIZE, color, ...(bg ? { bg } : {}) };
}

function missingNotice(count: number): string | null {
  return count ? `원본 파일 ${count}개를 아직 받지 못했습니다. 동기화가 끝나면 다시 열어 주세요.` : null;
}

/** 홈 카드 썸네일 그림이 마지막으로 무엇으로 만들어졌는지 (같으면 다시 만들지 않는다) */
const thumbMade = new Map<string, { page: Page; strokes: unknown; pages: Page[]; assets: unknown; hidden: string[] }>();

/** 홈 카드 썸네일 그림: 고른 페이지(없으면 처음 보이는 페이지)를 스티커·필기·글상자까지 */
async function updateThumb(doc: DocState, ink: InkBook) {
  try {
    const target = thumbTarget(doc, await docThumbPage(doc.id));
    if (!target) return;
    const strokes = foldedInk(target, ink[target.id]?.present ?? []);
    const last = thumbMade.get(doc.id);
    if (last && last.page === target && last.strokes === strokes && last.pages === doc.pages && last.assets === doc.assets && last.hidden === doc.hidden) return;
    const url = await snapshotPage(target, doc, strokes);
    if (!url) return;
    thumbMade.set(doc.id, { page: target, strokes, pages: doc.pages, assets: doc.assets, hidden: doc.hidden });
    await setThumb(doc.id, url, target.id);
  } catch {
    // 썸네일은 없어도 된다
  }
}
