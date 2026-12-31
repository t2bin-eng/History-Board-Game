import type { TextMatch } from "./handMatch";
import type { HandLetters, Written } from "./handShapes";
import { runHandJob, type HandAnswer, type HandJob } from "./handWork";
import type { P2 } from "./hangul";

// 문장 맞대기·배우기 맡기기 (v1.7). 일꾼을 만들지 못하는 곳(오래된 웹뷰)에서는 이 자리에서 한다

let worker: Worker | null | undefined;
let last = 0;
const waiting = new Map<number, { job: HandJob; done: (a: HandAnswer) => void }>();

/** 일꾼을 못 쓴다: 기다리던 것은 여기서 마저 한다 */
function giveUp() {
  worker?.terminate();
  worker = null;
  const left = [...waiting.values()];
  waiting.clear();
  for (const { job, done } of left) done(runHandJob(job));
}

function start(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL("./hand.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; answer: HandAnswer }>) => {
      const w = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      w?.done(e.data.answer);
    };
    worker.onerror = giveUp;
  } catch {
    worker = null;
  }
  return worker;
}

function ask(job: HandJob): Promise<HandAnswer> {
  return new Promise((done) => {
    const w = start();
    if (!w) {
      setTimeout(() => done(runHandJob(job)), 30);
      return;
    }
    const id = ++last;
    waiting.set(id, { job, done });
    w.postMessage({ id, job });
  });
}

/** 따라 쓴 획들(칸 px)을 문장의 자모에 맞댄다 */
export const matchLater = async (text: string, strokes: P2[][]): Promise<TextMatch> => ((await ask({ kind: "match", text, strokes })) as { match: TextMatch }).match;

/** 맞댄 문장들에서 배운다. old: 전에 배운 것 (보탠다) */
export const learnLater = async (list: Written[], old: HandLetters | null) => (await ask({ kind: "learn", list, old })) as { all: HandLetters };

/** 화면을 닫으면 일꾼도 보낸다 (기다리던 답은 오지 않는다) */
export function endHandJobs() {
  worker?.terminate();
  worker = undefined;
  waiting.clear();
}
