import type { FromClass, ToClass } from "./protocol";

// 교실 화면 쪽 통로 (v1.6): 안드로이드의 바깥 화면(ClassScreenPlugin.java가 넣어 준 lessondeckClass) 또는 브라우저 새 창(BroadcastChannel)

declare global {
  interface Window {
    /** 바깥 화면 웹뷰에만 있다: 교사 화면으로 말 보내기 */
    lessondeckClass?: { post(data: string): void };
    /** 앱이 교사 화면의 말을 넣어 주는 곳 */
    lessondeckClassReceive?: (data: string) => void;
  }
}

/** 이 페이지가 교실 화면인지 (main.tsx) */
export const isClassScreen = () => new URLSearchParams(location.search).get("screen") === "class";

/** 교사 화면과 잇는다: 이어지면 지금 상태를 처음부터 받는다 */
export function connectTeacher(got: (m: ToClass) => void): () => void {
  if (window.lessondeckClass) {
    const port = window.lessondeckClass;
    window.lessondeckClassReceive = (data) => got(JSON.parse(data) as ToClass);
    port.post(JSON.stringify({ t: "hello" } satisfies FromClass));
    return () => {
      window.lessondeckClassReceive = undefined;
    };
  }
  const key = new URLSearchParams(location.search).get("k") ?? "0";
  const ch = new BroadcastChannel(`lessondeck-class-${key}`);
  const say = (m: FromClass) => ch.postMessage(m);
  ch.onmessage = (e: MessageEvent<ToClass | { t: "who" } | { t: "close" }>) => {
    if (e.data.t === "who") say({ t: "hello" });
    else if (e.data.t === "close") window.close();
    else got(e.data);
  };
  const bye = () => say({ t: "bye" });
  window.addEventListener("pagehide", bye);
  say({ t: "hello" });
  return () => {
    window.removeEventListener("pagehide", bye);
    ch.close();
  };
}
