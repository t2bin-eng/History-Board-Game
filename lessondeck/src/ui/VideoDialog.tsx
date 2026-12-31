import { ClipboardPaste, FilePlus2, Film, FolderOpen, Globe, Image, Maximize2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { VIDEO_SITE_NAMES, videoLink, type VideoLink } from "../doc/videoLink";
import { readSystemClipboard } from "../lib/systemClipboard";
import { formatDuration } from "../doc/media";

// 동영상 넣기 창 (v0.82, SPEC 6장 "동영상 넣기"): 넣는 곳(팝업 아이콘·큰 그림·새 페이지) → 기기의 파일이나 인터넷 링크

export type VideoPlace = "popup" | "big" | "page";
const PLACE_KEY = "lessondeck.videoPlace";

const PLACES: { id: VideoPlace; name: string; about: string }[] = [
  { id: "popup", name: "팝업 아이콘", about: "작은 아이콘 · 누르면 크게 재생" },
  { id: "big", name: "큰 그림", about: "장면 그림 · 누르면 크게 재생" },
  { id: "page", name: "새 페이지", about: "영상이 페이지 한 장" },
];

function savedPlace(): VideoPlace {
  try {
    const v = localStorage.getItem(PLACE_KEY);
    return v === "big" || v === "page" ? v : "popup";
  } catch {
    return "popup";
  }
}

interface Props {
  /** 페이지 추가 메뉴에서 열었으면 새 페이지부터 */
  start?: VideoPlace;
  onFile: (place: VideoPlace) => void;
  onLink: (link: VideoLink, place: VideoPlace) => void;
  onClose: () => void;
}

export function VideoDialog({ start, onFile, onLink, onClose }: Props) {
  const [place, setPlace] = useState<VideoPlace>(() => start ?? savedPlace());
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const link = useMemo(() => videoLink(text), [text]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const choose = (id: VideoPlace) => {
    setPlace(id);
    try {
      localStorage.setItem(PLACE_KEY, id);
    } catch {
      // 저장하지 못해도 이번에는 그대로
    }
  };
  const paste = async () => {
    const got = await readSystemClipboard();
    if (got.kind === "text") {
      setText(got.text.trim());
      setError(null);
    } else setError(got.kind === "denied" ? got.message : "복사한 링크가 없습니다. 영상의 공유 → 링크 복사를 먼저 눌러 주세요.");
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <section className="modal video-dialog" role="dialog" aria-label="동영상 넣기" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <strong>
            <Film size={18} /> 동영상 넣기
          </strong>
          <button className="pp-icon" aria-label="닫기" onClick={onClose}>
            <X size={18} />
          </button>
        </header>

        <div className="vd-places" role="radiogroup" aria-label="넣는 곳">
          {PLACES.map((p) => (
            <button key={p.id} role="radio" aria-checked={place === p.id} onClick={() => choose(p.id)}>
              <span className={`vd-art ${p.id}`} aria-hidden="true">
                <i>{p.id === "popup" ? <Maximize2 size={12} /> : p.id === "page" ? <FilePlus2 size={18} /> : <Image size={16} />}</i>
              </span>
              <b>{p.name}</b>
              <small>{p.about}</small>
            </button>
          ))}
        </div>

        <h3 className="vd-title">인터넷 영상</h3>
        <form
          className="vd-link"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (link) onLink(link, place);
            else setError("링크를 확인해 주세요 (예: youtu.be/… , vimeo.com/…)");
          }}
        >
          <input
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="유튜브 등 영상 링크 붙여넣기"
            aria-label="영상 링크"
            aria-invalid={!!error}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
          />
          <button type="button" className="vd-paste" onClick={() => void paste()} aria-label="복사한 링크 붙여넣기" title="복사한 링크 붙여넣기">
            <ClipboardPaste size={19} />
          </button>
          <button type="submit" className="btn primary" disabled={!text.trim()}>
            넣기
          </button>
        </form>
        {error ? (
          <p className="link-error">{error}</p>
        ) : link && text.trim() ? (
          <p className={`vd-found${link.site === "page" ? " unsure" : ""}`}>
            <Globe size={15} /> {found(link)}
          </p>
        ) : (
          <p className="vd-note">유튜브 · 비메오 · 네이버TV · TED · 데일리모션 · 틱톡 · 구글 드라이브 · 영상 파일 주소. 수업할 때 인터넷이 필요합니다.</p>
        )}

        <h3 className="vd-title">기기에 있는 파일</h3>
        <button className="vd-file" onClick={() => onFile(place)}>
          <FolderOpen size={22} />
          <span>
            <b>파일 고르기</b>
            <small>동영상(MP4·MOV·WebM…) · 소리(MP3·M4A·WAV…) · 여러 개 · 인터넷 없이 재생</small>
          </span>
        </button>
      </section>
    </div>
  );
}

function found(link: VideoLink): string {
  if (link.site === "page") return "아는 영상 사이트가 아니어서 그 웹 페이지를 그대로 띄웁니다";
  const start = link.youtube?.start ? ` · ${formatDuration(link.youtube.start)}부터` : "";
  if (link.site === "youtube" && !link.id) return `유튜브 재생목록${start}`;
  return `${link.audio ? "소리 파일 주소" : VIDEO_SITE_NAMES[link.site]}${link.site === "file" ? "" : " 영상"}${link.vertical ? " (세로)" : ""}${start}`;
}
