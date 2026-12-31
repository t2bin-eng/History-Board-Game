import { registerPlugin } from "@capacitor/core";
import { useEffect, useState } from "react";
import { isNativeApp } from "./platform";

// 안드로이드 앱: 웹 주소 페이지 사이트를 네이티브에 알려 "다른 앱 안에 띄우지 마세요" 머리글을 처리하게 하고
// (android/.../FrameProxy.java), 그 iframe이 열리지 않은 이유를 받는다.

interface WebFramesPlugin {
  setHosts(options: { hosts: string[] }): Promise<void>;
  openExternal(options: { url: string }): Promise<void>;
  snapshot(options: { x: number; y: number; width: number; height: number; outWidth: number; quality?: number; format?: "jpeg" | "png" }): Promise<{ dataUrl: string }>;
  /** 0.17부터: 짧은 공유 주소를 열어 보고 실제 주소 */
  resolve(options: { url: string }): Promise<{ url: string }>;
}

const WebFrames = registerPlugin<WebFramesPlugin>("WebFrames");

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

let syncedKey: string | null = null;
let pending: Promise<void> | null = null;

/**
 * 웹 주소 페이지 사이트 목록을 네이티브에 알린 뒤 true. 첫 요청이 머리글 처리 없이 나가지 않도록
 * 알리기 전에는 iframe 주소를 넣지 않는다. 브라우저(웹 버전)는 늘 true.
 * on: false면 아무것도 하지 않고 true (알릴 사이트가 없는 재생기, v0.82)
 */
export function useFrameHosts(urls: string[], on = true): boolean {
  const hosts = [...new Set(urls.map(hostOf).filter((h): h is string => !!h))].sort();
  const key = hosts.join(",");
  const [ready, setReady] = useState(() => !isNativeApp || !on || syncedKey === key);
  useEffect(() => {
    if (!isNativeApp || !on) return;
    if (syncedKey === key) {
      setReady(true);
      return;
    }
    let alive = true;
    setReady(false);
    const run = () =>
      WebFrames.setHosts({ hosts })
        .catch(() => undefined)
        .then(() => {
          syncedKey = key;
        });
    pending = (pending ?? Promise.resolve()).then(run);
    // 플러그인이 없는 옛 앱이어도 화면은 열리게 한다
    const fallback = setTimeout(() => alive && setReady(true), 1500);
    pending.then(() => alive && setReady(true));
    return () => {
      alive = false;
      clearTimeout(fallback);
    };
    // hosts는 key로 대신 비교한다
  }, [key, on]);
  return ready;
}

export interface FrameError {
  url: string;
  code: number;
  description: string;
}

/** 네이티브가 알려 준 iframe 오류 (연결 실패, 404 등) */
export function onFrameError(fn: (e: FrameError) => void): () => void {
  const handler = (e: Event) => {
    const d = e as unknown as Partial<FrameError>;
    fn({ url: String(d.url ?? ""), code: Number(d.code ?? 0), description: String(d.description ?? "") });
  };
  window.addEventListener("lessondeckframeerror", handler);
  return () => window.removeEventListener("lessondeckframeerror", handler);
}

/** 오류 번호 → 선생님이 알아볼 말 */
export function frameErrorMessage(e: FrameError): string {
  const c = e.code;
  // 안드로이드 웹뷰 오류 번호 (WebViewClient.ERROR_*)
  if (c === -2) return "사이트 주소를 찾지 못했습니다. 인터넷 연결이나 주소를 확인해 주세요.";
  if (c === -6 || c === -8) return "사이트가 응답하지 않습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.";
  if (c === -11) return "보안 연결(https)에 실패했습니다. 학교 인터넷이 이 사이트를 막고 있을 수 있습니다.";
  if (c === 401) return "로그인이 필요한 페이지입니다. 브라우저에서 열어 로그인해 주세요.";
  if (c === 403) return "접근이 막힌 페이지입니다(403). 공유 설정이나 학교 인터넷 차단을 확인해 주세요.";
  if (c === 404) return "페이지를 찾을 수 없습니다(404). 주소가 바뀌었는지 확인해 주세요.";
  if (c >= 500) return `사이트에 문제가 있습니다(${c}). 잠시 뒤 다시 시도해 주세요.`;
  if (c < 0) return `페이지를 불러오지 못했습니다 (${e.description || c}).`;
  return `페이지를 불러오지 못했습니다 (${c}).`;
}

/** 바깥 브라우저(APK는 기본 브라우저 앱)로 연다 */
export function openExternal(url: string) {
  if (isNativeApp) {
    WebFrames.openExternal({ url }).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
  } else {
    window.open(url, "_blank", "noopener,noreferrer");
  }
}

/**
 * 안드로이드 앱: 레슨덱 화면의 target=_blank 링크(브라우저에서 열기 등)는 바깥 브라우저로.
 * 앱은 웹 페이지의 새 창을 앱 안 창으로 띄우게 바뀌었으므로 레슨덱 자신의 링크는 따로 보낸다.
 */
export function routeExternalLinks() {
  if (!isNativeApp) return;
  document.addEventListener(
    "click",
    (e) => {
      const a = (e.target as Element | null)?.closest?.("a[target=_blank]") as HTMLAnchorElement | null;
      if (!a?.href || !/^https?:/i.test(a.href)) return;
      e.preventDefault();
      openExternal(a.href);
    },
    true,
  );
}

/**
 * 안드로이드 앱: 화면의 한 부분(CSS 픽셀)을 찍어 JPEG data URL로 (폭 outWidth까지, 품질 quality 기본 72).
 * format "png"(v0.42, 스포이트)면 색이 그대로인 PNG (옛 앱은 JPEG로 준다)
 */
export async function snapshotRegion(
  rect: { x: number; y: number; width: number; height: number },
  outWidth = 320,
  quality?: number,
  format?: "jpeg" | "png",
): Promise<string | null> {
  if (!isNativeApp) return null;
  try {
    return (await WebFrames.snapshot({ ...rect, outWidth, ...(quality ? { quality } : {}), ...(format ? { format } : {}) })).dataUrl;
  } catch {
    return null;
  }
}

/** 짧은 공유 주소(maps.app.goo.gl 등)가 실제로 넘어가는 주소 (안드로이드 앱만. 브라우저는 다른 사이트의 넘겨주기를 볼 수 없다) */
export async function resolveRedirect(url: string): Promise<string> {
  if (!isNativeApp) throw new Error("앱에서만 열어 볼 수 있습니다");
  return (await WebFrames.resolve({ url })).url;
}
