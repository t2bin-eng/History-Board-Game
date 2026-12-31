import { ArrowLeft, ExternalLink, Maximize2, Minimize2, RotateCw, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { onBackPress } from "../lib/nativeShell";
import { frameErrorMessage, openExternal } from "../lib/webFrames";
import { embedsResults, ENGINES, loadPrefs, MIN_H, MIN_W, openPopup, savePrefs, searchUrl, SearchView, setSearch, takeAsk, useSearch, type EngineId, type ViewState } from "../lib/webSearch";
import { showToast } from "../lib/platform";
import { useFloatingDrag } from "../view/useFloatingDrag";
import type { Word } from "../doc/words";
import { DictPane } from "./DictPane";

// 팝업 검색창 (v1.0, SPEC 6장): 페이지 위에 떠 있는 창에서 궁금한 말을 바로 찾는다.
// 안드로이드 앱은 결과 자리에 따로 된 웹뷰를 겹쳐 놓고, 브라우저(웹 버전)는 작은 새 창에 연다.
// "영어사전"(v1.12)은 앱에 든 자료라 웹뷰 없이 창 안에 바로 그린다

interface Props {
  /** 지금 보는 자리 (단어장에 담을 때 함께 적는다) */
  from?: Word["from"];
  onBook?: () => void;
}

export function SearchPanel(props: Props) {
  const { open } = useSearch();
  return open ? <Panel {...props} /> : null;
}

/** 결과 자리를 다른 것(메뉴·대화창)이 덮었는지 보는 틈 (ms). 네이티브 웹뷰는 늘 맨 위라 덮이면 숨겨야 한다 */
const WATCH_MS = 140;

function Panel({ from, onBook }: Props) {
  const { query, ask, engine: asked } = useSearch();
  const [prefs, setPrefsState] = useState(loadPrefs);
  const [text, setText] = useState(query);
  const [wide, setWide] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [view, setView] = useState<ViewState | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const float = useFloatingDrag<HTMLElement>({
    storageKey: "lessondeck.searchPos",
    canStart: (t) => !!t.closest(".sw-head") && !t.closest("button"),
  });

  const setPrefs = (patch: Partial<typeof prefs>, save = true) => {
    const next = { ...prefs, ...patch };
    setPrefsState(next);
    if (save) savePrefs(next);
  };

  const inApp = prefs.engine === "en";
  /** 사전에서 다른 낱말로 건너온 길 (뒤로) */
  const [trail, setTrail] = useState<string[]>([]);
  const toWord = (w: string) => {
    setTrail((t) => [...t.slice(-30), text]);
    setText(w);
  };
  const go = (q: string, engine: EngineId) => {
    if (engine === "en") {
      // 결과 자리를 사전이 쓴다: 겹쳐 둔 웹뷰는 없앤다
      setSearch({ query: q.trim() });
      if (url && embedsResults) void SearchView.close().catch(() => undefined);
      setUrl(null);
      setView(null);
      return;
    }
    const target = searchUrl(engine, q);
    if (!target) return;
    setSearch({ query: q.trim() });
    setUrl(target);
    if (embedsResults) {
      const r = areaRef.current?.getBoundingClientRect();
      setView({ url: target, title: "", back: false, loading: true, error: 0 });
      SearchView.open({ url: target, x: r?.left ?? 0, y: r?.top ?? 0, width: r?.width ?? 1, height: r?.height ?? 1 }).catch((err) => {
        // 웹뷰를 겹칠 수 없으면 바깥 브라우저로
        console.error(err);
        setView(null);
        openExternal(target);
      });
    } else if (!openPopup(target)) showToast("브라우저가 새 창을 막았습니다. 주소창에서 팝업을 허용해 주세요");
  };

  // 창을 열 때: 받은 말이 있으면(글상자 → 검색) 바로 찾고, 없으면 칸에 커서를
  const goRef = useRef(go);
  goRef.current = go;
  const first = useRef(true);
  useEffect(() => {
    if (takeAsk()) {
      setText(query);
      const engine = asked ?? loadPrefs().engine;
      if (asked) setPrefs({ engine }, false);
      setTrail([]);
      goRef.current(query, engine);
    } else if (first.current) {
      // 찾을 말 없이 열었으면 칸에 커서를 (말을 받아 열었으면 자판이 결과를 가리지 않게 둔다)
      inputRef.current?.focus();
      inputRef.current?.select();
    }
    first.current = false;
    // 새 부탁(ask)이 올 때만
  }, [ask]);

  const close = () => setSearch({ open: false });
  // 고른 곳이 줄 밖에 있으면 보이게 (영어사전은 맨 끝)
  const enginesRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = enginesRef.current;
    const chip = row?.querySelector<HTMLElement>("[aria-checked=true]");
    if (!row || !chip) return;
    const a = row.getBoundingClientRect();
    const b = chip.getBoundingClientRect();
    if (b.left < a.left) row.scrollLeft += b.left - a.left - 8;
    else if (b.right > a.right) row.scrollLeft += b.right - a.right + 8;
  }, [prefs.engine]);
  const shown = !!url && embedsResults;

  // 웹뷰 상태(제목·뒤로·불러오는 중) 받기, 닫으면 없애기
  useEffect(() => {
    if (!embedsResults) return;
    const sub = SearchView.addListener("state", setView).catch(() => null);
    return () => {
      void sub.then((h) => h?.remove());
      void SearchView.close().catch(() => undefined);
    };
  }, []);

  // 웹뷰를 결과 자리에 맞추기: 끌거나 크기를 바꾸는 동안은 화면마다, 평소에는 가끔 (화면 돌리기·자판·덮은 창)
  const [sizing, setSizing] = useState(false);
  // 열지 못하면 웹뷰(안드로이드의 영어 오류 화면)를 숨겨 까닭을 우리말로 보인다
  const failed = !!view?.error;
  const moving = float.dragging || sizing;
  useEffect(() => {
    if (!shown) return;
    let last = "";
    const sync = () => {
      const el = areaRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const visible = !failed && !covered(el, r);
      const key = [r.left, r.top, r.width, r.height, visible].map(String).join();
      if (key === last) return;
      last = key;
      void SearchView.place({ x: r.left, y: r.top, width: r.width, height: r.height, visible }).catch(() => undefined);
    };
    sync();
    if (!moving) {
      const t = setInterval(sync, WATCH_MS);
      return () => clearInterval(t);
    }
    let raf = 0;
    const loop = () => {
      sync();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [shown, moving, failed]);

  // 안드로이드 뒤로: 결과에서 뒤로 → 더 없으면 닫기
  const back = !!view?.back;
  useEffect(
    () =>
      onBackPress(() => {
        if (back) void SearchView.back().catch(() => undefined);
        else if (inApp && trail.length) wordBack();
        else close();
      }),
    [back, inApp, trail],
  );
  const wordBack = () => {
    setText(trail.at(-1)!);
    setTrail((t) => t.slice(0, -1));
  };

  /** 오른쪽 아래 모서리로 크기 */
  const grip = useRef<{ id: number; x: number; y: number; w: number; h: number; left: number; top: number } | null>(null);
  const onGripDown = (e: ReactPointerEvent) => {
    const el = float.ref.current;
    if (!el || e.button > 0) return;
    grip.current = { id: e.pointerId, x: e.clientX, y: e.clientY, w: el.offsetWidth, h: el.offsetHeight, left: el.offsetLeft, top: el.offsetTop };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setSizing(true);
    e.stopPropagation();
  };
  const onGripMove = (e: ReactPointerEvent) => {
    const g = grip.current;
    const parent = float.ref.current?.parentElement;
    if (!g || g.id !== e.pointerId || !parent) return;
    const w = Math.max(MIN_W, Math.min(parent.clientWidth - g.left - 8, g.w + e.clientX - g.x));
    const h = Math.max(MIN_H, Math.min(parent.clientHeight - g.top - 8, g.h + e.clientY - g.y));
    setPrefs({ w: Math.round(w), h: Math.round(h) }, false);
  };
  const onGripUp = (e: ReactPointerEvent) => {
    if (grip.current?.id !== e.pointerId) return;
    float.putAt(grip.current.left, grip.current.top);
    grip.current = null;
    setSizing(false);
    savePrefs(prefs);
  };

  // 크기를 바꾸는 동안은 왼쪽 위를 붙들어 둔다 (평소 자리는 남는 공간의 비율이라 크기가 바뀌면 밀린다)
  const at = sizing && grip.current ? { left: grip.current.left, top: grip.current.top, right: "auto", bottom: "auto" } : float.style;
  const place = wide ? undefined : { ...at, width: prefs.w, height: embedsResults || inApp ? prefs.h : undefined };

  return (
    <section
      ref={float.ref}
      className={`search-window${wide ? " wide" : ""}${embedsResults || inApp ? "" : " web"}${float.dragging ? " dragging" : ""}`}
      style={place}
      role="dialog"
      aria-label="검색"
      data-no-gesture
      {...float.handlers}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
    >
      <header className="sw-head">
        <Search size={17} />
        <strong>{inApp ? "영어사전" : view?.title || "검색"}</strong>
        {inApp && trail.length > 0 && (
          <button aria-label="앞 낱말로" title="앞 낱말로" onClick={wordBack}>
            <ArrowLeft size={19} />
          </button>
        )}
        {shown && (
          <>
            <button aria-label="뒤로" title="뒤로" disabled={!back} onClick={() => void SearchView.back()}>
              <ArrowLeft size={19} />
            </button>
            <button aria-label="새로 고침" title="새로 고침" onClick={() => void SearchView.reload()}>
              <RotateCw size={17} />
            </button>
            <button aria-label="브라우저에서 열기" title="브라우저에서 열기" onClick={() => openExternal(view?.url || url!)}>
              <ExternalLink size={17} />
            </button>
          </>
        )}
        {(embedsResults || inApp) && (
          <button aria-label={wide ? "원래 크기로" : "넓게"} title={wide ? "원래 크기로" : "넓게"} onClick={() => setWide((v) => !v)}>
            {wide ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        )}
        <button aria-label="검색 닫기" title="닫기" onClick={close}>
          <X size={20} />
        </button>
      </header>
      <form
        className="sw-form"
        onSubmit={(e) => {
          e.preventDefault();
          inputRef.current?.blur();
          go(text, prefs.engine);
        }}
      >
        <input ref={inputRef} type="search" enterKeyHint="search" value={text} placeholder={inApp ? "영어 낱말 · 우리말 뜻" : "궁금한 말 찾기"} aria-label="찾을 말" autoCapitalize="off" autoComplete="off" spellCheck={false} onChange={(e) => setText(e.target.value)} />
        {!inApp && (
          <button type="submit" className="btn primary" disabled={!text.trim()}>
            검색
          </button>
        )}
      </form>
      <div ref={enginesRef} className="sw-engines" role="radiogroup" aria-label="찾을 곳">
        {ENGINES.map((e) => (
          <button
            key={e.id}
            role="radio"
            aria-checked={prefs.engine === e.id}
            onClick={() => {
              setPrefs({ engine: e.id });
              if (text.trim() || e.id === "en") go(text, e.id);
            }}
          >
            {e.label}
          </button>
        ))}
      </div>
      {inApp ? (
        <DictPane
          text={text}
          onWord={toWord}
          from={from}
          onBook={onBook}
          onWeb={() => {
            setPrefs({ engine: "google" });
            go(text, "google");
          }}
        />
      ) : embedsResults ? (
        <div className="sw-area">
          {view?.loading && <i className="sw-loading" aria-label="불러오는 중" />}
          <div ref={areaRef} className="sw-view">
            {view?.error ? frameErrorMessage({ url: view.url, code: view.error, description: "" }) : !url && "찾은 결과가 여기에 보입니다. 창 밖의 페이지에는 그대로 필기할 수 있습니다."}
          </div>
        </div>
      ) : (
        <p className="sw-note">결과는 작은 새 창에 열립니다. 태블릿 앱에서는 이 창 안에 바로 보입니다.</p>
      )}
      {(embedsResults || inApp) && !wide && <span className="sw-grip" aria-label="크기 바꾸기" onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={onGripUp} />}
    </section>
  );
}

/** 결과 자리 위에 다른 것이 있는지: 자리 안 여러 점에서 맨 위의 것이 이 창의 것인지 본다.
 * 알림은 잠깐이라, 메뉴 뒤의 투명한 판은 보이지 않는 것이라 뺀다 */
function covered(el: Element, r: DOMRect): boolean {
  for (const fx of [0.04, 0.35, 0.65, 0.96])
    for (const fy of [0.03, 0.35, 0.65, 0.97]) {
      const top = document.elementsFromPoint(r.left + r.width * fx, r.top + r.height * fy).find((x) => !x.closest(".toast") && !x.matches(".ctx-backdrop"));
      if (top && !el.contains(top) && !top.contains(el) && !top.closest(".search-window")) return true;
    }
  return false;
}
