// 한글 글자의 본 (v1.7, SPEC 6장 "내 글씨 배우기"): 글자 → 자모 → 획순대로의 뼈대.
// 사람이 쓴 획을 자모로 가를 때 맞대어 볼 "보통 이렇게 쓴다"는 길일 뿐, 이 모양으로 고치는 데는 쓰지 않는다
// (고칠 때는 그 사람이 쓴 모양만 쓴다 — handShapes.ts).

export type P2 = [number, number];
/** 한 획의 길 (0~1 상자 안 꺾은선) */
export type Path = P2[];

/** 자모가 글자에서 놓인 자리: 초성 왼쪽(ㅏ 계열)·초성 위(ㅗ 계열) · 중성 · 종성 · 숫자 등 홀로 선 것 */
export type JamoRole = "L" | "T" | "V" | "B" | "S";

export interface JamoPart {
  jamo: string;
  role: JamoRole;
  /** 글자 상자 안의 자리 [x0, y0, x1, y1] */
  box: [number, number, number, number];
  /** 획순이 여럿이면 모두 (첫째가 가장 흔한 것) */
  ways: Path[][];
}

const CHO = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"];
const JUNG = [..."ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"];
const JONG = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];

/** "한" → ["ㅎ", "ㅏ", "ㄴ"]. 한글 글자가 아니면 null */
export function splitSyllable(ch: string): [string, string, string] | null {
  const c = ch.codePointAt(0)! - 0xac00;
  if (!(c >= 0 && c < 11172)) return null;
  return [CHO[Math.floor(c / 588)], JUNG[Math.floor((c % 588) / 28)], JONG[c % 28]];
}

// ── 자음 ──

const h = (y: number, x0 = 0, x1 = 1): Path => [
  [x0, y],
  [x1, y],
];
const v = (x: number, y0 = 0, y1 = 1): Path => [
  [x, y0],
  [x, y1],
];

/** 동그라미: 시작 각(도, 0 = 오른쪽·90 = 위)에서 한 바퀴. ccw = 시계 반대 (보통 ㅇ 쓰는 방향) */
function ring(cx: number, cy: number, rx: number, ry: number, from = 90, ccw = true): Path {
  const out: Path = [];
  for (let i = 0; i <= 16; i++) {
    const a = ((from + (ccw ? 1 : -1) * i * 22.5) * Math.PI) / 180;
    out.push([cx + Math.cos(a) * rx, cy - Math.sin(a) * ry]);
  }
  return out;
}

const NIEUN: Path = [
  [0, 0],
  [0, 1],
  [1, 1],
];
/** ㅏ 왼쪽의 ㄱ은 비스듬히 내려오고, ㅗ 위·받침의 ㄱ은 곧게 내려온다 */
const giyeok = (slant: boolean): Path =>
  slant
    ? [
        [0, 0],
        [1, 0],
        [0.75, 0.55],
        [0.1, 1],
      ]
    : [
        [0, 0],
        [1, 0],
        [0.95, 1],
      ];

const RINGS: Path[] = [ring(0.5, 0.5, 0.5, 0.5, 100), ring(0.5, 0.5, 0.5, 0.5, 50), ring(0.5, 0.5, 0.5, 0.5, 160), ring(0.5, 0.5, 0.5, 0.5, 90, false)];

/** ㅈ의 몸 (꼭지 아래 y0부터) */
const jieut = (y0: number): Path[][] => {
  const w = (y: number) => y0 + (1 - y0) * y;
  return [
    [
      [
        [0.08, w(0)],
        [0.9, w(0)],
        [0.5, w(0.45)],
        [0, w(1)],
      ],
      [
        [0.5, w(0.42)],
        [1, w(1)],
      ],
    ],
    [
      h(w(0), 0.08, 0.92),
      [
        [0.5, w(0.05)],
        [0.45, w(0.45)],
        [0, w(1)],
      ],
      [
        [0.48, w(0.42)],
        [1, w(1)],
      ],
    ],
  ];
};

/** 꼭지: 세운 것·누인 것·비스듬한 것 */
const TICKS = (y1: number): Path[] => [
  [
    [0.42, 0],
    [0.6, y1],
  ],
  h(y1 * 0.4, 0.3, 0.7),
  v(0.5, 0, y1),
];

