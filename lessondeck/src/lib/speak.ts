import { registerPlugin } from "@capacitor/core";
import { isNativeApp, showToast } from "./platform";

// 영어 발음 듣기 (v1.12): 기기의 음성 합성으로 읽는다 (안드로이드 앱은 SpeakPlugin, 브라우저는 speechSynthesis).
// 소리 파일을 받거나 읽은 말을 저장하지 않는다

interface SpeakPlugin {
  speak(options: { text: string; rate?: number }): Promise<void>;
  stop(): Promise<void>;
}
const Speak = registerPlugin<SpeakPlugin>("Speak");

export const canSpeak = isNativeApp || (typeof window !== "undefined" && "speechSynthesis" in window);

const WHY: Record<string, string> = {
  NO_ENGINE: "태블릿에 글자를 읽어 주는 음성이 없습니다. 설정 › 접근성 › 글자 읽어주기(TTS)에서 켜 주세요",
  NO_VOICE: "태블릿에 영어 음성이 없습니다. 설정 › 접근성 › 글자 읽어주기(TTS)에서 영어 음성을 받아 주세요",
};

/** 영어 목소리 고르기: 미국 영어 먼저, 그 가운데 기기 안의 것 먼저 */
function voice(): SpeechSynthesisVoice | undefined {
  const en = speechSynthesis.getVoices().filter((v) => /^en\b/i.test(v.lang.replace("_", "-")));
  const score = (v: SpeechSynthesisVoice) => (/^en[-_]us/i.test(v.lang) ? 2 : 0) + (v.localService ? 1 : 0);
  return en.sort((a, b) => score(b) - score(a))[0];
}

/** quiet: 읽지 못해도 알리지 않기 (카드를 넘길 때마다 저절로 읽는 것) */
export async function speak(text: string, quiet = false): Promise<void> {
  const t = text.trim();
  if (!t) return;
  if (isNativeApp) {
    try {
      await Speak.speak({ text: t });
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      if (!quiet) showToast(WHY[code] ?? "소리 내어 읽지 못했습니다");
    }
    return;
  }
  if (!canSpeak) {
    if (!quiet) showToast("이 브라우저는 소리 내어 읽지 못합니다");
    return;
  }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t);
  u.lang = "en-US";
  u.rate = 0.95;
  const v = voice();
  if (v) u.voice = v;
  speechSynthesis.speak(u);
}

export function hush(): void {
  if (isNativeApp) void Speak.stop().catch(() => undefined);
  else if (canSpeak) speechSynthesis.cancel();
}
