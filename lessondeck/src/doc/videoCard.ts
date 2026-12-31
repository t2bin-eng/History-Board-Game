// 장면 그림이 없는 동영상·소리의 카드 (v0.82): 어두운 바탕에 이름과 사이트 (가운데는 재생 표시 ▶가 얹힌다)

export interface VideoCard {
  title: string;
  /** 사이트 이름이나 "소리" */
  sub?: string;
  audio?: boolean;
  /** 가로÷세로 (기본 16:9) */
  aspect?: number;
}

const FONT = '"Pretendard Variable", Pretendard, "Noto Sans KR", system-ui, sans-serif';

/** 긴 변 1280px 그림으로 그린다 */
export function drawVideoCard({ title, sub, audio, aspect = 16 / 9 }: VideoCard): HTMLCanvasElement {
  const a = Math.min(4, Math.max(0.3, aspect));
  const W = Math.round(a >= 1 ? 1280 : 1280 * a);
  const H = Math.round(a >= 1 ? 1280 / a : 1280);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const u = Math.min(W, H) / 720;

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, audio ? "#2b3a67" : "#26303f");
  bg.addColorStop(1, audio ? "#5b3f7a" : "#121820");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  if (audio) {
    // 소리 물결: 가운데(재생 표시 자리)는 낮게
    ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
    const n = Math.floor(W / (22 * u));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const away = Math.min(1, Math.abs(t - 0.5) * 4);
      const h = (30 + 150 * away * Math.abs(Math.sin(i * 1.7) * 0.6 + Math.sin(i * 0.53) * 0.4)) * u;
      ctx.beginPath();
      ctx.roundRect(t * W - 5 * u, H * 0.46 - h / 2, 10 * u, h, 5 * u);
      ctx.fill();
    }
  }

  // 이름: 아래쪽 왼쪽, 두 줄까지
  const pad = 56 * u;
  const size = 46 * u;
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 ${size}px ${FONT}`;
  const lines = wrap(ctx, title.trim() || "동영상", W - pad * 2, 2);
  let y = H - pad - (lines.length - 1) * size * 1.3;
  if (sub) {
    ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
    ctx.font = `600 ${28 * u}px ${FONT}`;
    ctx.fillText(sub, pad, y - size * 1.35);
    ctx.font = `700 ${size}px ${FONT}`;
  }
  ctx.fillStyle = "#ffffff";
  for (const line of lines) {
    ctx.fillText(line, pad, y);
    y += size * 1.3;
  }
  return canvas;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, limit: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text.replace(/\s+/g, " ")) {
    if (ctx.measureText(line + ch).width <= max) {
      line += ch;
      continue;
    }
    if (lines.length === limit - 1) {
      while (line && ctx.measureText(`${line}…`).width > max) line = line.slice(0, -1);
      return [...lines, `${line.trimEnd()}…`];
    }
    // 낱말 중간이면 마지막 띄어쓰기에서
    const cut = line.lastIndexOf(" ");
    const keep = cut > line.length * 0.5 && ch !== " ";
    lines.push(keep ? line.slice(0, cut) : line);
    line = keep ? line.slice(cut + 1) + ch : ch.trim();
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}
