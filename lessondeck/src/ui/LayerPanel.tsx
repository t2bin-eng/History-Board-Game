import { Eye, EyeOff, FileDown, KeyRound, Tv, X } from "lucide-react";
import { useEffect } from "react";
import { ANSWER_LAYER, hidesLayer, LAYER_IDS, layerInfo, LAYERS, type LayerId, type LayerMask } from "../doc/layers";
import { canOpenClass, type ClassState } from "../class/classLink";
import { onBackPress } from "../lib/nativeShell";
import { isNativeApp } from "../lib/platform";
import { useFloatingDrag } from "../view/useFloatingDrag";

// 필기 레이어 창 (v1.6, SPEC 6장 "필기 레이어"·"교실 화면"): 쓸 레이어 고르기, 내 화면·교실 화면에 보일 레이어, 고른 것 옮기기.
// 창을 띄운 채로 필기하므로 페이지를 가리지 않는 작은 창이다

interface Props {
  /** 지금 쓰는 레이어 */
  layer: LayerId;
  counts: Record<LayerId, number>;
  /** 내 화면에서 감춘 레이어 */
  hidden: LayerMask;
  /** 교실 화면에 보일 레이어 (문서에 저장) */
  classLayers: readonly LayerId[];
  /** 이 화면이 곧 교실 화면 (강의 모드 미러링): 눈 단추는 쓰지 않는다 */
  mirrored: boolean;
  only: boolean;
  /** 올가미·글상자·스티커로 고른 것 */
  picked: { what: string; layer: LayerId | null } | null;
  /** 이 쪽의 정답을 공개했는지 (정답이 없거나 늘 보이면 null) */
  answer: boolean | null;
  cls: ClassState;
  follow: boolean;
  blank: boolean;
  /** 학생용 PDF를 만들 수 있다 (레이어를 쓴 문서) */
  canPdf: boolean;
  onLayer: (id: LayerId) => void;
  onHide: (id: LayerId, hide: boolean) => void;
  onClass: (id: LayerId, show: boolean) => void;
  onOnly: (on: boolean) => void;
  onMove: (id: LayerId) => void;
  onAnswer: () => void;
  onClassScreen: () => void;
  onFollow: (on: boolean) => void;
  onBlank: (on: boolean) => void;
  onPdf: () => void;
  onClose: () => void;
}

/** 위에 있는 레이어부터 */
const TOP_DOWN = [...LAYERS].reverse();

export function LayerDot({ id, size = 22 }: { id: LayerId; size?: number }) {
  return (
    <span className="layer-dot" style={{ background: layerInfo(id).color, width: size, height: size, fontSize: Math.round(size * 0.6) }} aria-hidden="true">
      {id}
    </span>
  );
}

