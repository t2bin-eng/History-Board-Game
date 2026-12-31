import type { MouseEvent, ReactNode } from "react";

export function IconButton({
  label,
  active,
  disabled,
  onClick,
  keepsPick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
  /** 눌러도 올가미로 고른 필기를 놓지 않는다 */
  keepsPick?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`icon-btn${active ? " active" : ""}`}
      aria-label={label}
      aria-pressed={active}
      title={label}
      disabled={disabled}
      onClick={onClick}
      data-keeps-pick={keepsPick || undefined}
    >
      {children}
    </button>
  );
}
