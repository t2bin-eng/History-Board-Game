import type { Rect } from "../doc/arrows";
import { chromeWidth, layoutBox, LINE_HEIGHT } from "../doc/textLayout";
import type { TextBox } from "../doc/types";
import type { PageSize } from "../ink/geometry";
import { canvasMeasureFor, measureFor } from "./textMeasure";

/** 상자가 페이지에서 차지하는 자리 (페이지 px). 화면 글상자·썸네일·화살표가 같은 값을 쓴다 */
/** canvas: 캔버스에 그리는 썸네일·PDF는 캔버스로 잰 폭 (v0.67.2, 화면은 화면 맞추기한 폭) */
export function boxRectPx(b: TextBox, label: string, size: PageSize, canvas = false): Rect {
  const measure = canvas ? canvasMeasureFor(b) : measureFor(b);
  const layout = layoutBox(b, label, size.height / Math.max(1, size.width), measure);
  const scale = size.width / 1000;
  const fs = layout.size * scale;
  const textWidth = Math.max(0, ...layout.lines.map((l) => measure(l, layout.size))) * scale;
  const w = layout.fitted ? b.w! * size.width : textWidth + fs * chromeWidth(layout.chrome);
  const h = layout.fitted ? b.h! * size.height : fs * LINE_HEIGHT * layout.lines.length + fs * layout.chrome.padY * 2;
  return { x: b.x * size.width, y: b.y * size.height, w, h };
}