function consonant(j: string, role: JamoRole): Path[][] {
  switch (j) {
    case "ㄱ":
      return [[giyeok(role === "L")]];
    case "ㄴ":
      return [[NIEUN]];
    case "ㄷ":
      return [[h(0), NIEUN]];
    case "ㄹ":
      return [
        [
          [
            [0, 0],
            [1, 0],
            [1, 0.5],
          ],
          h(0.5),
          [
            [0, 0.5],
            [0, 1],
            [1, 1],
          ],
        ],
      ];
    case "ㅁ":
      return [
        [
          v(0),
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
          h(1),
        ],
        [
          NIEUN,
          [
            [0, 0],
            [1, 0],
            [1, 1],
          ],
        ],
        // 한 획으로 네모
        [
          [
            [0, 0],
            [0, 1],
            [1, 1],
            [1, 0],
            [0, 0],
          ],
        ],
      ];
    case "ㅂ": {
      // 왼쪽에서 바닥을 돌아 오른쪽 위로 한 번에
      const cup: Path = [
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
      ];
      return [
        [v(0), v(1), h(0.5), h(1)],
        [NIEUN, v(1), h(0.5)],
        [v(0), h(0.5), v(1), h(1)],
        [NIEUN, h(0.5), v(1)],
        [cup, h(0.5)],
        // 다 이어서: 오른쪽 위에서 되돌아 내려와 가운데 줄
        [[...cup, [1, 0.5], [0, 0.5]]],
      ];
    }
    case "ㅅ":
      return [
        [
          [
            [0.52, 0],
            [0.42, 0.45],
            [0, 1],
          ],
          [
            [0.45, 0.4],
            [1, 1],
          ],
        ],
      ];
    case "ㅇ":
      return RINGS.map((r) => [r]);
    case "ㅈ":
      return jieut(0);
    case "ㅊ":
      return TICKS(0.16).flatMap((t) => jieut(0.24).map((w) => [t, ...w]));
    case "ㅋ":
      return [
        [giyeok(role === "L"), h(0.48, 0.05, 0.85)],
        [h(0.48, 0.05, 0.85), giyeok(role === "L")],
      ];
    case "ㅌ":
      return [
        [h(0), h(0.5), NIEUN],
        [h(0), NIEUN, h(0.5)],
        [
          [
            [1, 0],
            [0, 0],
            [0, 1],
            [1, 1],
          ],
          h(0.5),
        ],
      ];
    case "ㅍ":
      return [
        [h(0), v(0.3), v(0.7), h(1)],
        [
          h(0),
          v(0.3),
          [
            [0.7, 0],
            [0.7, 1],
            [1, 1],
          ],
        ],
      ];
    case "ㅎ":
      return TICKS(0.15).flatMap((t) => RINGS.map((r) => [t, h(0.3), r.map(([x, y]): P2 => [0.18 + x * 0.64, 0.44 + y * 0.56])]));
    default:
      return [];
  }
}

const DOUBLES: Record<string, [string, string]> = { "ㄲ": ["ㄱ", "ㄱ"], "ㄸ": ["ㄷ", "ㄷ"], "ㅃ": ["ㅂ", "ㅂ"], "ㅆ": ["ㅅ", "ㅅ"], "ㅉ": ["ㅈ", "ㅈ"], "ㄳ": ["ㄱ", "ㅅ"], "ㄵ": ["ㄴ", "ㅈ"], "ㄶ": ["ㄴ", "ㅎ"], "ㄺ": ["ㄹ", "ㄱ"], "ㄻ": ["ㄹ", "ㅁ"], "ㄼ": ["ㄹ", "ㅂ"], "ㄽ": ["ㄹ", "ㅅ"], "ㄾ": ["ㄹ", "ㅌ"], "ㄿ": ["ㄹ", "ㅍ"], "ㅀ": ["ㄹ", "ㅎ"], "ㅄ": ["ㅂ", "ㅅ"] };

// ── 모음 ──

