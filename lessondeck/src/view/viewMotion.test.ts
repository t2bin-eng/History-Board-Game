import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOLD_MAX_MS, holdViewSettle, onViewHold, onViewSettled, renderZoomFor, setZoomPending, viewMoved, zoomRendered } from "./viewMotion";

describe("핀치 깜빡임: 화면 멈춤 알림 미루기 (v0.76.2)", () => {
  let settled: number;
  let off: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    settled = 0;
    off = onViewSettled(() => settled++);
  });
  afterEach(() => {
    off();
    holdViewSettle(false);
    zoomRendered();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it("보통은 마지막으로 옮긴 뒤 0.22초에 한 번", () => {
    viewMoved();
    vi.advanceTimersByTime(100);
    viewMoved();
    vi.advanceTimersByTime(219);
    expect(settled).toBe(0);
    vi.advanceTimersByTime(1);
    expect(settled).toBe(1);
  });

  it("두 손가락 확대 중에는 손가락을 멈춰도 알리지 않고, 뗀 뒤 0.22초에", () => {
    holdViewSettle(true);
    viewMoved();
    vi.advanceTimersByTime(1000);
    expect(settled).toBe(0);
    holdViewSettle(false);
    vi.advanceTimersByTime(219);
    expect(settled).toBe(0);
    vi.advanceTimersByTime(1);
    expect(settled).toBe(1);
  });

  it("뗀 뒤 배율을 바꿔 그리기를 기다리면 미루고, 다 그리면 바로 한 번만", () => {
    holdViewSettle(true);
    viewMoved();
    setZoomPending(true);
    holdViewSettle(false);
    vi.advanceTimersByTime(240);
    expect(settled).toBe(0);
    zoomRendered();
    expect(settled).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(settled).toBe(1);
  });

  it("다시 그리기를 그만두면(원래 크기·손가락이 다시 닿음) 0.22초 뒤 보통처럼", () => {
    setZoomPending(true);
    viewMoved();
    vi.advanceTimersByTime(300);
    expect(settled).toBe(0);
    setZoomPending(false);
    vi.advanceTimersByTime(220);
    expect(settled).toBe(1);
  });

  it("뗌을 놓쳐 미루기가 풀리지 않아도 20초 뒤 움직이면 다시 알린다", () => {
    holdViewSettle(true);
    vi.advanceTimersByTime(HOLD_MAX_MS);
    viewMoved();
    vi.advanceTimersByTime(220);
    expect(settled).toBe(1);
  });

  it("확대가 시작될 때 한 번 알린다 (그리던 선명한 창 멈추기)", () => {
    let holds = 0;
    const offHold = onViewHold(() => holds++);
    holdViewSettle(true);
    holdViewSettle(true);
    expect(holds).toBe(1);
    holdViewSettle(false);
    holdViewSettle(true);
    expect(holds).toBe(2);
    offHold();
  });

  it("그릴 배율: 원래 크기면 1, 아니면 0.25 단위", () => {
    expect(renderZoomFor(1.005)).toBe(1);
    expect(renderZoomFor(2.6)).toBe(2.5);
    expect(renderZoomFor(3.2)).toBe(3.25);
    expect(renderZoomFor(0.55)).toBe(0.5);
  });
});
