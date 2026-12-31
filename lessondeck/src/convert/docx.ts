import { layOut, printSheets, type Sheet } from "./sheets";
import { openStage, type Stage } from "./stage";
import { breathe, ConvertError, throwIfAborted, type Converted, type ConvertJob } from "./types";

/** 이만큼까지 넘치면 줄여서 한 쪽에 담는다 (글꼴이 달라 조금 길어진 것) */
const SQUEEZE = 1.14;

/** 워드 → 쪽 (docx-preview, Apache-2.0). 쪽 나눔은 워드가 마지막으로 저장한 자리를 따르고, 없으면 직접 나눈다 */
export async function docxToPdf(file: Blob, name: string, job: ConvertJob): Promise<Converted> {
  const lib = await import("docx-preview");
  const stage = await openStage(1600);
  try {
    try {
      await lib.renderAsync(file, stage.body, stage.doc.head, {
        inWrapper: false,
        useBase64URL: true,
        renderAltChunks: false,
        ignoreLastRenderedPageBreak: false,
        renderComments: false,
        renderChanges: false,
      });
    } catch (err) {
      console.warn("워드 문서를 읽지 못함", err);
      throw new ConvertError("워드 문서를 읽지 못했습니다 (암호가 걸렸거나 깨진 파일일 수 있습니다). PDF로 저장해 넣어 주세요.");
    }
    await stage.doc.fonts.ready;
    await breathe();
    const css = [...stage.doc.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n");
    fixNumbers(stage, css);

    const sheets: Sheet[] = [];
    for (const section of stage.body.querySelectorAll<HTMLElement>("section.docx")) {
      throwIfAborted(job.signal);
      sheets.push(...layOut(stage, section, SQUEEZE));
      await breathe();
    }
    if (!sheets.length) throw new ConvertError("빈 워드 문서입니다");
    return await printSheets(stage, sheets, css, name, job);
  } finally {
    stage.close();
  }
}

/**
 * 문단 번호(1. 가. ①)는 앞 문단까지 센 값이라, 쪽을 나누면 처음부터 다시 센다.
 * 문단마다 그 문단의 번호를 적어 두어 어디로 옮겨도 같은 번호가 나오게 한다.
 */
function fixNumbers(stage: Stage, css: string): void {
  const view = stage.doc.defaultView!;
  const now = new Map<string, number>();
  const pairs = (v: string) => [...v.matchAll(/([\w-]+)\s+(-?\d+)/g)].map((m) => [m[1], +m[2]] as const);
  const root = css.match(/:root\s*\{[^}]*counter-reset:\s*([^;}]+)/);
  for (const [k, v] of pairs(root?.[1] ?? "")) now.set(k, v);
  for (const p of stage.body.querySelectorAll<HTMLElement>('p[class*="-num-"]')) {
    for (const [k, v] of pairs(view.getComputedStyle(p).getPropertyValue("counter-set"))) now.set(k, v);
    const before = view.getComputedStyle(p, "::before");
    const step = new Map(pairs(before.counterIncrement));
    for (const [k, v] of step) now.set(k, (now.get(k) ?? 0) + v);
    const names = new Set([...before.content.matchAll(/counters?\(\s*([\w-]+)/g)].map((m) => m[1]));
    if (names.size) p.style.counterReset = [...names].map((k) => `${k} ${(now.get(k) ?? 0) - (step.get(k) ?? 0)}`).join(" ");
  }
}
