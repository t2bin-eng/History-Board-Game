import { memo, useMemo } from "react";
import { edgePaths, voidPaths, wholeSheet } from "../doc/pageCut";
import type { PageCut } from "../doc/types";
import type { PageSize } from "../ink/geometry";

/**
 * 가위로 자른 페이지에서 종이가 아닌 곳 (v0.77): 필기층 위, 글상자 아래에서 바깥 바탕색으로 덮는다.
 * 캔버스를 CSS로 오려 내면(clip-path) 필기층이 깜빡이고 낮은 지연 그리기가 풀리므로(v0.76.2) 덮는 쪽으로 한다.
 * 얇은 테두리를 먼저 긋고 그 위를 덮어, 종이 안쪽 선만 남는다. 페이지 밖까지 두른 고리가 이웃 페이지를 덮지 않게 페이지만큼(덮개는 2px 넉넉히) 자른다
 */
export const CutCover = memo(function CutCover({ cut, size }: { cut: PageCut; size: PageSize }) {
  const paths = useMemo(() => ({ fill: voidPaths(cut, size), edge: edgePaths(cut, size), whole: wholeSheet(cut) }), [cut, size.width, size.height]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <svg className="cut-cover" width={size.width} height={size.height} viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true">
      <svg className="cut-edge" width={size.width} height={size.height}>
        {!paths.whole && <rect x={0.5} y={0.5} width={Math.max(0, size.width - 1)} height={Math.max(0, size.height - 1)} />}
        {paths.edge.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </svg>
      <svg className="cut-void" x={-2} y={-2} width={size.width + 4} height={size.height + 4} viewBox={`-2 -2 ${size.width + 4} ${size.height + 4}`}>
        {paths.fill.map((d, i) => (
          <path key={i} d={d} fillRule="evenodd" />
        ))}
      </svg>
    </svg>
  );
});

/** 페이지 요소에 붙일 클래스 (앞에 빈칸): 구멍만 난 페이지는 여느 페이지처럼 그림자가 있다 */
export function cutClass(cut: PageCut | undefined): string {
  return cut ? (wholeSheet(cut) ? " cut sheet" : " cut") : "";
}

/** 자른 모양만 남기는 CSS 마스크 (썸네일처럼 움직이지 않는 그림에) */
export function cutMaskUrl(cut: PageCut, size: PageSize): string {
  const w = Math.round(size.width * 100) / 100;
  const h = Math.round(size.height * 100) / 100;
  const holes = voidPaths(cut, size)
    .map((d) => `<path d='${d}' fill='#000' fill-rule='evenodd'/>`)
    .join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'><mask id='m' maskUnits='userSpaceOnUse' x='0' y='0' width='${w}' height='${h}'><rect width='${w}' height='${h}' fill='#fff'/>${holes}</mask><rect width='${w}' height='${h}' mask='url(#m)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
