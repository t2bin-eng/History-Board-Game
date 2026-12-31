// 쪽 하나를 그림으로 (v0.82): SVG → 캔버스 → 색이 적으면 팔레트(또렷한 글자·표), 많으면 JPEG

export type PageImage =
  | { kind: "indexed"; width: number; height: number; palette: Uint8Array; data: Uint8Array }
  | { kind: "jpeg"; width: number; height: number; data: Uint8Array };

const JPEG_QUALITY = 0.9;

/** 쪽마다 다시 쓰는 캔버스 (큰 캔버스를 쪽 수만큼 만들지 않게) */
export function makeSheet(): HTMLCanvasElement {
  return document.createElement("canvas");
}

/** XML에 쓸 수 없는 글자를 뺀다 (있으면 그림이 통째로 안 그려진다) */
export function xmlSafe(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "�")
  );
}

export async function drawSvg(sheet: HTMLCanvasElement, svg: string, width: number, height: number, background = "#ffffff"): Promise<void> {
  const img = new Image();
  img.decoding = "async";
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xmlSafe(svg))}`;
  await img.decode();
  if (sheet.width !== width) sheet.width = width;
  if (sheet.height !== height) sheet.height = height;
  const g = sheet.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = background;
  g.fillRect(0, 0, width, height);
  g.drawImage(img, 0, 0, width, height);
}

/** 비슷한 색(채널마다 32단계)을 묶어 256가지 안이면 팔레트로. 넘으면 null */
export function toIndexed(rgba: Uint8ClampedArray): { palette: Uint8Array; index: Uint8Array } | null {
  const px = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength >> 2);
  const slot = new Int16Array(32768).fill(-1);
  const index = new Uint8Array(px.length);
  const palette: number[] = [];
  let count = 0;
  let last = -1;
  let lastSlot = 0;
  for (let i = 0; i < px.length; i++) {
    const v = px[i];
    if (v !== last) {
      const key = ((v & 0xf8) << 7) | ((v & 0xf800) >> 6) | ((v & 0xf80000) >> 19);
      let s = slot[key];
      if (s < 0) {
        if (count === 256) return null;
        s = slot[key] = count++;
        palette.push(v & 255, (v >> 8) & 255, (v >> 16) & 255);
      }
      last = v;
      lastSlot = s;
    }
    index[i] = lastSlot;
  }
  return { palette: new Uint8Array(palette), index };
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function encodeSheet(sheet: HTMLCanvasElement): Promise<PageImage> {
  const { width, height } = sheet;
  const g = sheet.getContext("2d", { willReadFrequently: true })!;
  const few = toIndexed(g.getImageData(0, 0, width, height).data);
  if (few) return { kind: "indexed", width, height, palette: few.palette, data: await deflate(few.index) };
  const blob = await new Promise<Blob | null>((r) => sheet.toBlob(r, "image/jpeg", JPEG_QUALITY));
  if (!blob) throw new Error("쪽을 그림으로 바꾸지 못했습니다");
  return { kind: "jpeg", width, height, data: new Uint8Array(await blob.arrayBuffer()) };
}
