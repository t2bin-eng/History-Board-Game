import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { frictionLoop, kindOf, rms, SOUND_KINDS, tapSound, TEXTURE_RMS } from "./penTexture";
import { readPenSound, toneOf } from "./penSound";

const RATE = 48000;
/** 1초에 0을 지나는 횟수 — 높은 소리일수록 많다 */
const crossings = (x: Float32Array) => {
  let n = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 !== x[i] < 0) n++;
  return (n / x.length) * RATE;
};

describe("필기구 소리의 결 (v1.10)", () => {
  const loops = Object.fromEntries(SOUND_KINDS.map((k) => [k, frictionLoop(k, RATE)]));

  it("펜 종류마다 제 소리: 펜촉이 없으면 볼펜", () => {
    expect(kindOf("pen")).toBe("ball");
    expect(kindOf("pen", "pencil")).toBe("pencil");
    expect(kindOf("highlighter", "pencil")).toBe("highlighter");
    expect(kindOf("eraser")).toBe("eraser");
  });

  it("크기가 고르고 찌그러지지 않는다", () => {
    for (const k of SOUND_KINDS) {
      expect(rms(loops[k])).toBeGreaterThan(TEXTURE_RMS * 0.8);
      expect(rms(loops[k])).toBeLessThan(TEXTURE_RMS * 1.1);
      expect(Math.max(...loops[k].map(Math.abs))).toBeLessThan(0.9);
    }
  });

  it("이어 도는 자리에서 튀지 않는다", () => {
    for (const k of SOUND_KINDS) {
      const x = loops[k];
      let jump = 0;
      for (let i = 1; i < x.length; i++) jump = Math.max(jump, Math.abs(x[i] - x[i - 1]));
      expect(Math.abs(x[0] - x[x.length - 1])).toBeLessThan(jump);
      // 이은 자리 둘레의 크기도 다른 곳과 비슷하다
      const near = rms(x, 0, RATE * 0.08);
      expect(near).toBeGreaterThan(rms(x) * 0.5);
      expect(near).toBeLessThan(rms(x) * 1.8);
    }
  });

  it("지우개가 가장 낮고, 형광펜·볼펜, 연필·만년필 차례로 높다", () => {
    const c = Object.fromEntries(SOUND_KINDS.map((k) => [k, crossings(loops[k])]));
    expect(c.eraser).toBeLessThan(c.highlighter);
    expect(c.highlighter).toBeLessThan(c.pencil);
    expect(c.ball).toBeLessThan(c.calligraphy);
    expect(c.calligraphy).toBeLessThan(c.pencil);
    expect(c.calligraphy).toBeLessThan(c.fountain);
  });

  it("톡은 짧고 0에서 시작해 0으로 끝난다", () => {
    for (const k of SOUND_KINDS) {
      const x = tapSound(k, RATE);
      expect(x.length / RATE).toBeLessThan(0.15);
      expect(Math.abs(x[0])).toBeLessThan(0.02);
      expect(Math.abs(x[x.length - 1])).toBeLessThan(0.02);
    }
  });
});

describe("빠르기와 힘", () => {
  it("멈추면 소리가 없고, 빠르고 세게 쓸수록 크고 밝다", () => {
    for (const k of SOUND_KINDS) {
      expect(toneOf(k, 0, 1).gain).toBe(0);
      const slow = toneOf(k, 150, 0.4);
      const fast = toneOf(k, 600, 0.4);
      expect(fast.gain).toBeGreaterThan(slow.gain);
      expect(fast.cutoff).toBeGreaterThan(slow.cutoff);
      expect(fast.rate).toBeGreaterThan(slow.rate);
      expect(toneOf(k, 600, 0.9).gain).toBeGreaterThan(fast.gain);
      // 아무리 빨라도 끝이 있다
      expect(toneOf(k, 50000, 1).gain).toBeLessThan(0.8);
    }
  });
  it("힘을 모르는 펜은 보통 힘으로", () => {
    expect(toneOf("ball", 400, 0)).toEqual(toneOf("ball", 400, 0.5));
    expect(toneOf("ball", 400, NaN)).toEqual(toneOf("ball", 400, 0.5));
  });
});

