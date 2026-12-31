import { CapacitorHttp } from "@capacitor/core";
import { isNativeApp } from "../lib/platform";
import { drawVideoCard } from "./videoCard";
import { VIDEO_SITE_NAMES, videoAspect, type VideoLink } from "./videoLink";

// 인터넷 영상의 장면 그림과 제목 (v0.82, SPEC 5장 "동영상 스티커"). 사이트가 알려 주는 미리보기 그림을 쓰고,
// 받지 못하면(오프라인·학교 인터넷 차단·브라우저의 다른 출처 제한) 앱이 그린 재생 카드를 쓴다 — 넣는 일은 실패하지 않는다.
// 안드로이드 앱은 기기에서 바로 받고(다른 출처 제한 없음), 웹 버전은 사이트가 허락한 것만 받는다.

/** 그림·제목을 이만큼만 기다린다 */
const WAIT_MS = 7_000;

export interface LinkPoster {
  /** 장면 그림 */
  blob: Blob;
  title: string;
  width: number;
  height: number;
}

export async function linkPoster(link: VideoLink): Promise<LinkPoster> {
  const until = performance.now() + WAIT_MS;
  const info = await withDeadline(lookUp(link, until), until).catch(() => null);
  const title = info?.title || fallbackTitle(link);
  if (info?.image) {
    const made = await fit(info.image, link).catch(() => null);
    if (made) return { ...made, title };
  }
  if (link.site === "file" && !link.audio) {
    const scene = await withDeadline(sceneOf(link.url), performance.now() + WAIT_MS).catch(() => null);
    if (scene) return { ...scene, title };
  }
  const card = drawVideoCard({ title, sub: link.audio ? "소리" : VIDEO_SITE_NAMES[link.site], audio: link.audio, aspect: videoAspect(link) });
  return { blob: await toBlob(card, "image/png"), title, width: card.width, height: card.height };
}

/** 제목을 알 수 없을 때: 파일 이름이나 사이트 이름 */
export function fallbackTitle(link: VideoLink): string {
  if (link.site === "file") {
    try {
      const name = decodeURIComponent(new URL(link.url).pathname.split("/").pop() ?? "").replace(/\.[^.]+$/, "");
      if (name) return name;
    } catch {
      // 풀 수 없는 주소면 사이트 이름으로
    }
  }
  if (link.site === "ted" && link.id) return link.id.replace(/_/g, " ");
  if (link.site === "page") {
    try {
      return new URL(link.url).hostname.replace(/^www\./, "");
    } catch {
      return "웹 페이지";
    }
  }
  return `${VIDEO_SITE_NAMES[link.site]} 영상`;
}

interface Info {
  title?: string;
  image?: Blob;
}

const OEMBED: Partial<Record<VideoLink["site"], (url: string) => string>> = {
  youtube: (u) => `https://www.youtube.com/oembed?format=json&url=${u}`,
  vimeo: (u) => `https://vimeo.com/api/oembed.json?width=1280&url=${u}`,
  dailymotion: (u) => `https://www.dailymotion.com/services/oembed?format=json&url=${u}`,
  ted: (u) => `https://www.ted.com/services/v1/oembed.json?url=${u}`,
  tiktok: (u) => `https://www.tiktok.com/oembed?url=${u}`,
};

async function lookUp(link: VideoLink, until: number): Promise<Info> {
  if (link.site === "file") return {};
  const ask = OEMBED[link.site];
  const about = ask ? getJson(ask(encodeURIComponent(link.url)), until).catch(() => null) : ogInfo(link.url, until).catch(() => null);
  // 유튜브 그림은 주소가 정해져 있어 제목을 기다리지 않는다
  const image = link.site === "youtube" && link.id ? youtubeImage(link.id, !!link.vertical, until) : about.then((d) => (d?.thumbnail_url ? getImage(d.thumbnail_url, until) : null));
  const [d, blob] = await Promise.all([about, image.catch(() => null)]);
  return { title: d?.title?.trim() || undefined, image: blob ?? undefined };
}

async function youtubeImage(id: string, vertical: boolean, until: number): Promise<Blob | null> {
  // oardefault는 쇼츠의 세로 그림. maxresdefault는 오래된 영상에 없을 수 있다 (hqdefault는 위아래 검은 띠라 쓰지 않음)
  for (const name of [...(vertical ? ["oardefault"] : []), "maxresdefault", "hq720", "mqdefault"]) {
    const blob = await getImage(`https://i.ytimg.com/vi/${id}/${name}.jpg`, until).catch(() => null);
    if (blob) return blob;
  }
  return null;
}

interface About {
  title?: string;
  thumbnail_url?: string;
}

