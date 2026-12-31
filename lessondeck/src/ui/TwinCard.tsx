import { CopyPlus, Trash2, Unlink, X } from "lucide-react";
import { useRef } from "react";
import { createPortal } from "react-dom";
import type { TwinSpot } from "../doc/twins";
import { TwinGlyph } from "../view/TwinLayer";
import { useCard } from "./useCard";

// 필기 분신 표시의 작은 창 (v1.9, SPEC 6장): 있는 쪽들로 가기 · 다른 쪽에도 두기 · 여기만 따로 · 여기만 지우기

interface Props {
  spot: TwinSpot;
  /** 있는 자리들과 쪽 이름 */
  spots: { spot: TwinSpot; label: string }[];
  onGo: (spot: TwinSpot) => void;
  onMore: () => void;
  onRelease: () => void;
  onRemove: () => void;
  onClose: () => void;
}

export function TwinCard({ spot, spots, onGo, onMore, onRelease, onRemove, onClose }: Props) {
  const ref = useRef<HTMLElement>(null);
  const place = useCard(ref, `.page.current [data-twin="${CSS.escape(spot.at)}"]`, onClose);
  return createPortal(
    <section ref={ref} className="fn-card twin-card" role="dialog" aria-label="필기 분신" style={place} data-no-gesture>
      <header>
        <span className="twin-badge">
          <TwinGlyph px={20} />
        </span>
        <div>
          <strong>필기 분신</strong>
          <small>{spots.length}곳 · 한 곳을 고치면 모두 고쳐짐</small>
        </div>
        <button className="pp-icon" aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <div className="fn-chips twin-spots" role="group" aria-label="있는 쪽">
        {spots.map(({ spot: s, label }) => (
          <button key={`${s.pageId}:${s.at}`} aria-current={s.at === spot.at && s.pageId === spot.pageId ? "true" : undefined} onClick={() => onGo(s)}>
            {label}
          </button>
        ))}
      </div>
      <div className="fn-actions">
        <button className="primary" onClick={onMore}>
          <CopyPlus size={16} />
          다른 쪽에도
        </button>
        <button title="필기는 그대로 두고 여기만 따로 고치게" onClick={onRelease}>
          <Unlink size={16} />
          여기만 따로
        </button>
        <button className="danger" title="다른 쪽의 분신은 그대로" onClick={onRemove}>
          <Trash2 size={16} />
          여기만 지우기
        </button>
      </div>
    </section>,
    document.body,
  );
}
