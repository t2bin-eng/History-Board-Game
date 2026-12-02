import { FileText, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { closeTab, pruneTabs, saveTabs, useDocTabs } from "../lib/docTabs";
import { getDoc, onDocChange } from "../store/docStore";
import { isTrashed } from "../store/folders";
import { useLibraryView } from "../store/library";

interface Props {
  /** 지금 보고 있는 문서 */
  currentId: string;
  /** 지금 문서 제목 (이름을 바꾸면 바로) */
  currentTitle: string;
  /** 다른 문서로 (지금 문서는 저장하고 닫는다) */
  onSwitch: (docId: string) => void;
  /** 탭이 남지 않으면 홈으로 */
  onHome: () => void;
}

// 문서 탭 (v0.67, SPEC 6장 "문서 탭"): 편집 화면 맨 위에 열어 둔 문서들. 누르면 그 문서로, ×로 닫기, +는 홈(다른 문서 열기).
// 탭이 둘 이상일 때만 보인다 (문서 하나면 자리를 차지하지 않게)
export function DocTabs({ currentId, currentTitle, onSwitch, onHome }: Props) {
  const tabs = useDocTabs();
  const library = useLibraryView();
  const [titles, setTitles] = useState<Record<string, string | null>>({});
  const stripRef = useRef<HTMLDivElement>(null);

  // 제목 읽기 (없는 문서는 null → 탭에서 뺀다). 다른 기기·홈에서 이름을 바꾸면 다시
  useEffect(() => {
    let alive = true;
    const load = () =>
      Promise.all(tabs.map(async (id) => [id, id === currentId ? currentTitle : ((await getDoc(id).catch(() => undefined))?.title ?? null)] as const)).then(
        (pairs) => alive && setTitles(Object.fromEntries(pairs)),
      );
    void load();
    // 다른 기기에서 받았거나 지웠을 때만 (이 문서의 획 저장마다 다시 읽지 않게 — 지금 문서 제목은 currentTitle)
    const off = onDocChange((_id, kind) => (kind === "remote" || kind === "deleted") && void load());
    return () => {
      alive = false;
      off();
    };
  }, [tabs, currentId, currentTitle]);

  // 지운 문서·휴지통 문서의 탭은 뺀다 (지금 문서는 그대로)
  useEffect(() => {
    if (!library) return;
    const next = pruneTabs(tabs, (id) => id === currentId || (titles[id] !== null && !isTrashed(library.lib, id)));
    if (next !== tabs) saveTabs(next);
  }, [tabs, titles, library, currentId]);

  // 지금 탭이 보이게 (탭이 많아 옆으로 넘칠 때)
  useEffect(() => {
    stripRef.current?.querySelector<HTMLElement>(".doc-tab.current")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [currentId, tabs.length]);

  if (tabs.length < 2) return null;

  const close = (id: string) => {
    const r = closeTab(tabs, id, currentId);
    saveTabs(r.tabs);
    if (r.next === null) onHome();
    else if (r.next !== currentId) onSwitch(r.next);
  };

  return (
    <div className="doc-tabs" role="tablist" aria-label="열어 둔 문서" data-no-gesture ref={stripRef}>
      {tabs.map((id) => {
        const current = id === currentId;
        const title = (current ? currentTitle : titles[id]) ?? "";
        return (
          <div key={id} className={`doc-tab${current ? " current" : ""}`} title={title}>
            <button
              role="tab"
              aria-selected={current}
              className="doc-tab-main"
              onClick={() => !current && onSwitch(id)}
            >
              <FileText size={14} aria-hidden="true" />
              <span className="doc-tab-title">{title || "…"}</span>
            </button>
            <button className="doc-tab-close" aria-label={`${title} 탭 닫기`} title="탭 닫기" onClick={() => close(id)}>
              <X size={14} />
            </button>
          </div>
        );
      })}
      <button className="doc-tab-add" aria-label="다른 문서 열기" title="다른 문서 열기 (문서 목록)" onClick={onHome}>
        <Plus size={16} />
      </button>
    </div>
  );
}