/** 오엠베드를 모르는 사이트(네이버TV·드라이브·그 밖): 앱에서만, 그 페이지가 적어 둔 대표 그림·제목 */
async function ogInfo(url: string, until: number): Promise<About | null> {
  if (!isNativeApp) return null;
  const r = await CapacitorHttp.get({ url, responseType: "text", connectTimeout: left(until), readTimeout: left(until) });
  if (r.status >= 400 || typeof r.data !== "string") return null;
  return readOg(r.data, url);
}

/** HTML의 og:title·og:image (스크립트는 실행하지 않는다) */
export function readOg(html: string, base: string): About {
  const meta = new Map<string, string>();
  for (const [tag] of html.slice(0, 400_000).matchAll(/<meta\b[^>]*>/gi)) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
    const value = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1];
    if (key && value && !meta.has(key)) meta.set(key, unescapeHtml(value));
  }
  const image = meta.get("og:image") ?? meta.get("twitter:image");
  let thumbnail_url: string | undefined;
  try {
    const u = image ? new URL(image, base) : null;
    if (u && u.protocol === "https:") thumbnail_url = u.href;
  } catch {
    // 잘못 적힌 그림 주소면 없는 것으로
  }
  return { title: meta.get("og:title") ?? unescapeHtml(html.match(/<title[^>]*>([^<]*)</i)?.[1] ?? "").trim() ?? undefined, thumbnail_url };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function unescapeHtml(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null;
    if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    return ENTITIES[String(name).toLowerCase()] ?? all;
  });
}

const left = (until: number) => Math.max(500, Math.round(until - performance.now()));

async function getJson(url: string, until: number): Promise<About | null> {
  if (isNativeApp) {
    const r = await CapacitorHttp.get({ url, responseType: "json", connectTimeout: left(until), readTimeout: left(until) });
    if (r.status >= 400) return null;
    return (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as About;
  }
  const r = await fetch(url, { signal: AbortSignal.timeout(left(until)), credentials: "omit" });
  return r.ok ? ((await r.json()) as About) : null;
}

async function getImage(url: string, until: number): Promise<Blob | null> {
  if (!/^https:\/\//i.test(url)) return null;
  if (isNativeApp) {
    const r = await CapacitorHttp.get({ url, responseType: "blob", connectTimeout: left(until), readTimeout: left(until) });
    if (r.status >= 400 || typeof r.data !== "string") return null;
    const type = String(r.headers["Content-Type"] ?? r.headers["content-type"] ?? "image/jpeg").split(";")[0];
    if (!type.startsWith("image/")) return null;
    const bytes = Uint8Array.from(atob(r.data.replace(/\s/g, "")), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type });
  }
  const r = await fetch(url, { signal: AbortSignal.timeout(left(until)), credentials: "omit" });
  const type = r.headers.get("content-type") ?? "";
  return r.ok && type.startsWith("image/") ? r.blob() : null;
}

/** 재생 화면 비율에 맞춰(세로 영상의 가로 그림은 가운데만) 1280px까지의 JPEG으로 */
async function fit(image: Blob, link: VideoLink): Promise<Omit<LinkPoster, "title">> {
  const bmp = await createImageBitmap(image);
  try {
    // 너무 작은 것(빈 그림 표시 등)은 쓰지 않는다
    if (bmp.width < 160 || bmp.height < 90) throw new Error("작은 그림");
    let sw = bmp.width;
    let sh = bmp.height;
    // 플레이어가 정해진 비율로 보여 주는 곳은 그 비율로
    const a = link.site === "page" || link.site === "vimeo" || link.site === "gdrive" ? sw / sh : videoAspect(link);
    if (sw / sh > a) sw = sh * a;
    else sh = sw / a;
    const k = Math.min(1, 1280 / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sw * k);
    canvas.height = Math.round(sh * k);
    canvas.getContext("2d")!.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
    return { blob: await toBlob(canvas, "image/jpeg"), width: canvas.width, height: canvas.height };
  } finally {
    bmp.close();
  }
}

/** 영상 파일 주소의 앞부분 한 장면 (그 사이트가 허락할 때만) */
async function sceneOf(url: string): Promise<Omit<LinkPoster, "title"> | null> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await new Promise<void>((resolve, reject) => {
      video.onerror = () => reject(new Error("영상을 읽지 못했습니다"));
      video.onloadedmetadata = () => (video.currentTime = Math.min(1, (Number.isFinite(video.duration) ? video.duration : 2) / 10));
      video.onseeked = () => resolve();
      video.src = url;
      setTimeout(() => reject(new Error("timeout")), WAIT_MS);
    });
    if (!video.videoWidth) return null;
    const k = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * k);
    canvas.height = Math.round(video.videoHeight * k);
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    return { blob: await toBlob(canvas, "image/jpeg"), width: canvas.width, height: canvas.height };
  } finally {
    video.removeAttribute("src");
    video.load();
  }
}

function withDeadline<T>(p: Promise<T>, until: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), left(until)))]);
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("그림을 만들지 못했습니다"))), type, 0.86));
}
