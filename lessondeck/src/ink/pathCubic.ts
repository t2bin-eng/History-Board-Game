// SVG 경로를 절대 좌표 M · L · C · Z만으로 (v0.58 PDF 내보내기, SPEC 5장 "PDF 내보내기").
// pdf-lib의 SVG 경로 읽기는 2차 곡선(Q·T)을 다르게 그린다 — Q를 첫 조절점이 시작점인 3차 곡선(PDF `v`)으로 바꾸고,
// T가 이어지면 앞 조절점을 잘못 되비춘다. 필기 외곽선(M Q T … Z)은 이것을 쓰므로 여기서 정확한 3차 곡선으로 바꿔 넘긴다.
// 2차 → 3차: 시작 P0, 조절 Q, 끝 P1이면 C (P0 + 2/3(Q − P0)), (P1 + 2/3(Q − P1)), P1 — 같은 곡선이다.

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0 };
const TOKEN = /([A-Za-z])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;

const fmt = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

/** 경로를 M·L·C·Z만으로 (알 수 없는 명령(호 A 등)이 있으면 그 뒤는 버린다) */
export function toCubicPath(d: string): string {
  const out: string[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  /** 앞 곡선의 조절점 (S·T가 되비출 것): 3차의 둘째 조절점 / 2차의 조절점 */
  let cubicCtl: [number, number] | null = null;
  let quadCtl: [number, number] | null = null;
  let cmd = "";
  let args: number[] = [];
  const tokens = d.match(TOKEN) ?? [];
  let bad = false;

  const run = (c: string, a: number[]) => {
    const rel = c !== c.toUpperCase();
    const C = c.toUpperCase();
    const ox = rel ? cx : 0;
    const oy = rel ? cy : 0;
    let nextCubic: [number, number] | null = null;
    let nextQuad: [number, number] | null = null;
    switch (C) {
      case "M":
        cx = a[0] + ox;
        cy = a[1] + oy;
        sx = cx;
        sy = cy;
        out.push(`M${fmt(cx)} ${fmt(cy)}`);
        break;
      case "L":
        cx = a[0] + ox;
        cy = a[1] + oy;
        out.push(`L${fmt(cx)} ${fmt(cy)}`);
        break;
      case "H":
        cx = a[0] + ox;
        out.push(`L${fmt(cx)} ${fmt(cy)}`);
        break;
      case "V":
        cy = a[0] + (rel ? cy : 0);
        out.push(`L${fmt(cx)} ${fmt(cy)}`);
        break;
      case "C": {
        const [x1, y1, x2, y2, x, y] = [a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy, a[4] + ox, a[5] + oy];
        out.push(`C${fmt(x1)} ${fmt(y1)} ${fmt(x2)} ${fmt(y2)} ${fmt(x)} ${fmt(y)}`);
        nextCubic = [x2, y2];
        cx = x;
        cy = y;
        break;
      }
      case "S": {
        const [x1, y1] = cubicCtl ? [2 * cx - cubicCtl[0], 2 * cy - cubicCtl[1]] : [cx, cy];
        const [x2, y2, x, y] = [a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy];
        out.push(`C${fmt(x1)} ${fmt(y1)} ${fmt(x2)} ${fmt(y2)} ${fmt(x)} ${fmt(y)}`);
        nextCubic = [x2, y2];
        cx = x;
        cy = y;
        break;
      }
      case "Q":
      case "T": {
        const [qx, qy] = C === "Q" ? [a[0] + ox, a[1] + oy] : quadCtl ? [2 * cx - quadCtl[0], 2 * cy - quadCtl[1]] : [cx, cy];
        const [x, y] = C === "Q" ? [a[2] + ox, a[3] + oy] : [a[0] + ox, a[1] + oy];
        const x1 = cx + (2 / 3) * (qx - cx);
        const y1 = cy + (2 / 3) * (qy - cy);
        const x2 = x + (2 / 3) * (qx - x);
        const y2 = y + (2 / 3) * (qy - y);
        out.push(`C${fmt(x1)} ${fmt(y1)} ${fmt(x2)} ${fmt(y2)} ${fmt(x)} ${fmt(y)}`);
        nextQuad = [qx, qy];
        cx = x;
        cy = y;
        break;
      }
      case "Z":
        out.push("Z");
        cx = sx;
        cy = sy;
        break;
    }
    cubicCtl = nextCubic;
    quadCtl = nextQuad;
  };

  for (const t of tokens) {
    if (bad) break;
    if (/[A-Za-z]/.test(t)) {
      if (cmd && ARGS[cmd.toUpperCase()] === 0) run(cmd, []);
      cmd = t;
      args = [];
      if (ARGS[t.toUpperCase()] === undefined) bad = true;
      continue;
    }
    if (!cmd) continue;
    args.push(Number(t));
    const need = ARGS[cmd.toUpperCase()];
    if (need > 0 && args.length === need) {
      run(cmd, args);
      args = [];
      // 이어지는 숫자: M 뒤는 L, 나머지는 같은 명령
      if (cmd === "M") cmd = "L";
      else if (cmd === "m") cmd = "l";
    }
  }
  if (!bad && cmd && ARGS[cmd.toUpperCase()] === 0) run(cmd, []);
  return out.join("");
}
