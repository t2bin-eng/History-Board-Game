import { Clock3, ImagePlus, X, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_PACK_COLOR, loadStickerPack, packSvg, parseRecent, pictureUrl, PICTURES, svgUrl, type PackColor, type StickerPack } from "../doc/stickerPack";
import { FN_KINDS } from "../doc/stickerFn";
import type { FnKind, PackRef } from "../doc/types";
import { fnIcon } from "../view/FnLayer";

// 필기 스티커 창 (v0.82, SPEC 6장 "필기 스티커"): 갈래 · 색 · 그림. 누르면 페이지에 붙고 창이 닫힌다

export const STICKER_COLOR_KEY = "lessondeck.stickerColor";
export const STICKER_RECENT_KEY = "lessondeck.stickerRecent";
const RECENT = "recent";
/** 기능 스티커 (v1.4) */
const FNS = "fn";
/** 앱을 켜 둔 동안 마지막으로 보던 갈래 */
let lastTab: string | null = null;

export function readSetting(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

interface Props {
  onPick: (ref: PackRef) => void;
  /** 기능 스티커 (없으면 그 칸을 보이지 않는다) */
  onFn?: (kind: FnKind) => void;
  /** 내 그림 파일로 */
  onOwnImage: () => void;
  onClose: () => void;
}

export function StickerPicker({ onPick, onFn, onOwnImage, onClose }: Props) {
  const [pack, setPack] = useState<StickerPack | null>(null);
  const [failed, setFailed] = useState(false);
  const [recent] = useState(() => parseRecent(readSetting(STICKER_RECENT_KEY)));
  const [tab, setTab] = useState(() => (lastTab && (lastTab !== FNS || onFn) ? lastTab : onFn ? FNS : recent.length >= 4 ? RECENT : "memos"));
  const [color, setColor] = useState(() => readSetting(STICKER_COLOR_KEY) ?? DEFAULT_PACK_COLOR);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadStickerPack().then(
      (p) => alive && setPack(p),
      () => alive && setFailed(true),
    );
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const chooseTab = (id: string) => {
    lastTab = id;
    setTab(id);
    listRef.current?.scrollTo({ top: 0 });
  };
  const chooseColor = (id: string) => {
    setColor(id);
    try {
      localStorage.setItem(STICKER_COLOR_KEY, id);
    } catch {
      // 저장하지 못해도 이번에는 그대로
    }
  };

  const now = pack?.colors.find((c) => c.id === color) ?? pack?.colors[0];
  const items = useMemo(() => (pack && now ? itemsOf(pack, tab, now, recent) : []), [pack, tab, now, recent]);
  const about = tab === FNS ? "누르면 일을 하는 스티커 — 고른 뒤 모을 곳을 감싸세요" : tab === RECENT ? "최근에 붙인 스티커" : tab === PICTURES ? "투명 배경 수채화 그림" : pack?.categories.find((c) => c.id === tab)?.about;
  const tabs = pack ? [...(onFn ? [{ id: FNS, name: "기능" }] : []), ...(recent.length ? [{ id: RECENT, name: "최근" }] : []), ...pack.categories, { id: PICTURES, name: "수채화" }] : [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal sticker-picker" role="dialog" aria-label="스티커" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>스티커</strong>
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="sp-tabs" role="tablist" aria-label="스티커 갈래">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => chooseTab(t.id)}>
              {t.id === RECENT && <Clock3 size={15} />}
              {t.id === FNS && <Zap size={15} />}
              {t.name}
            </button>
          ))}
        </div>
        <div className="sp-colors">
          <small>{about}</small>
          {pack && tab !== PICTURES && tab !== RECENT && tab !== FNS && (
            <div role="radiogroup" aria-label="스티커 색">
              {pack.colors.map((c) => (
                <button key={c.id} role="radio" aria-checked={c.id === now?.id} aria-label={c.name} title={c.name} onClick={() => chooseColor(c.id)}>
                  <i style={{ background: `linear-gradient(135deg, ${c.p} 0 48%, ${c.a} 52% 100%)` }} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className={`sp-list${tab === FNS ? " fns" : ""}`} ref={listRef}>
          {tab === FNS &&
            FN_KINDS.map((m) => (
              <button key={m.kind} className="sp-fn" data-fn-pick={m.kind} onClick={() => onFn?.(m.kind)}>
                <img src={fnIcon(m.kind)} alt="" draggable={false} />
                <span>
                  <strong>{m.name}</strong>
                  <small>{m.about}</small>
                </span>
              </button>
            ))}
          {items.map((it) => (
            <button key={`${it.ref.id}:${it.ref.color ?? ""}`} aria-label={it.name} title={it.name} data-sticker={it.ref.id} onClick={() => onPick(it.ref)}>
              <img src={it.url} alt="" draggable={false} loading="lazy" />
            </button>
          ))}
          {!pack && tab !== FNS && <p className="sp-wait">{failed ? "스티커를 불러오지 못했습니다. 창을 닫고 다시 열어 주세요." : "스티커를 불러오는 중…"}</p>}
        </div>
        <footer className="sp-foot">
          <button onClick={onOwnImage}>
            <ImagePlus size={18} /> 내 그림 파일로…
          </button>
        </footer>
      </section>
    </div>
  );
}

interface Item {
  ref: PackRef;
  name: string;
  url: string;
}

function itemsOf(pack: StickerPack, tab: string, color: PackColor, recent: PackRef[]): Item[] {
  const picture = (id: string): Item | null => {
    const p = pack.pictures.find((x) => x.id === id);
    const url = p && pictureUrl(p.id);
    return p && url ? { ref: { id: p.id }, name: p.name, url } : null;
  };
  const design = (id: string, c: PackColor): Item | null => {
    const d = pack.designs.find((x) => x.id === id);
    return d ? { ref: { id: d.id, color: c.id }, name: `${d.name} (${c.name})`, url: svgUrl(packSvg(d, c)) } : null;
  };
  const list =
    tab === RECENT
      ? recent.map((r) => (r.color ? design(r.id, pack.colors.find((c) => c.id === r.color) ?? color) : picture(r.id)))
      : tab === PICTURES
        ? pack.pictures.map((p) => picture(p.id))
        : pack.designs.filter((d) => d.id.startsWith(`${tab}/`)).map((d) => design(d.id, color));
  return list.filter((x): x is Item => !!x);
}
