import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import { isNativeApp } from "../lib/platform";
import type { FromClass, ToClass } from "./protocol";

// 교실 화면 잇기 (v1.6): 교사 화면(이 앱)과 교실 화면(TV) 사이의 통로와 켜고 끄기.
// - 안드로이드 앱: HDMI·스마트 뷰로 이은 화면에 웹뷰를 하나 더 띄우고(ClassScreenPlugin.java) 앱이 말을 넘겨준다.
// - 브라우저: 새 창을 열어 TV·프로젝터 쪽으로 옮기고, BroadcastChannel로 넘긴다.

interface DisplayInfo {
  /** 이어진 바깥 화면이 있는지 */
  connected: boolean;
  name: string;
  on: boolean;
}

interface ClassScreenPlugin {
  state(): Promise<DisplayInfo>;
  open(options: { path: string }): Promise<void>;
  close(): Promise<void>;
  /** 잠깐 비켜 이 태블릿 화면을 그대로 비춘다 (웹앱·동영상 페이지) */
  step(options: { aside: boolean }): Promise<void>;
  post(options: { data: string }): Promise<void>;
  addListener(name: "display", fn: (s: DisplayInfo) => void): Promise<PluginListenerHandle>;
  addListener(name: "message", fn: (m: { data: string }) => void): Promise<PluginListenerHandle>;
}

const Native = registerPlugin<ClassScreenPlugin>("ClassScreen");

export interface ClassState {
  /** 교실 화면이 떠 있다 */
  on: boolean;
  /** 이어진 바깥 화면 이름 (앱, 없으면 null). 브라우저는 새 창이라 늘 켤 수 있다 */
  display: string | null;
}

let state: ClassState = { on: false, display: null };
const subs = new Set<() => void>();
function set(patch: Partial<ClassState>) {
  const next = { ...state, ...patch };
  if (next.on === state.on && next.display === state.display) return;
  state = next;
  subs.forEach((f) => f());
}
export const classScreen = () => state;
export const useClassScreen = () =>
  useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );

/** 켤 수 있는지: 앱은 바깥 화면이 이어져 있을 때 */
export const canOpenClass = (s: ClassState) => !isNativeApp || !!s.display;

const helloSubs = new Set<() => void>();
/** 교실 화면이 막 떴을 때 (지금 상태를 다 보내라고) */
export function onClassHello(fn: () => void): () => void {
  helloSubs.add(fn);
  return () => helloSubs.delete(fn);
}

function receive(m: FromClass) {
  if (m.t === "hello") {
    set({ on: true });
    helloSubs.forEach((f) => f());
  } else if (m.t === "bye") set({ on: false });
}

// ── 브라우저: 새 창 ──

const KEY = "lessondeck.classKey";
export const CHANNEL = "lessondeck-class-";
let channel: BroadcastChannel | null = null;
let win: Window | null = null;
let watch: ReturnType<typeof setInterval> | undefined;

/** 이 탭의 교실 화면 번호: 새로 고쳐도 이미 띄운 창과 이어지게 탭에 적어 둔다 */
function classKey(make: boolean): string | null {
  try {
    let k = sessionStorage.getItem(KEY);
    if (!k && make) sessionStorage.setItem(KEY, (k = Math.random().toString(36).slice(2, 10)));
    return k;
  } catch {
    return "0";
  }
}

function listen(k: string) {
  if (channel || typeof BroadcastChannel === "undefined") return;
  channel = new BroadcastChannel(CHANNEL + k);
  channel.onmessage = (e: MessageEvent<FromClass>) => receive(e.data);
}

// ── 앱: 소수 다섯째 자리까지만 (보내는 글자를 줄이려고) ──
const short = (_: string, v: unknown) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e5) / 1e5 : v);

/** 켜 있을 때만 보낸다 */
export function postClass(m: ToClass) {
  if (!state.on) return;
  if (isNativeApp) void Native.post({ data: JSON.stringify(m, short) }).catch(() => undefined);
  else channel?.postMessage(m);
}

/** 교실 화면 띄우기. 열지 못했으면 까닭을 던진다 */
export async function openClassScreen(): Promise<void> {
  if (isNativeApp) {
    await Native.open({ path: "/?screen=class" });
    return;
  }
  const k = classKey(true)!;
  listen(k);
  win = window.open(`${import.meta.env.BASE_URL}?screen=class&k=${k}`, `lessondeck-class-${k}`, "popup,width=1280,height=720");
  if (!win) throw new Error("브라우저가 새 창을 막았습니다. 이 사이트의 팝업을 허용해 주세요");
  clearInterval(watch);
  watch = setInterval(() => {
    if (win && !win.closed) return;
    clearInterval(watch);
    set({ on: false });
  }, 1500);
}

export function closeClassScreen() {
  if (isNativeApp) void Native.close().catch(() => undefined);
  else {
    clearInterval(watch);
    if (win && !win.closed) win.close();
    // 새로 고친 뒤라 창을 쥐고 있지 않으면 교실 화면에 닫으라고 한다
    else channel?.postMessage({ t: "close" });
    win = null;
  }
  set({ on: false });
}

/** 웹앱·동영상 페이지: 앱에서는 교실 화면이 비켜 태블릿을 그대로 비춘다 */
export function stepAside(aside: boolean) {
  if (isNativeApp && state.on) void Native.step({ aside }).catch(() => undefined);
}

/** 앱을 켤 때 한 번 */
export function watchClassScreen() {
  if (isNativeApp) {
    const got = (s: DisplayInfo) => set({ display: s.connected ? s.name || "바깥 화면" : null, ...(s.on ? {} : { on: false }) });
    void Native.addListener("display", got).catch(() => undefined);
    void Native.addListener("message", (m) => {
      try {
        receive(JSON.parse(m.data) as FromClass);
      } catch {
        // 알 수 없는 말은 버린다
      }
    }).catch(() => undefined);
    void Native.state().then(got).catch(() => undefined);
    return;
  }
  // 새로 고치기 전에 띄운 창이 있으면 다시 잇는다
  const k = classKey(false);
  if (!k) return;
  listen(k);
  channel?.postMessage({ t: "who" });
}
