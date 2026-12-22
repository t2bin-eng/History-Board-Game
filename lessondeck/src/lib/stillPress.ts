// 길게 누르기 — "가만히 누르고 있는가" 판단 (v0.77, SPEC 6장 "길게 누르기 메뉴").
// 0.76까지는 누른 자리에서 10px 넘게 벗어났는지만 봐서, 확대하지 않은 화면에 작은 글씨(획이 2mm 안)를 천천히 쓰면
// 계속 10px 안에 있어 가만히 누른 것으로 보고 메뉴가 떴다 → 쓰는 펜은 더 좁게 보고, 그 안에서 지나간 길이도 잰다.
// 좌표는 화면 px (갤럭시탭에서 1px ≈ 0.2mm)

export interface StillRule {
  /** 누른 자리에서 이만큼 벗어나면 움직인 것 */
  radius: number;
  /** 그 안에서라도 지나간 길이가 이만큼 넘으면 움직인 것 (작은 ㅇ·ㄹ) */
  travel: number;
  /** 이보다 작은 움직임은 손떨림으로 보고 길이에 넣지 않는다 */
  step: number;
}

/** 쓰는 펜 (손가락 필기를 켰을 때의 손가락도): 가만히 댄 펜의 떨림은 지름 1~2px */
export const STILL_WRITE: StillRule = { radius: 4.5, travel: 8, step: 2.5 };
/** 쓰지 않는 손가락: 손끝이 눌리며 자리가 흔들리므로 예전처럼 넉넉하게 */
export const STILL_TOUCH: StillRule = { radius: 10, travel: Infinity, step: 2 };

/** 누른 자리에서 시작해 움직일 때마다 부른다. 아직 가만히 누른 것이면 true, 한 번 움직였으면 그 뒤로 늘 false */
export function stillWatch(x0: number, y0: number, rule: StillRule): (x: number, y: number) => boolean {
  let ax = x0;
  let ay = y0;
  let travel = 0;
  let still = true;
  return (x, y) => {
    if (!still) return false;
    const d = Math.hypot(x - ax, y - ay);
    if (d >= rule.step) {
      travel += d;
      ax = x;
      ay = y;
    }
    still = travel <= rule.travel && Math.hypot(x - x0, y - y0) <= rule.radius;
    return still;
  };
}
