import { useEffect, useRef, useState } from "react";
import { hidesLayer, layerOf, visibleStrokes, type LayerMask } from "../doc/layers";
import { withoutTags } from "../doc/objectTags";
import { pageAssetIds } from "../doc/pageClip";
import type { DocState, Page } from "../doc/types";
import { liveTap } from "../ink/liveTap";
import type { InkPoint, Stroke } from "../ink/types";
import { useClassTools } from "../lib/classTools";
import { onReplayFrame, replayFrame } from "../lib/timeMachine";
import { assetMeta } from "../store/docStore";
import { onClassHello, postClass } from "./classLink";
import { inkUpdate, liveUpdate, seenRect, type LiveSent } from "./protocol";

// 교사 화면 → 교실 화면 (v1.6): 보이는 것이 바뀔 때마다 바뀐 만큼만 보낸다. 받는 쪽이 새로 뜨면(hello) 처음부터 다시.

/** 보는 자리·쓰는 중인 획은 이 간격(ms)으로 모아 보낸다 */
const VIEW_MS = 66;
const LIVE_MS = 33;

interface Feed {
  /** 교실 화면이 떠 있다 */
  on: boolean;
  doc: DocState;
  /** 레이어를 이미 거른 지금 페이지와 획 */
  page: Page | null;
  strokes: Stroke[];
  /** 교실 화면에서 감춘 레이어 (쓰는 중인 획을 보낼지) */
  hidden: LayerMask;
  revealed: ReadonlySet<string>;
  popup: string | null;
  blank: boolean;
  follow: boolean;
  /** 스포트라이트 반지름 (화면 px), 끄면 null */
  spot: number | null;
  /** "3 / 12" */
  at: string;
}

/** 쪽 링크 상자는 이름이 쪽 번호라 교실 화면도 쪽 차례를 알아야 한다. 링크가 없으면 보내지 않는다 */
const pageOrder = (page: Page, doc: DocState) => (page.boxes?.some((b) => b.link?.type === "page") ? doc.pages.map((p) => p.id) : []);

