import { normalizeUrl } from "./html";
import { parseTime, parseYouTube, youtubeEmbedUrl, youtubeWatchUrl, type YouTubeRef } from "./youtube";

// 인터넷에 있는 영상 링크 (v0.82, SPEC 5장 "인터넷에 있는 영상" · "동영상 스티커").
// 문서에는 원래 주소만 적고, 띄울 때마다 여기서 어떻게 재생할지 정한다 — 사이트가 늘거나 바뀌어도 문서는 그대로다.

export type VideoSite = "youtube" | "vimeo" | "dailymotion" | "navertv" | "ted" | "tiktok" | "gdrive" | "file" | "page";

export interface VideoLink {
  site: VideoSite;
  /** 문서에 적는 원래 주소 (유튜브는 watch 주소로 정리) */
  url: string;
  /** iframe으로 띄울 주소. 파일 주소면 없음 */
  embed?: string;
  /** 그 사이트의 영상 번호 */
  id?: string;
  youtube?: YouTubeRef;
  /** 세로 영상 (쇼츠·틱톡) */
  vertical?: boolean;
  /** 소리만 있는 파일 */
  audio?: boolean;
}

export const VIDEO_SITE_NAMES: Record<VideoSite, string> = {
  youtube: "유튜브",
  vimeo: "비메오",
  dailymotion: "데일리모션",
  navertv: "네이버TV",
  ted: "TED",
  tiktok: "틱톡",
  gdrive: "구글 드라이브",
  file: "영상 파일 주소",
  page: "웹 페이지",
};

const VIDEO_FILE = /\.(?:mp4|m4v|mov|webm|ogv|m3u8)$/i;
const AUDIO_FILE = /\.(?:mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;

/** 주소가 영상·소리 파일이면 그 종류 (물음표 뒤는 보지 않는다) */
export function directMedia(url: string): "video" | "audio" | null {
  try {
    const path = decodeURIComponent(new URL(url).pathname);
    return VIDEO_FILE.test(path) ? "video" : AUDIO_FILE.test(path) ? "audio" : null;
  } catch {
    return null;
  }
}

/** 아는 영상 사이트면 삽입용 주소까지. 모르는 주소면 null */
export function knownVideo(input: string, origin = "https://localhost"): VideoLink | null {
  const url = normalizeUrl(input);
  if (!url) return null;
  const yt = parseYouTube(url);
  if (yt) return { site: "youtube", url: youtubeWatchUrl(yt), embed: youtubeEmbedUrl(yt, origin), id: yt.videoId, youtube: yt, vertical: /\/shorts\//.test(url) || undefined };

  const media = directMedia(url);
  if (media) return { site: "file", url, ...(media === "audio" ? { audio: true } : {}) };

  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^(?:www|m)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    // vimeo.com/123 · /123/해시(일부 공개) · /channels/이름/123 · /groups/이름/videos/123 · player.vimeo.com/video/123?h=해시
    const at = parts.findIndex((p) => /^\d{6,}$/.test(p));
    if (at < 0) return null;
    const hash = u.searchParams.get("h") ?? (/^[\da-f]{8,}$/i.test(parts[at + 1] ?? "") ? parts[at + 1] : null);
    const start = parseTime(u.hash.match(/^#t=([\dhms]+)/)?.[1] ?? null);
    const q = new URLSearchParams({ dnt: "1", ...(hash ? { h: hash } : {}) });
    return { site: "vimeo", url, id: parts[at], embed: `https://player.vimeo.com/video/${parts[at]}?${q}${start ? `#t=${start}s` : ""}` };
  }
  if (host === "dailymotion.com" || host === "dai.ly" || host === "geo.dailymotion.com") {
    const at = parts.lastIndexOf("video");
    const id = host === "dai.ly" ? parts[0] : (u.searchParams.get("video") ?? (at >= 0 ? parts[at + 1] : undefined));
    // 예전 주소는 번호 뒤에 제목이 붙는다 (x7tgad0_제목)
    const clean = id?.match(/^[a-z\d]+/i)?.[0];
    return clean ? { site: "dailymotion", url, id: clean, embed: `https://geo.dailymotion.com/player.html?video=${clean}` } : null;
  }
  if (host === "tv.naver.com") {
    const id = (parts[0] === "v" || parts[0] === "embed" || parts[0] === "h") && /^\d+$/.test(parts[1] ?? "") ? parts[1] : null;
    return id ? { site: "navertv", url, id, embed: `https://tv.naver.com/embed/${id}` } : null;
  }
  if (host === "ted.com" || host === "embed.ted.com") {
    const slug = parts[0] === "talks" ? parts.at(-1) : undefined;
    if (!slug || slug === "talks") return null;
    const lang = u.searchParams.get("language") ?? (parts[1] === "lang" ? parts[2] : null);
    return { site: "ted", url, id: slug, embed: `https://embed.ted.com/talks/${lang && /^[a-z-]+$/i.test(lang) ? `lang/${lang}/` : ""}${slug}` };
  }
  if (host === "tiktok.com") {
    const id = u.pathname.match(/\/(?:video|v1)\/(\d{6,})/)?.[1];
    return id ? { site: "tiktok", url, id, vertical: true, embed: `https://www.tiktok.com/player/v1/${id}` } : null;
  }
  if (host === "drive.google.com") {
    const id = u.pathname.match(/^\/file\/d\/([\w-]+)/)?.[1] ?? (u.pathname === "/open" ? u.searchParams.get("id") : null);
    return id ? { site: "gdrive", url, id, embed: `https://drive.google.com/file/d/${id}/preview` } : null;
  }
  return null;
}

/** 동영상 넣기 창에 적은 링크: 모르는 주소도 그 웹 페이지를 그대로 띄운다. 주소가 아니면 null */
export function videoLink(input: string, origin?: string): VideoLink | null {
  const known = knownVideo(input, origin);
  if (known) return known;
  const url = normalizeUrl(input);
  return url ? { site: "page", url, embed: url } : null;
}

/** 스티커를 눌러 크게 볼 때: 바로 재생을 시작하게 (사이트가 막으면 재생 단추를 한 번 더 누른다) */
export function autoplayUrl(link: VideoLink): string | undefined {
  if (!link.embed || !["youtube", "vimeo", "dailymotion", "navertv", "tiktok"].includes(link.site)) return link.embed;
  const [base, hash] = link.embed.split("#");
  const key = link.site === "navertv" ? "autoPlay=true" : "autoplay=1";
  return `${base}${base.includes("?") ? "&" : "?"}${key}${hash ? `#${hash}` : ""}`;
}

/** 이 영상의 가로÷세로 (장면 그림을 받지 못했을 때) */
export function videoAspect(link: VideoLink): number {
  return link.vertical ? 9 / 16 : 16 / 9;
}
