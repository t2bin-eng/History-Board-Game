import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { watchClassScreen } from "./class/classLink";
import { isClassScreen } from "./class/classPort";
import { loadHandProfile } from "./ink/handProfile";
import { installInputTracking } from "./lib/inputState";
import { applyTheme } from "./lib/theme";
import { setupNativeShell } from "./lib/nativeShell";
import { isNativeApp, showToast } from "./lib/platform";
import { routeExternalLinks } from "./lib/webFrames";
import { requestPersistentStorage } from "./store/db";
import "./fonts";
import "./styles.css";

// 테마 (v0.49): 첫 화면을 그리기 전에 (깜빡이지 않게)
applyTheme();

const root = createRoot(document.getElementById("root")!);
if (isClassScreen()) {
  // 교실 화면 (v1.6): TV에 띄운 두 번째 화면. 보여 주기만 하므로 입력·서비스 워커·앱 껍데기를 준비하지 않는다
  document.title = "레슨덱 교실 화면";
  void import("./class/ClassScreen").then(({ ClassScreen }) => root.render(<ClassScreen />));
} else {
  start();
}

function start() {
  installInputTracking();
  // 기기 필기 프로필의 손바닥 기준 (v0.74): 첫 손 접촉부터
  loadHandProfile();
  requestPersistentStorage();
  watchClassScreen();

  if (isNativeApp) {
    // APK는 앱 파일을 기기 안에 들고 있으므로 서비스 워커가 필요 없다
    setupNativeShell();
    routeExternalLinks();
  } else {
    registerSW({
      immediate: true,
      onOfflineReady() {
        showToast("오프라인 사용 준비 완료");
      },
    });
  }

  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