export function useClassFeed(f: Feed) {
  const { on, doc, page, strokes } = f;
  const [round, setRound] = useState(0);
  const now = useRef(f);
  now.current = f;
  useEffect(() => onClassHello(() => setRound((n) => n + 1)), []);

  // 페이지
  const metaKey = page ? pageAssetIds(page).join() : "";
  const orderKey = page ? pageOrder(page, doc).join() : "";
  useEffect(() => {
    if (!on) return;
    if (!page) {
      postClass({ t: "idle" });
      return;
    }
    const metas = Object.fromEntries(pageAssetIds(page).flatMap((id) => (doc.assets[id] ? [[id, assetMeta(doc.assets[id])]] : [])));
    const order = pageOrder(page, doc);
    postClass({ t: "page", docId: doc.id, page: withoutTags(page), metas, at: f.at, order, hidden: order.length ? doc.hidden : [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, round, doc.id, page, metaKey, orderKey, f.at]);

  // 필기: 앞서 보낸 것과 달라진 획만
  const sent = useRef<{ pageId: string; round: number; map: Map<string, Stroke>; ids: string } | null>(null);
  const push = useRef((pageId: string, round: number, list: Stroke[]) => {
    const last = sent.current?.pageId === pageId && sent.current.round === round ? sent.current : null;
    const msg = inkUpdate(pageId, last?.map ?? null, list);
    const ids = msg.ids.join();
    if (last && !msg.add.length && last.ids === ids) return;
    postClass(msg);
    sent.current = { pageId, round, map: new Map(list.map((s) => [s.id, s])), ids };
  });
  useEffect(() => {
    if (!on || !page || replayFrame()?.pageId === page.id) return;
    push.current(page.id, round, strokes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, round, page?.id, strokes]);
  // 타임머신으로 되돌려 보는 동안은 그때의 필기를
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = () => {
      timer = undefined;
      const { page: p, strokes: list, hidden } = now.current;
      if (!p) return;
      const f = replayFrame();
      push.current(p.id, round, f?.pageId === p.id ? visibleStrokes(f.live ? [...f.strokes, f.live] : f.strokes, hidden) : list);
    };
    const off = onReplayFrame(() => (timer ??= setTimeout(send, VIEW_MS)));
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [on, round]);

  // 강의 모드 상태
  useEffect(() => {
    if (on) postClass({ t: "state", open: [...f.revealed], popup: f.popup, blank: f.blank });
  }, [on, round, f.revealed, f.popup, f.blank]);

  // 수업 도구
  const tools = useClassTools();
  const clock = tools.open ? (tools.timer.startedAt !== null || tools.timer.spent > 0 ? { value: tools.timer, up: false } : tools.watch.startedAt !== null || tools.watch.spent > 0 ? { value: tools.watch, up: true } : null) : null;
  const picked = tools.open ? tools.last : [];
  useEffect(() => {
    if (on) postClass({ t: "tools", clock, picked });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, round, tools.open, tools.timer, tools.watch, tools.last]);

  // 보는 자리·스포트라이트: 화면을 옮기는 길이 여럿이라(스크롤·핀치·넘기기) 자리를 재서 바뀌었을 때만 보낸다
  useEffect(() => {
    if (!on) return;
    let last = "?";
    let lastSpot = "?";
    let px = -1;
    let py = -1;
    const onMove = (e: PointerEvent) => {
      px = e.clientX;
      py = e.clientY;
    };
    const look = () => {
      const el = document.querySelector<HTMLElement>(".page.current");
      const area = el?.closest<HTMLElement>(".page-area");
      if (!el || !area) return;
      const pr = el.getBoundingClientRect();
      const ar = area.getBoundingClientRect();
      const r = now.current.follow ? seenRect(pr, ar) : null;
      const key = r ? r.join() : "";
      if (key !== last) {
        last = key;
        postClass({ t: "view", r });
      }
      const rad = now.current.spot;
      const [sx, sy] = px < 0 ? [ar.left + ar.width / 2, ar.top + ar.height / 2] : [px, py];
      const at: [number, number, number] | null = rad === null || pr.width <= 0 ? null : [(sx - pr.left) / pr.width, (sy - pr.top) / pr.height, rad / pr.width];
      const spotKey = at ? at.map((v) => v.toFixed(3)).join() : "";
      if (spotKey !== lastSpot) {
        lastSpot = spotKey;
        postClass({ t: "spot", at });
      }
    };
    look();
    const timer = setInterval(look, VIEW_MS);
    window.addEventListener("pointermove", onMove, { capture: true, passive: true });
    window.addEventListener("pointerdown", onMove, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerdown", onMove, true);
    };
  }, [on, round]);

  // 쓰는 중인 획·레이저
  useEffect(() => {
    if (!on) return;
    let was: LiveSent | null = null;
    let wait: { s: Stroke; extra: readonly InkPoint[] } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      if (!wait) return;
      const { msg, sent: next } = liveUpdate(was, wait.s, wait.extra);
      was = next;
      wait = null;
      postClass(msg);
    };
    liveTap.now = {
      stroke(s, extra) {
        if (!s) {
          clearTimeout(timer);
          timer = undefined;
          wait = null;
          if (was) postClass({ t: "live", s: null, from: 0, pts: [] });
          was = null;
          return;
        }
        if (hidesLayer(now.current.hidden, layerOf(s))) return;
        wait = { s, extra: [...extra] };
        timer ??= setTimeout(flush, LIVE_MS);
      },
      laser(n, pts, end, dot) {
        postClass({ t: "laser", n, pts, end, dot });
      },
    };
    return () => {
      clearTimeout(timer);
      liveTap.now = null;
    };
  }, [on, round]);
}
