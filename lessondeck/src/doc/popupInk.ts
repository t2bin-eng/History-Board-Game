import { transformStrokes, type Affine } from "../ink/selection";
import { hasShape, withShape } from "../ink/shapes";
import type { Stroke } from "../ink/types";
import { cropOf } from "./stickers";
import type { Sticker } from "./types";

// 크게 본 그림 위 판서 (v0.64, SPEC 5장 stickers "크게 본 그림 위 판서"): 저장은 그림 전체 기준(자르기·뒤집기 전, 굵기는 그림 가로 1000),
// 크게 볼 때는 보이는 부분(틀)을 페이지로 삼아 그린다. 두 좌표 사이를 오가는 변환.

interface Frames {
  /** 그림 원래 크기 (px) */
  image: { width: number; height: number };
  /** 보이는 부분 (그림 px) */
  frame: { width: number; height: number };
  toImage: Affine;
  toFrame: Affine;
}

function frames(s: Sticker, imgW: number, imgH: number): Frames {
  const c = cropOf(s);
  const W = Math.max(1, imgW);
  const H = Math.max(1, imgH);
  const fx = s.flipX ? -1 : 1;
  const fy = s.flipY ? -1 : 1;
  // 틀 (0, 0)이 그림의 어디인지: 자른 자리, 뒤집었으면 반대쪽 끝
  const tx = c.x * W + (s.flipX ? c.w * W : 0);
  const ty = c.y * H + (s.flipY ? c.h * H : 0);
  return {
    image: { width: W, height: H },
    frame: { width: c.w * W, height: c.h * H },
    toImage: [fx, 0, 0, fy, tx, ty],
    toFrame: [fx, 0, 0, fy, -fx * tx, -fy * ty],
  };
}

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** 좌표를 옮기고 굵기·다듬는 폭은 틀·그림 가로 비율로 (페이지 획처럼 0.3~200으로 자르지 않는다 — 작게 자른 그림의 가는 펜) */
function move(strokes: Stroke[], m: Affine, from: Frames["image"], to: Frames["image"]): Stroke[] {
  const k = from.width / to.width;
  return transformStrokes(strokes, m, from, to).map((t, i) => {
    const src = strokes[i];
    const width = round4(src.width * k);
    const next: Stroke = { ...t, width };
    if (typeof src.smoothSigma === "number") next.smoothSigma = round4(src.smoothSigma * k);
    return hasShape(next) ? withShape(next, next.shape, to) : next;
  });
}

/** 저장된 그림 기준 판서 → 크게 본 틀 기준 */
export function inkToFrame(strokes: Stroke[], s: Sticker, imgW: number, imgH: number): Stroke[] {
  const f = frames(s, imgW, imgH);
  return move(strokes, f.toFrame, f.image, f.frame);
}

/** 크게 본 틀에서 쓴 획 → 그림 기준 (저장) */
export function inkToImage(strokes: Stroke[], s: Sticker, imgW: number, imgH: number): Stroke[] {
  const f = frames(s, imgW, imgH);
  return move(strokes, f.toImage, f.frame, f.image);
}

/**
 * 틀에서 고친 획들을 저장할 것으로: 틀로 바꿔 보여 준 그대로인 획(origin에 있음)은 저장된 값 그대로, 새로 쓰거나 바뀐 획만 바꾼다
 * (열고 닫을 때마다 반올림이 쌓이지 않게)
 */
export function inkToStore(next: Stroke[], origin: Map<Stroke, Stroke>, s: Sticker, imgW: number, imgH: number): Stroke[] {
  const fresh = next.filter((st) => !origin.has(st));
  const moved = fresh.length ? inkToImage(fresh, s, imgW, imgH) : [];
  let k = 0;
  return next.map((st) => origin.get(st) ?? moved[k++]);
}
