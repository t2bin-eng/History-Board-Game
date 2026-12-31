import { useMemo, useRef } from "react";
import { twinArea, twinPlaces, type TwinSpot } from "../doc/twins";
import type { PageSize } from "../ink/geometry";
import type { Stroke } from "../ink/types";
import { palmActive, pointerKind } from "../lib/inputState";

// 필기 분신 (v1.9, SPEC 6장): 분신의 둘레를 옅은 점선으로, 오른쪽 위에 작은 표시. 누르면 작은 창

interface Props {
  size: PageSize;
  /** 이 쪽에서 지금 보이는 필기 */
  strokes: Stroke[];
  live: ReadonlyMap<string, readonly TwinSpot[]>;
  interactive: boolean;
  /** 바뀔 때마다 표시를 한 번 반짝인다 */
  pulse: number;
  onCard: (at: string) => void;
}

const UNIT = 1000;
const pct = (v: number) => `${v * 100}%`;

export function TwinLayer({ size, strokes, live, interactive, pulse, onCard }: Props) {
  const list = useMemo(() => {
    const unit = { width: UNIT, height: (UNIT * size.height) / size.width };
    return [...twinPlaces(strokes).values()].flatMap((p) => {
      const n = live.get(p.g)?.length ?? 0;
      const a = n > 1 ? twinArea(p.strokes, unit) : null;
      return a ? [{ at: p.at, n, a }] : [];
    });
  }, [strokes, live, size.width, size.height]);
  const palm = useRef(false);
  if (!list.length) return null;
  const px = Math.min(34, Math.max(26, size.width * 0.032));
  return (
    <div className={`twin-layer${interactive ? " interactive" : ""}`}>
      {list.map(({ at, n, a }) => {
        const [x0, y0, x1, y1] = [Math.max(0.002, a.x0), Math.max(0.002, a.y0), Math.min(0.998, a.x1), Math.min(0.998, a.y1)];
        // 표시는 오른쪽 위 바깥, 위에 자리가 없으면 안쪽
        const top = y0 * size.height - px * 0.72;
        return (
          <div key={at}>
            <span className="twin-area" style={{ left: pct(x0), top: pct(y0), width: pct(x1 - x0), height: pct(y1 - y0) }} />
            <button
              key={pulse}
              type="button"
              className={`twin-mark${pulse ? " pulse" : ""}`}
              style={{ left: Math.min(size.width - px * 1.5, Math.max(0, x1 * size.width - px * 1.15)), top: Math.max(0, top), height: px, fontSize: px * 0.46 }}
              tabIndex={interactive ? 0 : -1}
              data-twin={at}
              data-no-gesture={interactive ? true : undefined}
              aria-label={`필기 분신, ${n}곳에 있음`}
              title={`같은 필기가 ${n}곳에`}
              onPointerDown={(e) => {
                // 쓰는 손의 손바닥이 닿은 것은 누름이 아니다
                palm.current = pointerKind(e.nativeEvent) === "touch" && palmActive();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (!palm.current) onCard(at);
                palm.current = false;
              }}
            >
              <TwinGlyph px={px * 0.56} />
              {n}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** 겹친 두 쪽 사이로 같은 물결 */
export function TwinGlyph({ px }: { px: number }) {
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="13" height="13" rx="3" />
      <path d="M20.500 8.500v9a3 3 0 0 1-3 3h-9" />
      <path d="M6.300 9.800c1.100-1.500 2.100 1.300 3.300 0s2.100 1.200 3.200-.2" />
    </svg>
  );
}
