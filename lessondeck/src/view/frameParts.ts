import { useEffect, useState } from "react";

// 웹 페이지·유튜브 iframe에 공통으로 쓰는 것 (WebStage의 페이지, v0.82 VideoPlayer의 동영상 스티커)

// 사용자 HTML은 앱 데이터에 접근하지 못하게 출처 없이(sandbox, allow-same-origin 금지) 실행한다 (SPEC R5)
export const HTML_SANDBOX = "allow-scripts allow-forms allow-popups allow-modals";
// URL 페이지는 그 사이트 자신의 출처로 열어 localStorage 등이 동작하게 한다 (SPEC R6).
// 로그인 창·내려받기·발표 화면 등이 막혀 멈추지 않게 몇 가지를 더 허용한다 (앱 화면을 바꾸는 top 이동은 계속 막음)
const URL_SANDBOX = `${HTML_SANDBOX} allow-same-origin allow-popups-to-escape-sandbox allow-downloads allow-presentation allow-storage-access-by-user-activation`;
export const URL_ALLOW = "fullscreen; autoplay; clipboard-read; clipboard-write; encrypted-media; picture-in-picture";
export const YOUTUBE_ALLOW = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen";
const YOUTUBE_ORIGINS = ["https://www.youtube-nocookie.com", "https://www.youtube.com"];

export function urlSandbox(url: string): string {
  try {
    // 레슨덱과 같은 출처의 주소에 allow-same-origin을 주면 격리가 풀리므로 뺀다
    return new URL(url).origin === window.location.origin ? HTML_SANDBOX : URL_SANDBOX;
  } catch {
    return HTML_SANDBOX;
  }
}

/** 유튜브 플레이어에 명령 보내기 (IFrame API의 postMessage 규약, 스크립트 없이) */
export function postToYouTube(frame: HTMLIFrameElement | null | undefined, id: string, message: Record<string, unknown>) {
  frame?.contentWindow?.postMessage(JSON.stringify({ ...message, id, channel: "widget" }), "*");
}

/** 유튜브 플레이어가 보내는 오류 (어느 iframe인지와 번호) */
export function onYouTubeError(fn: (source: MessageEventSource | null, code: number) => void): () => void {
  const onMessage = (e: MessageEvent) => {
    if (!YOUTUBE_ORIGINS.includes(e.origin) || typeof e.data !== "string") return;
    let data: { event?: string; info?: unknown };
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    if (data.event === "onError") fn(e.source, Number(data.info));
  };
  window.addEventListener("message", onMessage);
  return () => window.removeEventListener("message", onMessage);
}

export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}
