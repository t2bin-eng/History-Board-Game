import { ArrowLeft, Camera, Check, Images, LoaderCircle, Maximize, RotateCw, ScanLine, WandSparkles, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { prepareImage } from "../doc/media";
import {
  defaultQuad,
  detectDocument,
  enhance,
  fullQuad,
  moveCorner,
  rotate90,
  toPixels,
  warpPerspective,
  warpSize,
  type Quad,
  type Raster,
  type ScanMode,
} from "../lib/scan";

// 문서 스캔 (v0.70, SPEC 6장 "문서 스캔"): 찍은 사진 → ① 네 모서리 맞추기 → ② 반듯하게 편 결과·보정 고르기 → 그림 페이지로 넣기

/** 사진은 긴 변 이만큼까지만 읽는다 (편 결과는 2400) */
const SOURCE_LONG = 3200;
const RESULT_LONG = 2400;
/** 종이 찾기는 작은 그림에서 */
const DETECT_LONG = 320;

const MODES: { mode: ScanMode; label: string }[] = [
  { mode: "doc", label: "문서" },
  { mode: "gray", label: "흑백" },
  { mode: "color", label: "원본" },
];

interface Props {
  file: File;
  /** 다 만든 그림 (JPEG) */
  onInsert: (file: File) => void;
  /** 카메라로 다시 찍기 / 앨범에서 고르기 — 고른 파일은 file로 다시 들어온다 */
  onRetake: (camera: boolean) => void;
  onClose: () => void;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("사진을 읽지 못했습니다"));
    img.src = url;
  });
}

function rasterOf(canvas: HTMLCanvasElement): Raster {
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { data: img.data, width: img.width, height: img.height };
}

