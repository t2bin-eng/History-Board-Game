import { withoutFnArt, type Area } from "../doc/stickerFn";
import type { DocState } from "../doc/types";
import type { Stroke } from "../ink/types";
import { openDoc, releaseDoc, type OpenedDoc } from "../store/docStore";
import { regionCanvas } from "./pageSnapshot";

// 모아 보기 (v1.4): 여러 문서의 조각 그림을 차례로 그린다.
// 문서를 여는 것이 무거우므로 한 번에 하나만 열어 두고, 같은 문서의 것부터 이어서 그린다

export interface SnippetSpot {
  docId: string;
  page: { id: string };
  area: Area;
}

export interface LiveDoc {
  doc: DocState;
  inkOf: (pageId: string) => Stroke[];
}

interface Job {
  spot: SnippetSpot;
  width: number;
  done: (c: HTMLCanvasElement | null) => void;
}

export class Snippets {
  private open: { id: string; doc: OpenedDoc | null } | null = null;
  private queue: Job[] = [];
  private busy = false;
  private closed = false;
  private cache = new Map<string, Promise<string | null>>();
  private urls: string[] = [];

  /** live: 지금 편집 화면에 떠 있는 문서 (저장본 대신 그대로 쓴다) */
  constructor(private live?: LiveDoc) {}

  /** 조각 그림 주소 (같은 것은 한 번만 그린다) */
  image(spot: SnippetSpot, width: number): Promise<string | null> {
    const a = spot.area;
    const key = [spot.docId, spot.page.id, a.x, a.y, a.w, a.h, width].join(":");
    let p = this.cache.get(key);
    if (!p) {
      p = this.canvas(spot, width).then(async (c) => {
        if (!c) return null;
        const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/webp", 0.9));
        c.width = c.height = 0;
        if (!blob || this.closed) return null;
        const url = URL.createObjectURL(blob);
        this.urls.push(url);
        return url;
      });
      this.cache.set(key, p);
    }
    return p;
  }

  /** 조각을 폭 width의 캔버스로. 쓰고 나면 부른 쪽이 비운다 */
  canvas(spot: SnippetSpot, width: number): Promise<HTMLCanvasElement | null> {
    return new Promise((done) => {
      this.queue.push({ spot, width, done });
      void this.run();
    });
  }

  close() {
    this.closed = true;
    for (const j of this.queue.splice(0)) j.done(null);
    for (const u of this.urls) URL.revokeObjectURL(u);
    if (!this.busy) this.release();
  }

  private release() {
    if (this.open?.doc) releaseDoc(this.open.doc.doc);
    this.open = null;
  }

  private async source(docId: string): Promise<LiveDoc | null> {
    if (this.live?.doc.id === docId) return this.live;
    if (this.open?.id !== docId) {
      this.release();
      this.open = { id: docId, doc: await openDoc(docId).catch(() => null) };
    }
    const o = this.open?.doc;
    return o ? { doc: o.doc, inkOf: (id) => o.ink[id]?.present ?? [] } : null;
  }

  private async run() {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length && !this.closed) {
      const same = this.queue.findIndex((j) => j.spot.docId === this.open?.id || j.spot.docId === this.live?.doc.id);
      const [job] = this.queue.splice(Math.max(0, same), 1);
      let out: HTMLCanvasElement | null = null;
      try {
        const src = await this.source(job.spot.docId);
        const page = src?.doc.pages.find((p) => p.id === job.spot.page.id);
        if (src && page) out = await regionCanvas(withoutFnArt(page), src.doc, src.inkOf(page.id), job.spot.area, job.width);
      } catch (err) {
        console.error("조각을 그리지 못했습니다", err);
      }
      job.done(out);
    }
    this.busy = false;
    if (this.closed) this.release();
  }
}



