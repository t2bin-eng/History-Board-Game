import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { newVeil } from "../doc/boxAnim";
import { addBox, pageNumberLabel } from "../doc/boxes";
import { areaAround, areaInPage, fnMeta, fnOf, fnPackId, fnSpot, fnWidth, padArea, reviewed, timeLabel, veilsUnder, WHOLE, type Area } from "../doc/stickerFn";
import { addStickers, patchSticker } from "../doc/stickers";
import { newId, pageAspect, type Asset, type BoxLink, type DocState, type FnKind, type PackRef, type Page, type Sticker, type StickerFn } from "../doc/types";
import type { InkBook } from "../ink/history";
import type { Stroke } from "../ink/types";
import { askNotify } from "../lib/alarms";
import { josa } from "../lib/josa";
import { showToast } from "../lib/platform";
import { recorderState } from "../lib/recorder";
import { openExternal } from "../lib/webFrames";
import type { VoiceState } from "./FnLayer";
import { MAX_PINS, type PinItem } from "./PinBoard";

// 기능 스티커 (v1.4, SPEC 6장): 붙이기 · 감싸기 · 누르면 할 일. 화면은 FnLayer(누르는 자리)·AreaPicker(감싸기)·FnCard(작은 창)·PinBoard(압정)

/** 무엇을 감싸는 중인지 */
export type Picking =
  | { for: "new"; kind: FnKind; at?: { x: number; y: number } }
  /** 이미 있는 스티커의 모을 자리 */
  | { for: "area"; kind: FnKind; id: string }
  /** 연결한 쪽에서 가리킬 자리. back: 정한 뒤 돌아갈 쪽 */
  | { for: "target"; kind: "link"; id: string; pageId: string; back: string };

interface Deps {
  docRef: RefObject<DocState>;
  inkRef: RefObject<InkBook>;
  currentIdRef: RefObject<string>;
  setDoc: Dispatch<SetStateAction<DocState>>;
  setCurrentId: (id: string) => void;
  packAsset: (ref: PackRef) => Promise<Asset & { kind: "image" }>;
  /** 새 스티커를 지금 레이어에 (v1.6) */
  onLayer: (s: Sticker) => Sticker;
  /** 올가미로 고른 필기의 자리 (지금 쪽). 쓰고 나면 놓는다 */
  takeSelection: () => Area | null;
  /** 고른 상자·스티커·도구 창을 놓는다 */
  letGo: () => void;
  /** 링크로 이동 (강의 모드의 "본 쪽"까지) */
  follow: (link: BoxLink) => void;
  startRecord: () => Promise<boolean>;
  finishRecord: () => void;
  revealed: ReadonlySet<string>;
}

const NONE: Stroke[] = [];

