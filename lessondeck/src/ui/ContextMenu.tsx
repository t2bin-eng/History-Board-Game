import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { menuView, type MenuGroups, type MenuItem, type MenuRow } from "./menuModel";

export type { MenuGroups, MenuItem, MenuRow } from "./menuModel";

interface Props {
  /** 화면 좌표: 이 점의 오른쪽 아래에 연다 (화면 밖으로 나가면 안쪽으로) */
  x: number;
  y: number;
  title?: string;
  /** 맨 위 한 줄 단추 (v0.79): 자주 쓰는 동작을 그림 + 짧은 이름으로 나란히 */
  quick?: MenuRow;
  groups: MenuGroups;
  onClose: () => void;
}

// 길게 누르기·더보기 버튼으로 여는 메뉴
// v0.79: 길어진 메뉴를 묶음으로 — `children`이 있는 줄을 누르면 같은 창 안에서 하위 메뉴로 넘어간다 (화면 옆으로 펼치지 않음: 태블릿에서
// 손으로 따라가기 어렵다). 맨 위 "‹ 이름"을 누르면 돌아온다
export function ContextMenu({ x, y, title, quick, groups, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  /** 열린 하위 메뉴의 이름 (항목은 그릴 때마다 새로 만들어지므로 이름으로 찾는다) */
  const [open, setOpen] = useState<string | null>(null);
  // 메뉴를 연 손가락을 떼는 순간 생기는 click은 버린다. 메뉴 안을 새로 눌러야 항목이 동작한다
  const armed = useRef(false);
  const rows = groups.length && groups.flat().filter(Boolean).length;

  useLayoutEffect(() => {
    const el = ref.current!;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const margin = 8;
    const left = Math.max(margin, Math.min(x, window.innerWidth - w - margin));
    setPos((p) => {
      // 하위 메뉴로 넘어가도 창은 제자리 (넘칠 때만 위로). 처음에는 아래 공간이 모자라면 누른 점 위로
      if (p.ready) return { left, top: Math.max(margin, Math.min(p.top, window.innerHeight - h - margin)), ready: true };
      const low = window.innerHeight - h - margin;
      // 위에도 다 들어가지 않으면 누른 점 가까이, 화면 맨 아래에 맞춰
      return { left, top: y <= low ? y : y - h >= margin ? y - h : Math.max(margin, low), ready: true };
    });
    // rows: 연 뒤에 줄이 더해질 때 (쪽의 영어 낱말, v1.12)
  }, [x, y, open, rows]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (open) setOpen(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, open]);

  const view = menuView(quick, groups, open);
  /** 메뉴를 연 손가락의 click이 아닌지 — 키보드(Enter)로 고른 경우는 detail이 0 */
  const real = (e: React.MouseEvent) => armed.current || e.detail === 0;
  const pick = (e: React.MouseEvent, item: MenuItem) => {
    if (!real(e)) return;
    if (item.children) {
      setOpen(item.label);
      return;
    }
    onClose();
    item.onSelect?.();
  };

  return (
    <div
      className="ctx-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        // 손가락·펜으로 길게 누르면 브라우저가 메뉴가 열린 뒤에 contextmenu를 한 번 더 보낸다 → 무시.
        // 마우스로 바깥을 오른쪽 클릭했을 때만 닫는다
        const type = (e.nativeEvent as PointerEvent).pointerType || "mouse";
        if (type === "mouse" && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`ctx-menu${pos.ready ? " ready" : ""}`}
        role="menu"
        aria-label={view.sub ?? title ?? "메뉴"}
        style={{ left: pos.left, top: pos.top }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={() => (armed.current = true)}
      >
        {view.sub ? (
          <button className="ctx-back" aria-label={`${view.sub} — 앞 메뉴로`} onClick={(e) => real(e) && setOpen(null)}>
            <ChevronLeft size={18} />
            {view.sub}
          </button>
        ) : (
          title && <div className="ctx-title">{title}</div>
        )}
        {view.quick.length > 0 && (
          <div className="ctx-quick">
            {view.quick.map((item) => (
              <button key={item.label} role="menuitem" title={item.hint ? `${item.label} (${item.hint})` : item.label} aria-label={item.label} disabled={item.disabled} onClick={(e) => pick(e, item)}>
                {item.icon}
                <span>{item.short ?? item.label}</span>
              </button>
            ))}
          </div>
        )}
        {view.groups.map((group, gi) => (
          <div key={gi} className="ctx-group">
            {group.map((item) => (
              <button key={item.label} role="menuitem" aria-haspopup={item.children ? "menu" : undefined} className={item.danger ? "danger" : undefined} disabled={item.disabled} onClick={(e) => pick(e, item)}>
                <span className="ctx-icon">{item.icon}</span>
                <span className="ctx-label">
                  {item.label}
                  {item.note && <small>{item.note}</small>}
                </span>
                {item.checked != null && <span className="ctx-check">{item.checked && <Check size={16} />}</span>}
                {item.hint && <kbd>{item.hint}</kbd>}
                {item.children && <ChevronRight className="ctx-more" size={16} />}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