describe("설정", () => {
  it("처음에는 꺼짐·보통, 틀린 값은 그 값만 처음으로", () => {
    expect(readPenSound(null)).toEqual({ on: false, level: "mid" });
    expect(readPenSound('{"on":true,"level":"loud"}')).toEqual({ on: true, level: "loud" });
    expect(readPenSound('{"on":"yes","level":"soft"}')).toEqual({ on: false, level: "soft" });
    expect(readPenSound('{"on":true,"level":9}')).toEqual({ on: true, level: "mid" });
    expect(readPenSound("{")).toEqual({ on: false, level: "mid" });
  });
});

describe("소리 내기", () => {
  let made: string[];
  beforeEach(() => {
    made = [];
    vi.resetModules();
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    const param = () => ({ value: 0, setTargetAtTime: (v: number) => made.push(v > 0 ? "값" : "0"), cancelScheduledValues: () => {} });
    const node = (extra: object = {}) => ({ connect: (n: unknown) => n, disconnect: () => {}, ...extra });
    class FakeContext {
      state = "running";
      sampleRate = 8000;
      currentTime = 1;
      destination = node();
      createGain = () => node({ gain: param() });
      createBiquadFilter = () => node({ frequency: param(), Q: param(), type: "" });
      createBuffer = (_: number, n: number) => ({ duration: n / 8000, getChannelData: () => new Float32Array(n) });
      createBufferSource = () => node({ playbackRate: param(), start: () => made.push("시작"), stop: () => made.push("끝") });
      resume = async () => {};
      suspend = async () => {};
    }
    vi.stubGlobal("AudioContext", FakeContext);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("켜야 나고, 획마다 시작하고 끝난다", async () => {
    const m = await import("./penSound");
    m.penSoundDown("ball", 0, 0, 0);
    m.penSoundMove(10, 0, 16, 0.5);
    m.penSoundUp();
    expect(made).toEqual([]);
    m.setPenSound({ on: true });
    expect(JSON.parse(localStorage.getItem("lessondeck.penSound")!)).toEqual({ on: true, level: "mid" });
    m.penSoundDown("ball", 0, 0, 0);
    m.penSoundMove(10, 0, 16, 0.5);
    m.penSoundUp();
    // 스침 하나 + 톡 하나
    expect(made.filter((x) => x === "시작")).toHaveLength(2);
    expect(made.filter((x) => x === "끝")).toHaveLength(1);
    expect(made).toContain("값");
  });

  it("강의 모드·녹음 중에는 나지 않고, 까닭이 모두 없어져야 다시 난다", async () => {
    const m = await import("./penSound");
    m.setPenSound({ on: true });
    m.penSoundDown("pencil", 0, 0, 0);
    m.quietPenSound("lecture", true);
    expect(made.filter((x) => x === "끝")).toHaveLength(1);
    m.quietPenSound("rec", true);
    m.quietPenSound("lecture", false);
    made.length = 0;
    m.penSoundDown("pencil", 0, 0, 0);
    expect(made).toEqual([]);
    m.quietPenSound("rec", false);
    m.penSoundDown("pencil", 0, 0, 0);
    expect(made).toContain("시작");
  });

  it("소리 장치가 없는 기기에서도 쓰기에는 탈이 없다", async () => {
    vi.stubGlobal("AudioContext", undefined);
    const m = await import("./penSound");
    m.setPenSound({ on: true });
    expect(() => {
      m.penSoundDown("eraser", 0, 0, 0);
      m.penSoundMove(5, 5, 20, 0.5);
      m.penSoundUp();
      m.previewPenSound("eraser");
    }).not.toThrow();
  });
});
