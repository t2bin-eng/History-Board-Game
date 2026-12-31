import { plainStrokes, type JamoForm } from "./handShapes";

// 배운 글씨를 말로 (v1.7, SPEC 6장 "내 글씨 배우기" — 결과 화면 "이렇게 쓰시는군요")

export const BASE_CONSONANTS = [..."ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ"];
export const BASE_VOWELS = [..."ㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ"];
export const DIGITS = [..."0123456789"];

const isConsonant = (j: string) => j >= "ㄱ" && j <= "ㅎ";
const isVowel = (j: string) => j >= "ㅏ" && j <= "ㅣ";
export type JamoGroup = "자음" | "모음" | "숫자·부호";
export const jamoGroup = (j: string): JamoGroup => (isConsonant(j) ? "자음" : isVowel(j) ? "모음" : "숫자·부호");

/** 을/를: 자음 이름은 모두 받침으로 끝난다(히읗), 모음은 받침이 없다. 숫자는 읽는 대로 */
export const jamoObject = (j: string): string => `${j}${isConsonant(j) || /[0136780]/.test(j) ? "을" : "를"}`;
/** 은/는 */
const jamoTopic = (j: string): string => `${j}${isConsonant(j) || /[0136780]/.test(j) ? "은" : "는"}`;

/** 고른 정도를 말로 */
export function evenWord(even: number): string {
  return even >= 0.85 ? "늘 비슷하게 쓰시네요" : even >= 0.7 ? "대체로 고르게 쓰시네요" : "쓸 때마다 모양이 조금씩 달라요";
}

/** 자모 하나의 버릇 말 (몇 획으로 쓰는지 · 고른 정도 · 옆 자모와 잇기) */
export function jamoHabits(f: JamoForm): string[] {
  const plain = plainStrokes(f.jamo);
  const out: string[] = [];
  if (f.strokes < plain) out.push(`보통 ${plain}획인 ${jamoObject(f.jamo)} ${f.strokes === 1 ? "한 획" : `${f.strokes}획`}으로 이어 쓰시네요`);
  else if (f.strokes > plain) out.push(`${jamoObject(f.jamo)} ${f.strokes}획으로 나누어 쓰시네요 (보통 ${plain}획)`);
  else if (plain > 1) out.push(`${jamoTopic(f.jamo)} 또박또박 ${plain}획으로 쓰시네요`);
  if (f.even !== undefined) out.push(`${evenWord(f.even)}${f.even >= 0.7 ? ` (고르기 ${Math.round(f.even * 100)}%)` : ""}`);
  if (f.joined && f.joined * 2 >= f.n && f.n > 1) out.push(`옆 자모와 이어 쓰실 때가 많아요 (${f.n}번 중 ${f.joined}번)`);
  return out;
}

/** 한눈에: 이어 쓰는 자모들 (맨 위 줄) */
export function joinedJamo(jamo: readonly JamoForm[]): string[] {
  return jamo.filter((f) => f.strokes < plainStrokes(f.jamo) && jamoGroup(f.jamo) !== "숫자·부호").map((f) => f.jamo);
}
