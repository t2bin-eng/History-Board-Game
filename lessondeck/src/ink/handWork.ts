import { matchText, type TextMatch } from "./handMatch";
import { learnLetters, mergeLetters, type HandLetters, type Written } from "./handShapes";
import type { P2 } from "./hangul";

// 따라 쓴 문장 맞대기·배우기를 화면과 따로 (v1.7): 한 문장에 태블릿에서 1초 가까이 걸려 화면이 멈추지 않게 일꾼에서 한다

export type HandJob = { kind: "match"; text: string; strokes: P2[][] } | { kind: "learn"; list: Written[]; old: HandLetters | null };
/** 맞대기의 답 · 배우기의 답 (전에 배운 것에 보탠 것) */
export type HandAnswer = { match: TextMatch } | { all: HandLetters };

export function runHandJob(job: HandJob): HandAnswer {
  if (job.kind === "match") return { match: matchText(job.text, job.strokes) };
  const fresh = learnLetters(job.list);
  return { all: job.old ? mergeLetters(job.old, fresh) : fresh };
}