function scaled(img: CanvasImageSource, w: number, h: number, long: number): HTMLCanvasElement {
  const k = Math.min(1, long / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

/** 화면 그리기 한 번 쉬고 (‘만드는 중’이 먼저 보이게) */
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

function scanName(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `스캔 ${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}.${p(d.getMinutes())}.jpg`;
}

interface Loaded {
  url: string;
  source: HTMLCanvasElement;
  auto: Quad | null;
}

export function ScanDialog({ file, onInsert, onRetake, onClose }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quad, setQuad] = useState<Quad>(defaultQuad());
  const [step, setStep] = useState<"corners" | "result">("corners");
  const [mode, setMode] = useState<ScanMode>("doc");
  const [turns, setTurns] = useState(0);
  const [busy, setBusy] = useState<string | null>("사진을 읽는 중…");
  const [drag, setDrag] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  /** 편 결과 (원본 색) — 보정·돌리기는 여기서 새로 만든다 */
  const flat = useRef<Raster | null>(null);
  const [flatAt, setFlatAt] = useState(0);
  const output = useRef<HTMLCanvasElement | null>(null);

  // 사진 읽기 → 작은 그림에서 종이 찾기
  useEffect(() => {
    let alive = true;
    let url = "";
    setLoaded(null);
    setError(null);
    setStep("corners");
    setBusy("사진을 읽는 중…");
    (async () => {
      const prepared = await prepareImage(file, SOURCE_LONG);
      url = URL.createObjectURL(prepared.blob);
      const img = await loadImage(url);
      const source = scaled(img, img.naturalWidth, img.naturalHeight, SOURCE_LONG);
      const auto = detectDocument(rasterOf(scaled(source, source.width, source.height, DETECT_LONG)));
      if (!alive) return;
      setLoaded({ url, source, auto });
      setQuad(auto ?? defaultQuad());
      setBusy(null);
    })().catch((e: unknown) => {
      if (!alive) return;
      setError(e instanceof Error ? e.message : "사진을 읽지 못했습니다");
      setBusy(null);
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // 사진을 무대 안에 맞춘 크기
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !loaded) return;
    const fit = () => {
      const { clientWidth: sw, clientHeight: sh } = stage;
      const { width: iw, height: ih } = loaded.source;
      const k = Math.min((sw - 32) / iw, (sh - 32) / ih);
      setBox({ w: Math.max(1, Math.floor(iw * k)), h: Math.max(1, Math.floor(ih * k)) });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [loaded, step]);

  const pointAt = (e: ReactPointerEvent) => {
    const r = frameRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const onHandleDown = (i: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(i);
  };
  const onHandleMove = (i: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag !== i) return;
    setQuad((q) => moveCorner(q, i, pointAt(e)));
  };
  const onHandleUp = () => setDrag(null);

  // ② 펴기 (한 번) → 보정·돌리기는 바뀔 때마다
  const flatten = async () => {
    if (!loaded) return;
    setBusy("반듯하게 펴는 중…");
    await nextFrame();
    const src = rasterOf(loaded.source);
    const px = toPixels(quad, src.width, src.height);
    const { width, height } = warpSize(px, RESULT_LONG);
    flat.current = warpPerspective(src, px, width, height);
    setFlatAt((n) => n + 1);
    setStep("result");
    setBusy(null);
  };

  const render = useCallback(async () => {
    const base = flat.current;
    if (!base) return;
    setBusy("보정하는 중…");
    await nextFrame();
    let r: Raster = enhance({ data: base.data.slice(), width: base.width, height: base.height }, mode);
    for (let i = 0; i < turns % 4; i++) r = rotate90(r);
    const c = document.createElement("canvas");
    c.width = r.width;
    c.height = r.height;
    c.getContext("2d")!.putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.width, r.height), 0, 0);
    output.current = c;
    const view = resultRef.current;
    if (view) {
      view.width = c.width;
      view.height = c.height;
      view.getContext("2d")!.drawImage(c, 0, 0);
    }
    setBusy(null);
  }, [mode, turns]);

  useEffect(() => {
    if (step === "result") void render();
  }, [step, flatAt, render]);

  const insert = async () => {
    const c = output.current;
    if (!c) return;
    setBusy("넣는 중…");
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
    setBusy(null);
    if (!blob) {
      setError("그림을 만들지 못했습니다");
      return;
    }
    onInsert(new File([blob], scanName(), { type: "image/jpeg" }));
  };

  const poly = quad.map((p) => `${p.x * 100},${p.y * 100}`).join(" ");
  const loupe = drag !== null && loaded ? quad[drag] : null;

  return (
    <div className="scan-screen" role="dialog" aria-label="문서 스캔">
      <header className="scan-head">
        <button className="scan-icon" aria-label="닫기" onClick={onClose}>
          <X size={22} />
        </button>
        <strong>
          <ScanLine size={18} /> {step === "corners" ? "모서리 맞추기" : "스캔 결과"}
        </strong>
        <span className="scan-hint">
          {step === "corners"
            ? loaded && !loaded.auto
              ? "종이를 찾지 못했습니다 — 네 모서리를 끌어 맞춰 주세요"
              : "네 모서리를 끌어 종이 끝에 맞춰 주세요"
            : "보정을 고르고 넣으세요"}
        </span>
      </header>

      <div className="scan-stage" ref={stageRef}>
        {error && (
          <p className="scan-error" role="alert">
            {error}
          </p>
        )}
        {loaded && step === "corners" && (
          <div className="scan-frame" ref={frameRef} style={{ width: box.w, height: box.h }}>
            <img src={loaded.url} alt="찍은 사진" draggable={false} />
            <svg className="scan-poly" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <polygon points={poly} vectorEffect="non-scaling-stroke" />
            </svg>
            {quad.map((p, i) => (
              <div
                key={i}
                className={`scan-handle${drag === i ? " on" : ""}`}
                style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                aria-label={["왼쪽 위", "오른쪽 위", "오른쪽 아래", "왼쪽 아래"][i] + " 모서리"}
                onPointerDown={onHandleDown(i)}
                onPointerMove={onHandleMove(i)}
                onPointerUp={onHandleUp}
                onPointerCancel={onHandleUp}
              />
            ))}
            {loupe && (
              <div
                className={`scan-loupe${loupe.y * box.h < 170 ? " below" : ""}`}
                aria-hidden
                style={{
                  left: `${loupe.x * 100}%`,
                  top: `${loupe.y * 100}%`,
                  backgroundImage: `url("${loaded.url}")`,
                  backgroundSize: `${box.w * 3}px ${box.h * 3}px`,
                  backgroundPosition: `${48 - loupe.x * box.w * 3}px ${48 - loupe.y * box.h * 3}px`,
                }}
              />
            )}
          </div>
        )}
        {step === "result" && <canvas className="scan-result" ref={resultRef} aria-label="스캔 결과" />}
        {busy && (
          <div className="scan-busy" role="status">
            <LoaderCircle size={22} className="spin" /> {busy}
          </div>
        )}
      </div>

      <footer className="scan-bar">
        {step === "corners" ? (
          <>
            <button className="btn" onClick={() => onRetake(true)}>
              <Camera size={18} /> 다시 찍기
            </button>
            <button className="btn" onClick={() => onRetake(false)}>
              <Images size={18} /> 앨범에서
            </button>
            <span className="scan-gap" />
            <button className="btn" disabled={!loaded?.auto} onClick={() => loaded?.auto && setQuad(loaded.auto)}>
              <WandSparkles size={18} /> 자동 찾기
            </button>
            <button className="btn" disabled={!loaded} onClick={() => setQuad(fullQuad())}>
              <Maximize size={18} /> 사진 전체
            </button>
            <button className="btn primary" disabled={!loaded || !!busy} onClick={() => void flatten()}>
              다음
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => setStep("corners")}>
              <ArrowLeft size={18} /> 모서리
            </button>
            <div className="scan-modes" role="radiogroup" aria-label="보정">
              {MODES.map((m) => (
                <button key={m.mode} role="radio" aria-checked={mode === m.mode} className={mode === m.mode ? "on" : ""} onClick={() => setMode(m.mode)}>
                  {m.label}
                </button>
              ))}
            </div>
            <button className="btn" onClick={() => setTurns((t) => (t + 1) % 4)}>
              <RotateCw size={18} /> 돌리기
            </button>
            <span className="scan-gap" />
            <button className="btn primary" disabled={!!busy} onClick={() => void insert()}>
              <Check size={18} /> 페이지로 넣기
            </button>
          </>
        )}
      </footer>
    </div>
  );
}