export function useStickerFns(deps: Deps) {
  const d = useRef(deps);
  d.current = deps;
  const [picking, setPicking] = useState<Picking | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const [pins, setPins] = useState<string[]>([]);
  const [flash, setFlash] = useState<{ pageId: string; area: Area; n: number } | null>(null);
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [voice, setVoice] = useState<VoiceState | null>(null);
  /** 걷거나 덮어 달라는 부탁 (BoxLayer가 움직임과 함께) */
  const [veilReq, setVeilReq] = useState<{ ids: string[]; open: boolean } | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const find = (id: string): { page: Page; sticker: Sticker; fn: StickerFn | null } | null => {
    for (const page of d.current.docRef.current.pages) {
      const sticker = page.stickers?.find((s) => s.id === id);
      if (sticker) return { page, sticker, fn: fnOf(sticker) };
    }
    return null;
  };
  const setFn = (id: string, fn: StickerFn | undefined) =>
    d.current.setDoc((doc) => {
      const owner = doc.pages.find((p) => p.stickers?.some((s) => s.id === id));
      return owner ? { ...doc, pages: patchSticker(doc.pages, owner.id, id, { fn }) } : doc;
    });
  const patch = (id: string, change: Partial<StickerFn>) => {
    const fn = find(id)?.fn;
    if (!fn) return;
    const next = { ...fn, ...change };
    // 비운 것은 적지 않는다
    for (const k of Object.keys(change) as (keyof StickerFn)[]) if (next[k] === undefined) delete next[k];
    setFn(id, next);
  };

  // ── 잠깐 빛내기 ──
  const flashTimer = useRef(0);
  const light = (pageId: string, area: Area | undefined | null) => {
    clearTimeout(flashTimer.current);
    setFlash({ pageId, area: areaInPage(area ?? undefined) ?? WHOLE, n: Date.now() });
    flashTimer.current = window.setTimeout(() => setFlash(null), 1900);
  };
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  // ── 붙이기 ──
  const aspectOf = (page: Page) => pageAspect(page, d.current.docRef.current.assets);
  const place = async (kind: FnKind, pageId: string, area: Area | null, spot: { x: number; y: number; w: number }) => {
    const { docRef, setDoc, packAsset, currentIdRef } = d.current;
    const ref = { id: fnPackId(kind) };
    let asset: Asset & { kind: "image" };
    try {
      asset = await packAsset(ref);
    } catch (err) {
      console.error(err);
      showToast("스티커를 붙이지 못했습니다");
      return;
    }
    const page = docRef.current.pages.find((p) => p.id === pageId);
    if (!page) return;
    const now = Date.now();
    const fn: StickerFn = { kind, at: now, ...(area ? { area } : {}), ...(kind === "review" ? { review: { start: now, n: 0 } } : {}) };
    const sticker = d.current.onLayer({ id: newId("s"), asset: asset.id, x: spot.x, y: spot.y, w: spot.w, pack: ref, fn });
    const veil = kind === "hide" ? veilOver(page, area) : null;
    setDoc((doc) => {
      let pages = addStickers(doc.pages, pageId, [sticker]);
      if (veil) pages = addBox(pages, pageId, veil);
      return { ...doc, assets: { ...doc.assets, [asset.id]: asset }, pages };
    });
    if (area && currentIdRef.current === pageId) light(pageId, area);
    const name = fnMeta(kind).name;
    const note = { label: "메모", run: () => setCard(sticker.id) };
    switch (kind) {
      case "link":
        setLinkFor(sticker.id);
        break;
      case "clock":
        // 그린 다음에 그 옆에 창을 연다
        setTimeout(() => setCard(sticker.id), 60);
        break;
      case "voice":
        void record(sticker.id);
        break;
      case "pin":
        pinTo(sticker.id);
        break;
      case "hide":
        showToast("가렸습니다. 누르면 걷히고, 형성평가에도 문제로 나옵니다");
        break;
      case "done":
        showToast("이 쪽을 완료했습니다", { label: "진도 보기", run: () => setCard(sticker.id) });
        break;
      case "review":
        showToast("1·3·7·14일 뒤 ‘오늘 복습’에 나옵니다", note);
        void askNotify();
        break;
      default:
        showToast(`모아 보기의 ‘${name}’에 넣었습니다`, note);
    }
  };
  const veilOver = (page: Page, area: Area | null) => {
    const a = area ?? WHOLE;
    // 이미 베일로 가린 자리면 그 베일을 쓴다
    return veilsUnder(page, a).length ? null : { ...newVeil(0.5, 0.5), x: a.x, y: a.y, w: a.w, h: a.h };
  };

  const pageOf = (id: string) => d.current.docRef.current.pages.find((p) => p.id === id);
  /** 스티커 창에서 고름 */
  const choose = (kind: FnKind, at?: { x: number; y: number }) => {
    const page = pageOf(d.current.currentIdRef.current);
    if (!page) return;
    const aspect = aspectOf(page);
    if (kind === "done") {
      if (page.stickers?.some((s) => fnOf(s)?.kind === "done")) {
        showToast("이미 완료한 쪽입니다");
        return;
      }
      const w = fnWidth(aspect);
      d.current.letGo();
      void place(kind, page.id, null, { x: 1 - w - 0.02, y: 0.02 * aspect, w });
      return;
    }
    const chosen = fnMeta(kind).area ? d.current.takeSelection() : null;
    d.current.letGo();
    if (chosen) {
      const area = padArea(chosen, aspect);
      if (area) {
        void place(kind, page.id, area, fnSpot(area, aspect, page.stickers));
        return;
      }
    }
    setCard(null);
    setPicking({ for: "new", kind, at });
  };

  /** 감싸기가 끝남. area: 끈 네모, 없으면 at을 톡 누른 것 */
  const picked = (pageId: string, area: Area | null, at: { x: number; y: number }) => {
    const p = picking;
    const page = pageOf(pageId);
    setPicking(null);
    if (!p || !page) return;
    const aspect = aspectOf(page);
    const strokes = d.current.inkRef.current[pageId]?.present ?? NONE;
    const inside = area && areaInPage(area);
    if (p.for === "new") {
      if (!fnMeta(p.kind).area) {
        const w = fnWidth(aspect);
        const c = inside ? { x: inside.x, y: inside.y } : { x: at.x - w / 2, y: at.y - (w * aspect) / 2 };
        void place(p.kind, pageId, null, { x: Math.min(1 - w, Math.max(0, c.x)), y: Math.min(1 - w * aspect, Math.max(0, c.y)), w });
        return;
      }
      const a = inside ?? areaAround(at, strokes, aspect);
      void place(p.kind, pageId, a, fnSpot(a, aspect, page.stickers));
      return;
    }
    const a = inside ?? areaAround(at, strokes, aspect);
    if (p.for === "target") {
      finishTarget(p, a);
      return;
    }
    setAreaOf(p.id, a);
  };
  const setAreaOf = (id: string, area: Area | null) => {
    const found = find(id);
    if (!found?.fn) return;
    const veil = found.fn.kind === "hide" ? veilOver(found.page, area) : null;
    const fn = { ...found.fn, area: area ?? undefined };
    if (!area) delete fn.area;
    d.current.setDoc((doc) => {
      let pages = patchSticker(doc.pages, found.page.id, id, { fn });
      if (veil) pages = addBox(pages, found.page.id, veil);
      return { ...doc, pages };
    });
    light(found.page.id, area);
  };
  /** 쪽 전체 */
  const pickWhole = () => {
    const p = picking;
    setPicking(null);
    if (!p) return;
    if (p.for === "target") finishTarget(p, null);
    else if (p.for === "area") setAreaOf(p.id, null);
    else {
      const page = pageOf(d.current.currentIdRef.current);
      if (!page) return;
      const aspect = aspectOf(page);
      const w = fnWidth(aspect);
      void place(p.kind, page.id, null, { x: 0.02, y: 0.02 * aspect, w });
    }
  };
  const cancelPick = () => {
    const p = picking;
    setPicking(null);
    if (p?.for === "target") finishTarget(p, null);
  };
  const finishTarget = (p: Extract<Picking, { for: "target" }>, area: Area | null) => {
    patch(p.id, { toArea: area ?? undefined });
    d.current.setCurrentId(p.back);
    showToast("연결했습니다. 스티커를 누르면 그 필기로 갑니다");
  };

  // ── 어느 스티커에나 기능 (길게 누르기 → 기능 지정) ──
  const assign = (id: string, kind: FnKind | null) => {
    const found = find(id);
    if (!found) return;
    if (!kind) {
      setFn(id, undefined);
      setPins((l) => l.filter((x) => x !== id));
      showToast("기능을 뺐습니다. 스티커 그림은 그대로입니다");
      return;
    }
    const now = Date.now();
    // 감쌌던 자리·메모는 기능을 바꿔도 남긴다
    setFn(id, { kind, at: now, ...(found.fn?.area ? { area: found.fn.area } : {}), ...(found.fn?.note ? { note: found.fn.note } : {}), ...(kind === "review" ? { review: { start: now, n: 0 } } : {}) });
    setPins((l) => l.filter((x) => x !== id));
    d.current.letGo();
    if (kind === "review") void askNotify();
    if (kind === "link") setLinkFor(id);
    else if (fnMeta(kind).area && !found.fn?.area) setPicking({ for: "area", kind, id });
    else if (kind === "clock") setTimeout(() => setCard(id), 60);
    else showToast(`${josa(fnMeta(kind).name, "을", "를")} 붙였습니다`);
  };

  // ── 압정 ──
  const pinTo = (id: string) => {
    setPins((l) => {
      if (l.includes(id)) return l;
      if (l.length >= MAX_PINS) showToast(`압정은 ${MAX_PINS}개까지 띄웁니다. 가장 먼저 붙인 것을 뗐습니다`);
      return [...l, id].slice(-MAX_PINS);
    });
  };
  const unpin = (id: string) => setPins((l) => l.filter((x) => x !== id));

  // ── 음성 메모 ──
  const stopAudio = () => {
    const a = audio.current;
    audio.current = null;
    if (a) {
      a.onended = a.ontimeupdate = null;
      a.pause();
    }
    setVoice((v) => (v?.mode === "play" ? null : v));
  };
  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );
  const waiting = useRef<string | null>(null);
  const record = async (id: string) => {
    stopAudio();
    if (recorderState().phase !== "idle") {
      showToast("다른 녹음을 마친 뒤에 눌러 주세요");
      return;
    }
    waiting.current = id;
    setVoice({ id, mode: "rec" });
    if (!(await d.current.startRecord())) {
      waiting.current = null;
      setVoice(null);
    }
  };
  /** 녹음이 문서에 들어갔다: 기다리던 스티커에 잇는다 */
  const recorded = (rec: string | null) => {
    const id = waiting.current;
    waiting.current = null;
    if (!id) return;
    setVoice(null);
    if (rec && find(id)) patch(id, { rec });
  };
  const voiceUrl = (fn: StickerFn | null | undefined): string | null => {
    const doc = d.current.docRef.current;
    const rec = fn?.rec && doc.recordings?.find((r) => r.id === fn.rec);
    const a = rec ? doc.assets[rec.asset] : undefined;
    return a?.kind === "audio" ? a.url : null;
  };
  const voiceTap = (id: string) => {
    if (voice?.id === id && voice.mode === "rec") {
      d.current.finishRecord();
      return;
    }
    if (voice?.id === id) {
      stopAudio();
      return;
    }
    const url = voiceUrl(find(id)?.fn);
    if (!url) {
      void record(id);
      return;
    }
    stopAudio();
    const a = new Audio(url);
    audio.current = a;
    a.ontimeupdate = () => setVoice({ id, mode: "play", t: a.currentTime });
    a.onended = stopAudio;
    setVoice({ id, mode: "play", t: 0 });
    a.play().catch((err) => {
      console.error(err);
      stopAudio();
      showToast("음성 메모를 들을 수 없습니다");
    });
  };

  // ── 누르면 ──
  const linkOk = (to: BoxLink | undefined) => !!to && (to.type === "url" || !!pageOf(to.pageId));
  /** 그 기능의 할 일 (작은 창의 큰 단추도 같다) */
  const run = (id: string) => {
    const found = find(id);
    const fn = found?.fn;
    if (!found || !fn) return;
    switch (fn.kind) {
      case "link": {
        const to = fn.to;
        if (!to || !linkOk(to)) {
          setLinkFor(id);
          return;
        }
        setCard(null);
        if (to.type === "url") {
          openExternal(to.url);
          return;
        }
        const from = d.current.currentIdRef.current;
        const area = fn.toArea;
        if (to.pageId !== from) d.current.follow(to);
        light(to.pageId, area);
        if (to.pageId !== from) {
          const label = pageNumberLabel(d.current.docRef.current.pages, d.current.docRef.current.hidden, from) ?? "앞 쪽";
          showToast("연결한 필기로 왔습니다", {
            label: `${josa(label, "으로", "로")} 돌아가기`,
            run: () => {
              d.current.follow({ type: "page", pageId: from });
              light(from, { x: found.sticker.x, y: found.sticker.y, w: found.sticker.w, h: found.sticker.w * aspectOf(found.page) });
            },
          });
        }
        return;
      }
      case "voice":
        voiceTap(id);
        return;
      case "pin":
        if (pins.includes(id)) unpin(id);
        else pinTo(id);
        return;
      case "hide": {
        const ids = veilsUnder(found.page, fn.area);
        if (!ids.length) {
          setCard(id);
          return;
        }
        setVeilReq({ ids, open: ids.some((x) => !d.current.revealed.has(x)) });
        return;
      }
    }
  };
  const tap = (id: string) => {
    const fn = find(id)?.fn;
    if (!fn) return;
    if (fn.kind === "link" || fn.kind === "voice" || fn.kind === "pin" || fn.kind === "hide") run(id);
    else setCard((c) => (c === id ? null : id));
  };

  const applyLink = (id: string, to: BoxLink) => {
    setLinkFor(null);
    patch(id, { to, toArea: undefined });
    if (to.type === "url") {
      showToast("연결했습니다. 스티커를 누르면 열립니다");
      return;
    }
    // 가서 어느 필기인지 감싼다
    const back = d.current.currentIdRef.current;
    setCard(null);
    d.current.letGo();
    d.current.setCurrentId(to.pageId);
    setPicking({ for: "target", kind: "link", id, pageId: to.pageId, back });
  };

  const setAlarm = async (id: string, at: number | null) => {
    patch(id, { alarm: at ?? undefined });
    if (at === null) {
      showToast("알림을 껐습니다");
      return;
    }
    const ok = await askNotify();
    showToast(ok ? `${timeLabel(at)}에 알립니다` : "알림이 꺼져 있습니다. 기기 설정 → 앱 → 레슨덱 → 알림을 켜 주세요");
  };

  const pinItems = (doc: DocState, ink: InkBook): PinItem[] =>
    pins.flatMap((id) => {
      const page = doc.pages.find((p) => p.stickers?.some((s) => s.id === id));
      const fn = fnOf(page?.stickers?.find((s) => s.id === id));
      if (!page || fn?.kind !== "pin") return [];
      return [{ id, page, pageLabel: pageNumberLabel(doc.pages, doc.hidden, page.id) ?? "", area: areaInPage(fn.area) ?? WHOLE, note: fn.note, strokes: ink[page.id]?.present ?? NONE }];
    });

  return {
    picking,
    choose,
    picked,
    pickWhole,
    cancelPick,
    card,
    openCard: setCard,
    closeCard: () => setCard(null),
    repick: (id: string) => {
      const fn = find(id)?.fn;
      if (!fn) return;
      setCard(null);
      setPicking({ for: "area", kind: fn.kind, id });
    },
    patch,
    markReviewed: (id: string) => {
      const fn = find(id)?.fn;
      if (fn) setFn(id, reviewed(fn));
    },
    assign,
    tap,
    run,
    pins,
    unpin,
    pinItems,
    flash,
    light,
    linkFor,
    setLinkFor,
    applyLink,
    voice,
    voiceUrl,
    rerecord: (id: string) => void record(id),
    recorded,
    veilReq,
    setAlarm,
  };
}