const VOWELS: Record<string, Path[][]> = {
  "ㅏ": [[v(0), h(0.45)]],
  "ㅑ": [[v(0), h(0.33), h(0.6)]],
  "ㅓ": [[h(0.45), v(1)]],
  "ㅕ": [[h(0.33), h(0.6), v(1)]],
  "ㅗ": [[v(0.5, 0, 0.95), h(1)]],
  "ㅛ": [[v(0.3, 0, 0.95), v(0.7, 0, 0.95), h(1)]],
  "ㅜ": [[h(0), v(0.5)]],
  "ㅠ": [[h(0), v(0.3), v(0.7)]],
  "ㅡ": [[h(0.5)]],
  "ㅣ": [[v(0.5)]],
  "ㅐ": [
    [v(0), h(0.45), v(1)],
    [v(0), v(1), h(0.45)],
  ],
  "ㅒ": [
    [v(0), h(0.33), h(0.6), v(1)],
    [v(0), v(1), h(0.33), h(0.6)],
  ],
  "ㅔ": [[h(0.45, 0, 0.55), v(0.55), v(1)]],
  "ㅖ": [[h(0.33, 0, 0.55), h(0.6, 0, 0.55), v(0.55), v(1)]],
};
/** 겹모음: 아래 가로 모음 + 오른쪽 세로 모음 */
const MIXED: Record<string, [string, string]> = { "ㅘ": ["ㅗ", "ㅏ"], "ㅙ": ["ㅗ", "ㅐ"], "ㅚ": ["ㅗ", "ㅣ"], "ㅝ": ["ㅜ", "ㅓ"], "ㅞ": ["ㅜ", "ㅔ"], "ㅟ": ["ㅜ", "ㅣ"], "ㅢ": ["ㅡ", "ㅣ"] };
const FLAT = "ㅗㅛㅜㅠㅡ";
/** 획이 둘 이상 가로로 놓이는 세로 모음은 넓게 */
const WIDE = "ㅐㅒㅔㅖ";

// ── 숫자·부호 ──

const S = (...p: P2[]): Path => p;
const DIGITS: Record<string, Path[][]> = {
  "0": [[ring(0.5, 0.5, 0.5, 0.5, 100)], [ring(0.5, 0.5, 0.5, 0.5, 50)], [ring(0.5, 0.5, 0.5, 0.5, 90, false)]],
  "1": [[v(0.5)], [S([0, 0.25], [0.6, 0], [0.6, 1])]],
  "2": [[S([0.05, 0.25], [0.3, 0.02], [0.75, 0.03], [0.95, 0.25], [0.7, 0.55], [0, 1], [1, 1])]],
  "3": [[S([0.1, 0.1], [0.5, 0], [0.9, 0.2], [0.75, 0.42], [0.4, 0.48], [0.8, 0.55], [1, 0.75], [0.7, 0.98], [0.3, 1], [0, 0.88])]],
  "4": [
    [S([0.55, 0], [0, 0.65], [1, 0.65]), v(0.7, 0.35, 1)],
    [S([0.1, 0], [0, 0.55], [0.95, 0.55]), v(0.7, 0, 1)],
  ],
  "5": [
    [S([0.15, 0], [0.08, 0.45], [0.5, 0.35], [0.95, 0.55], [0.9, 0.85], [0.5, 1], [0, 0.92]), h(0, 0.15, 0.95)],
    [S([0.95, 0], [0.2, 0], [0.08, 0.45], [0.5, 0.35], [0.95, 0.55], [0.9, 0.85], [0.5, 1], [0, 0.92])],
  ],
  "6": [[S([0.7, 0], [0.2, 0.35], [0, 0.7], [0.2, 0.97], [0.6, 1], [0.95, 0.8], [0.8, 0.55], [0.4, 0.5], [0.05, 0.7])]],
  "7": [
    [S([0, 0], [1, 0], [0.4, 1])],
    [S([0, 0.25], [0, 0], [1, 0], [0.5, 1])],
    [v(0, 0, 0.25), S([0, 0], [1, 0], [0.5, 1])],
  ],
  "8": [[S([0.85, 0.12], [0.5, 0], [0.1, 0.18], [0.3, 0.42], [0.8, 0.62], [0.95, 0.85], [0.5, 1], [0.05, 0.85], [0.25, 0.6], [0.75, 0.38], [0.88, 0.15])]],
  "9": [[S([0.95, 0.2], [0.5, 0], [0.05, 0.22], [0.3, 0.5], [0.8, 0.42], [0.95, 0.15], [0.9, 0.6], [0.7, 1])], [ring(0.45, 0.25, 0.45, 0.25, 20), S([0.92, 0.2], [0.85, 0.7], [0.7, 1])]],
  "(": [[S([1, 0], [0.1, 0.35], [0.1, 0.65], [1, 1])]],
  ")": [[S([0, 0], [0.9, 0.35], [0.9, 0.65], [0, 1])]],
};

