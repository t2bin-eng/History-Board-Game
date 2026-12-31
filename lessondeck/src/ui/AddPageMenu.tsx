import { ClipboardPaste, Film, FolderOpen, Globe, Image, ScanLine } from "lucide-react";
import { TEMPLATES } from "../doc/templates";
import { TemplateIcon } from "./TemplatePicker";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BlankBackground } from "../doc/types";

interface Props {
  left: number;
  top: number;
  onBlank: (background: BlankBackground) => void;
  /** 파일 고르기: 무엇이든(v0.82) · 사진 · 문서 스캔 (카메라, v0.70) */
  onFile: (kind: "any" | "image" | "scan") => void;
  /** 동영상 넣기 창 (파일·인터넷 링크, v0.82) */
  onVideo: () => void;
  /** 링크로 페이지 추가 (유튜브 링크도). 잘못된 링크면 안내 문구를 돌려준다 */
  onLink: (text: string) => string | null;
  /** 복사한 페이지가 있으면: 이 자리에 붙여넣기 */
  paste?: { label: string; run: () => void };
  onClose: () => void;
}

// 페이지 추가 메뉴 (v0.82에서 정리): 빈 페이지 템플릿 · 파일(모든 형식) · 사진 · 문서 스캔 · 동영상(파일·링크) · 웹 주소
export function AddPageMenu({ left, top, onBlank, onFile, onVideo, onLink, paste, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // 메뉴를 연 바로 그 탭이 닫기로 처리되지 않도록 다음 틱에 등록한다
    const t = setTimeout(() => window.addEventListener("pointerdown", onDown, true));
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const submitUrl = (e: FormEvent) => {
    e.preventDefault();
    setUrlError(onLink(url));
  };

  // 화면 밖으로 넘치지 않게 (상단 오른쪽 버튼에서 열 때 등)
  const maxTop = window.innerHeight - (linkOpen ? 520 : 460) - (paste ? 50 : 0);
  const maxLeft = window.innerWidth - 276;
  return (
    <div
      ref={ref}
      className="add-menu"
      role="menu"
      style={{ left: Math.max(8, Math.min(left, maxLeft)), top: Math.max(8, Math.min(top, maxTop)) }}
      data-no-gesture
    >
      <div className="ts-title">페이지 추가</div>
      {paste && (
        <button role="menuitem" className="add-paste" onClick={paste.run}>
          <ClipboardPaste size={20} /> {paste.label}
        </button>
      )}
      {/* 빈 페이지 템플릿 (v0.45): 백지 · 줄 · 모눈 · 점 · 코넬 */}
      <div className="add-templates" role="group" aria-label="빈 페이지">
        {TEMPLATES.map((t) => (
          <button key={t.id} role="menuitem" aria-label={t.label} title={t.label} onClick={() => onBlank(t.id)}>
            <TemplateIcon background={t.id} />
            <span>{t.short}</span>
          </button>
        ))}
      </div>
      <button role="menuitem" onClick={() => onFile("any")}>
        <FolderOpen size={20} /> 파일…
        <small>PDF·한글·PPT·워드·엑셀·HTML 등</small>
      </button>
      <button role="menuitem" onClick={() => onFile("image")}>
        <Image size={20} /> 사진…
        <small>여러 장 · HEIC·TIFF</small>
      </button>
      <button role="menuitem" onClick={() => onFile("scan")}>
        <ScanLine size={20} /> 문서 스캔…
        <small>카메라로 찍어 반듯하게</small>
      </button>
      <button role="menuitem" onClick={onVideo}>
        <Film size={20} /> 동영상…
        <small>파일 · 유튜브 등 링크</small>
      </button>
      <button
        role="menuitem"
        aria-expanded={linkOpen}
        onClick={() => {
          setLinkOpen((v) => !v);
          setUrlError(null);
        }}
      >
        <Globe size={20} /> 웹 주소…
        <small>인터넷 필요</small>
      </button>
      {linkOpen && (
        <form className="add-menu-url" onSubmit={submitUrl}>
          {/* type="url"은 https:// 없는 주소를 막으므로 text로 받고 normalizeUrl로 정리한다 */}
          <input
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            placeholder="예: quiz.vercel.app"
            value={url}
            aria-invalid={!!urlError}
            onChange={(e) => {
              setUrl(e.target.value);
              setUrlError(null);
            }}
          />
          <button type="submit">추가</button>
          {urlError && <span className="add-menu-error">{urlError}</span>}
        </form>
      )}
    </div>
  );
}
