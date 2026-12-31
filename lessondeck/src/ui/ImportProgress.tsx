import { useSyncExternalStore } from "react";
import type { ImportProgress as Progress } from "../doc/insertFiles";

// 파일을 넣는 동안의 진행 창 (v0.82). 쪽마다 바뀌므로 편집 화면 전체를 다시 그리지 않게 따로 구독한다

let now: Progress | null = null;
let cancel: (() => void) | null = null;
const listeners = new Set<() => void>();

export function showImport(p: Progress | null, onCancel?: () => void): void {
  now = p;
  if (onCancel) cancel = onCancel;
  if (!p) cancel = null;
  listeners.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};

export function ImportProgress() {
  const p = useSyncExternalStore(subscribe, () => now);
  if (!p) return null;
  const known = !!p.total;
  const rate = known ? Math.min(1, (p.done ?? 0) / p.total!) : 0;
  return (
    <div className="modal-backdrop import-progress" data-no-gesture>
      <section className="modal" role="dialog" aria-label="파일 넣기">
        <strong className="ip-name">{p.name}</strong>
        <p className="ip-what" role="status">
          {p.files > 1 && `파일 ${p.file}/${p.files} · `}
          {p.what}
          {known && ` ${Math.min(p.total!, (p.done ?? 0) + 1)}/${p.total}쪽`}
        </p>
        <div className={`ip-bar${known ? "" : " busy"}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={known ? Math.round(rate * 100) : undefined}>
          <i style={known ? { width: `${rate * 100}%` } : undefined} />
        </div>
        <button className="btn ip-cancel" onClick={() => cancel?.()}>
          취소
        </button>
      </section>
    </div>
  );
}