const inBox = (path: Path, [x0, y0, x1, y1]: readonly number[]): Path => path.map(([x, y]) => [x0 + (x1 - x0) * x, y0 + (y1 - y0) * y]);

/** 자음 하나(겹자음은 둘을 나란히)의 획순들 */
function consonantWays(j: string, role: JamoRole): Path[][] {
  const two = DOUBLES[j];
  if (!two) return consonant(j, role);
  const a = consonant(two[0], role);
  const b = consonant(two[1], role);
  // 겹자음의 두 짝은 같은 사람이 같은 획순으로 쓴다: 짝짓기를 다 해 보지 않고 흔한 것끼리
  const n = Math.max(a.length, b.length);
  return Array.from({ length: n }, (_, i) => [...a[Math.min(i, a.length - 1)].map((p) => inBox(p, [0, 0, 0.44, 1])), ...b[Math.min(i, b.length - 1)].map((p) => inBox(p, [0.56, 0, 1, 1]))]);
}

/** 글자 하나의 자모들 (쓰는 차례대로). 띄어쓰기·모르는 부호는 빈 목록 */
export function glyphParts(ch: string): JamoPart[] {
  const s = splitSyllable(ch);
  if (!s) {
    const d = DIGITS[ch];
    return d ? [{ jamo: ch, role: "S", box: [0, 0, 1, 1], ways: d }] : [];
  }
  const [cho, jung, jong] = s;
  const mixed = MIXED[jung];
  const flat = FLAT.includes(jung);
  // 받침이 있으면 위쪽 62%에 초성·중성
  const H = jong ? 0.62 : 1;
  const out: JamoPart[] = [];
  const bot: [number, number, number, number] = [0.12, 0.7, 0.92, 1];
  if (flat) {
    const tall = jung === "ㅡ" ? 0.62 : jung === "ㅗ" || jung === "ㅛ" ? 0.55 : 0.5;
    out.push({ jamo: cho, role: "T", box: [0.18, 0, 0.82, H * tall], ways: consonantWays(cho, "T") });
    const box: JamoPart["box"] = jung === "ㅡ" ? [0, H * 0.9, 1, H * 0.98] : jung === "ㅗ" || jung === "ㅛ" ? [0, H * 0.6, 1, H * 0.95] : [0, H * 0.65, 1, jong ? H * 1.02 : 1];
    out.push({ jamo: jung, role: "V", box, ways: VOWELS[jung] });
  } else if (mixed) {
    out.push({ jamo: cho, role: "T", box: [0.08, 0, 0.6, H * 0.5], ways: consonantWays(cho, "T") });
    const low: JamoPart["box"] = mixed[0] === "ㅡ" ? [0, H * 0.72, 0.7, H * 0.8] : mixed[0] === "ㅗ" ? [0, H * 0.55, 0.68, H * 0.85] : [0, H * 0.62, 0.68, H * 0.98];
    const side: JamoPart["box"] = [WIDE.includes(mixed[1]) ? 0.68 : 0.78, 0, mixed[1] === "ㅣ" ? 0.92 : 1, H];
    out.push({ jamo: mixed[0], role: "V", box: low, ways: VOWELS[mixed[0]] });
    out.push({ jamo: mixed[1], role: "V", box: side, ways: VOWELS[mixed[1]] });
  } else {
    out.push({ jamo: cho, role: "L", box: [0, H * 0.08, 0.55, H * 0.88], ways: consonantWays(cho, "L") });
    const x0 = jung === "ㅣ" ? 0.75 : WIDE.includes(jung) ? 0.62 : jung === "ㅓ" || jung === "ㅕ" ? 0.58 : 0.72;
    out.push({ jamo: jung, role: "V", box: [x0, 0, 1, H], ways: VOWELS[jung] });
  }
  if (jong) out.push({ jamo: jong, role: "B", box: bot, ways: consonantWays(jong, "B") });
  return out;
}

/** 자모 하나가 보통 몇 획인지 (가장 적은 획순 ~ 가장 많은 획순) */
export const partStrokes = (p: JamoPart): [number, number] => [Math.min(...p.ways.map((w) => w.length)), Math.max(...p.ways.map((w) => w.length))];

/** 결과 판에 늘어놓을 차례 */
export const JAMO_ORDER = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎㅏㅐㅑㅒㅓㅔㅕㅖㅗㅛㅜㅠㅡㅣ"];
