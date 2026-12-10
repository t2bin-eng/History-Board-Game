import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { COLOR_MODES, setColorMode, setTheme, THEMES, useColorMode, useTheme, type ColorMode } from "../lib/theme";
import { showToast } from "../lib/platform";
import { art } from "./art";
import { Dialog } from "./FolderDialogs";

// 테마 고르기 (v0.49, SPEC 6장 "테마"): 누르면 바로 바뀐다 (이 기기에 기억, 문서와 상관없음)
// 화면 밝기 (v0.76, SPEC 5장 `lessondeck.colorMode`): 기기 설정 따라 · 밝게 · 어둡게 — 테마와 따로, 페이지는 그대로

const MODE_ICONS: Record<ColorMode, typeof Sun> = { system: Monitor, light: Sun, dark: Moon };

/** 카드에 보일 그 테마 그림 세 가지 */
const SAMPLES = ["home-actions/pdf-new", "subjects/korean-history", "editor-tools/fountain-pen"];

export function ThemeDialog({ onClose }: { onClose: () => void }) {
  const theme = useTheme();
  const mode = useColorMode();
  return (
    <Dialog title="테마" icon={<Palette size={20} />} className="theme-dialog" onClose={onClose}>
      <div className="mode-picker" role="radiogroup" aria-label="화면 밝기">
        <span className="mode-label">화면 밝기</span>
        <span className="mode-seg">
          {COLOR_MODES.map((m) => {
            const ModeIcon = MODE_ICONS[m.id];
            const on = m.id === mode;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={on}
                className={on ? "on" : undefined}
                data-mode-option={m.id}
                onClick={() => {
                  if (on) return;
                  setColorMode(m.id);
                  showToast(`화면 밝기: ${m.name}`);
                }}
              >
                <ModeIcon size={16} />
                {m.name}
              </button>
            );
          })}
        </span>
      </div>
      <div className="theme-options" role="radiogroup" aria-label="테마">
        {THEMES.map((t) => {
          const on = t.id === theme;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`테마 ${t.name}`}
              className={`theme-option${on ? " on" : ""}`}
              data-theme-card={t.id}
              onClick={() => {
                if (on) return;
                setTheme(t.id);
                showToast(`테마: ${t.name}`);
              }}
            >
              <span className="theme-preview" style={{ background: t.swatches[0] }}>
                <img className="theme-cover" src={art(t.preview, t.id)} alt="" draggable={false} />
                <span className="theme-samples">
                  {SAMPLES.map((s) => (
                    <img key={s} src={art(s, t.id)} alt="" draggable={false} />
                  ))}
                </span>
              </span>
              <span className="theme-name">
                {on && <Check size={15} />}
                {t.name}
              </span>
              <span className="theme-desc">{t.desc}</span>
              <span className="theme-swatches" aria-hidden="true">
                {t.swatches.map((c) => (
                  <span key={c} style={{ background: c }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <p className="cover-note">테마와 화면 밝기는 이 기기에만 적용됩니다. 어둡게 해도 페이지(종이·PDF·필기)는 그대로입니다. 문서 표지의 자동 그림도 테마를 따라 바뀌고, 직접 고른 표지 그림은 그대로입니다.</p>
    </Dialog>
  );
}