export function LayerPanel(p: Props) {
  const float = useFloatingDrag<HTMLElement>({ storageKey: "lessondeck.layerPos", canStart: (t) => !t.closest("button, label, input") });
  const { onClose } = p;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".ctx-menu, .modal-backdrop, .tool-settings")) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    const offBack = onBackPress(onClose);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      offBack();
    };
  }, [onClose]);

  const ready = canOpenClass(p.cls);
  return (
    <section
      ref={float.ref}
      className={`layer-panel${float.dragging ? " dragging" : ""}`}
      style={float.style}
      {...float.handlers}
      role="dialog"
      aria-label="필기 레이어"
      data-no-gesture
      data-keeps-pick
    >
      <header>
        <strong>필기 레이어</strong>
        <span className="lp-cols" aria-hidden="true">
          <span>나</span>
          <span>교실</span>
        </span>
        <button className="lp-close" aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <ul className="lp-rows">
        {TOP_DOWN.map((l) => {
          const hide = !p.mirrored && hidesLayer(p.hidden, l.id);
          const shown = p.classLayers.includes(l.id);
          return (
            <li key={l.id} className={`${p.layer === l.id ? "active" : ""}${hide ? " off" : ""}`}>
              <button className="lp-pick" aria-pressed={p.layer === l.id} title={`${l.name}에 쓰기 — ${l.hint}`} onClick={() => p.onLayer(l.id)}>
                <LayerDot id={l.id} />
                <span className="lp-name">{l.name}</span>
                {p.counts[l.id] > 0 && <span className="lp-count">{p.counts[l.id]}</span>}
              </button>
              <button
                className={`lp-eye${hide ? "" : " on"}`}
                aria-label={`${l.name} 내 화면에 보이기`}
                aria-pressed={!hide}
                title={p.mirrored ? "지금은 이 화면이 곧 교실 화면이라 교실 표시대로 보입니다" : hide ? "내 화면에 보이기" : "내 화면에서 감추기"}
                disabled={p.mirrored}
                onClick={() => p.onHide(l.id, !hide)}
              >
                {hide ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
              <button className={`lp-tv${shown ? " on" : ""}`} aria-label={`${l.name} 교실 화면에 보이기`} aria-pressed={shown} title={shown ? "교실 화면에서 감추기" : "교실 화면에 보이기"} onClick={() => p.onClass(l.id, !shown)}>
                <Tv size={18} />
              </button>
            </li>
          );
        })}
        <li className="base">
          <span className="lp-pick">
            <span className="layer-dot paper" aria-hidden="true" />
            <span className="lp-name">원본 (PDF·바탕)</span>
          </span>
        </li>
      </ul>
      {p.picked && (
        <div className="lp-move" role="group" aria-label="고른 것을 다른 레이어로">
          <span>{p.picked.what} →</span>
          {LAYER_IDS.map((id) => (
            <button key={id} aria-label={`${layerInfo(id).name}로 옮기기`} title={layerInfo(id).name} aria-pressed={p.picked!.layer === id} disabled={p.picked!.layer === id} onClick={() => p.onMove(id)}>
              <LayerDot id={id} size={26} />
            </button>
          ))}
        </div>
      )}
      <label className="lp-check">
        <input type="checkbox" checked={p.only} onChange={(e) => p.onOnly(e.target.checked)} />
        지우개·올가미는 지금 레이어만
      </label>
      <div className="lp-class">
        <button className={`lp-big${p.cls.on ? " on" : ""}`} aria-pressed={p.cls.on} disabled={!ready && !p.cls.on} onClick={p.onClassScreen}>
          <Tv size={18} /> {p.cls.on ? "교실 화면 끄기" : "교실 화면 띄우기"}
        </button>
        {p.answer !== null && (
          <button className={`lp-big answer${p.answer ? " on" : ""}`} aria-pressed={p.answer} onClick={p.onAnswer}>
            <KeyRound size={18} /> {p.answer ? "정답 가리기" : "정답 공개"}
          </button>
        )}
        {p.cls.on && (
          <>
            <label className="lp-check">
              <input type="checkbox" checked={p.follow} onChange={(e) => p.onFollow(e.target.checked)} />
              내가 확대한 곳을 따라가기
            </label>
            <label className="lp-check">
              <input type="checkbox" checked={p.blank} onChange={(e) => p.onBlank(e.target.checked)} />
              교실 화면 잠깐 가리기
            </label>
          </>
        )}
        <p className="lp-note">{noteOf(p, ready)}</p>
        {p.canPdf && (
          <button className="lp-big" onClick={p.onPdf}>
            <FileDown size={18} /> 학생용 PDF
          </button>
        )}
      </div>
    </section>
  );
}

function noteOf(p: Props, ready: boolean): string {
  const names = p.classLayers.map((id) => layerInfo(id).name).join(" · ") || "원본만";
  if (p.cls.on) return `교실: ${names}${p.answer ? ` + 이 쪽 ${layerInfo(ANSWER_LAYER).name}` : ""}`;
  if (p.mirrored) return `이 화면이 교실 화면입니다: ${names}`;
  if (!ready) return "HDMI나 스마트 뷰로 TV를 이으면 켤 수 있습니다. 그냥 비출 때는 강의 모드에서 교실 표시를 켠 레이어만 보입니다.";
  return isNativeApp ? `${p.cls.display}에 ${names}만 보입니다` : `새 창에 ${names}만 보입니다`;
}
