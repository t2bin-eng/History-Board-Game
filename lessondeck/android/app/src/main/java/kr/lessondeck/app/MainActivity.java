package kr.lessondeck.app;

import android.os.Build;
import android.os.Bundle;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /** 마지막으로 화면에 알린 S펜 버튼 상태 */
    private boolean sideButtonShown = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 앱 안에 들어 있는 플러그인 (구글 드라이브 권한, 웹 주소 페이지 사이트 목록, 다른 앱에서 복사한 것 읽기)
        registerPlugin(GoogleDrivePlugin.class);
        registerPlugin(WebFramesPlugin.class);
        registerPlugin(SystemClipboardPlugin.class);
        registerPlugin(AiSharePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(CalendarPlugin.class);
        registerPlugin(SearchViewPlugin.class);
        registerPlugin(ClassScreenPlugin.class);
        registerPlugin(EdgePlugin.class);
        registerPlugin(SpeakPlugin.class);
        super.onCreate(savedInstanceState);
        // 웹 주소 페이지(iframe)가 하얗게 남지 않게: iframe 안의 이동은 그 안에서, 띄우기 거부 머리글 처리
        getBridge().setWebViewClient(new LessonDeckWebViewClient(getBridge()));
        // 웹 주소 페이지는 앱(localhost)과 다른 사이트라 쿠키가 "제3자 쿠키"가 된다.
        // 웹뷰는 기본으로 막아서 로그인·세션이 필요한 사이트가 열리지 않으므로 허용한다
        WebView webView = getBridge().getWebView();
        // 펜 획이 S펜 버튼을 누른 채 시작했는지 웹 화면이 바로 물을 수 있게 (PenInput.JsBridge)
        webView.addJavascriptInterface(new PenInput.JsBridge(), PenInput.JS_NAME);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        // 웹 페이지의 "크게 보기"(전체 화면)와 새 창이 동작하게 한다
        webView.setWebChromeClient(new LessonDeckChromeClient(getBridge()));
        webView.getSettings().setSupportMultipleWindows(true);
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        // 수업 중에 화면이 꺼지지 않게 한다
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        // 기기의 글꼴 크기 설정 때문에 툴바가 커지거나 깨지지 않게 한다
        webView.getSettings().setTextZoom(100);
        hideSystemBars();
    }

    /** 창 안에서 웹뷰의 위치 (닿은 자리를 웹 화면 좌표로 맞출 때) */
    private final int[] webViewAt = new int[2];

    /**
     * S펜 버튼을 누른 채 쓰면 지우개: 펜 이벤트를 웹뷰가 알아듣는 모양으로 다듬어 넘긴다.
     * 닿은 것마다 안드로이드가 알려 준 도구(S펜·손가락)를 기억해 웹 화면이 펜과 손을 가리게 한다 (PenInput)
     */
    @Override
    public boolean dispatchTouchEvent(MotionEvent ev) {
        // 팝업 검색창의 결과 위 접촉 (v1.0): 필기·확대가 아니라 그 웹뷰의 것
        if (SearchViewPlugin.takesTouch(ev)) return super.dispatchTouchEvent(ev);
        if (getBridge() != null) getBridge().getWebView().getLocationInWindow(webViewAt);
        MotionEvent clean = PenInput.normalizeTouch(ev, webViewAt[0], webViewAt[1]);
        requestUnbuffered(clean != null ? clean : ev);
        showSideButton(PenInput.buttonDown);
        // 웹뷰가 이 접촉을 받기 전에 알린다 (펜이 닿는 순간 필기층이 받게)
        showPenNear();
        // 다른 사이트 페이지 위 두 손가락은 앱이 가져가 페이지를 확대한다 (v0.39, WebGestures)
        if (getBridge() != null && WebGestures.onTouch(ev, webViewAt[0], webViewAt[1], density(), gestureSink)) {
            if (clean != null) clean.recycle();
            return true;
        }
        if (clean == null) return super.dispatchTouchEvent(ev);
        try {
            return super.dispatchTouchEvent(clean);
        } finally {
            clean.recycle();
        }
    }

    /**
     * 펜을 띄운 채(호버) 버튼을 누르고 떼는 것도 알려 지우개 표시를 바꾼다.
     * 웹뷰에는 버튼 없는 호버만 넘긴다: 버튼이 실린 호버를 웹뷰가 "펜이 닿음"으로 받아 띄운 채 글씨가 써졌다 (0.26)
     */
    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent ev) {
        PenInput.trackHover(ev);
        showSideButton(PenInput.buttonDown);
        showPenNear();
        if (getBridge() != null) {
            getBridge().getWebView().getLocationInWindow(webViewAt);
            WebGestures.onHover(ev, webViewAt[0], webViewAt[1], density(), gestureSink);
        }
        if (PenInput.swallowHover(ev)) return true;
        MotionEvent clean = PenInput.cleanHover(ev);
        if (clean == null) return super.dispatchGenericMotionEvent(ev);
        try {
            return super.dispatchGenericMotionEvent(clean);
        } finally {
            clean.recycle();
        }
    }

    /**
     * 입력 디버그: 들어온 키와 그 장치를 웹 화면에 알린다 (블루투스 S펜 버튼·리모컨이 페이지 넘김 키를 보내는지 알아보려고).
     * 키는 그대로 웹뷰로 넘긴다. 누르고 있어 되풀이되는 키는 10번에 한 번만 알린다.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent ev) {
        if (getBridge() != null && ev.getAction() == KeyEvent.ACTION_DOWN && ev.getRepeatCount() % 10 == 0) {
            InputDevice device = ev.getDevice();
            String name = device != null && device.getName() != null ? device.getName().replaceAll("[\"\\\\]", "") : "";
            getBridge()
                .triggerWindowJSEvent(
                    "lessondeckkey",
                    "{\"key\":\"" + KeyEvent.keyCodeToString(ev.getKeyCode()) + "\",\"device\":\"" + name + "\",\"repeat\":" + ev.getRepeatCount() + "}"
                );
        }
        return super.dispatchKeyEvent(ev);
    }

    /**
     * S펜이 닿으면 그 획이 끝날 때까지 안드로이드가 입력을 화면 주기(약 16ms)에 모아 보내지 않고 오는 대로 웹뷰에 넘기게 한다
     * (v0.40, 필기 지연 줄이기 — 삼성노트도 펜이 닿는 순간 같은 요청을 한다). 안드로이드 11부터 있는 기능이라 그 전에는 그대로.
     * 펜 획에만: 손가락 넘기기·확대까지 그러면 일만 늘어난다.
     */
    private void requestUnbuffered(MotionEvent ev) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || getBridge() == null) return;
        int masked = ev.getActionMasked();
        if (masked != MotionEvent.ACTION_DOWN && masked != MotionEvent.ACTION_POINTER_DOWN) return;
        int tool = ev.getToolType(ev.getActionIndex());
        if (tool != MotionEvent.TOOL_TYPE_STYLUS && tool != MotionEvent.TOOL_TYPE_ERASER) return;
        try {
            getBridge().getWebView().requestUnbufferedDispatch(ev);
        } catch (Exception e) {
            // 기기가 받아 주지 않으면 그대로(모아 보냄)
        }
    }

    /** CSS px 하나의 화면 px (웹뷰 viewport width=device-width라 dp와 같다) */
    private float density() {
        return getResources().getDisplayMetrics().density;
    }

    /** WebGestures가 웹 화면에 알리고, 사이트가 하던 접촉을 취소시키는 창구 */
    private final WebGestures.Sink gestureSink = new WebGestures.Sink() {
        @Override
        public void send(String event, String json) {
            if (getBridge() != null) getBridge().triggerWindowJSEvent(event, json);
        }

        @Override
        public void cancelWebView(MotionEvent ev) {
            MotionEvent cancel = MotionEvent.obtain(ev);
            cancel.setAction(MotionEvent.ACTION_CANCEL);
            superDispatchTouch(cancel);
            cancel.recycle();
        }
    };

    private boolean superDispatchTouch(MotionEvent ev) {
        return super.dispatchTouchEvent(ev);
    }

    /**
     * S펜이 화면 가까이 왔거나(띄움·닿음) 멀어지면 웹 화면에 알린다 (v0.35, PenInput "가까이 있는지").
     * 웹 페이지 판서 모드는 이걸 보고 펜이 멀 때 필기층을 비켜 손가락이 웹앱을 바로 조작하게 한다.
     */
    private void showPenNear() {
        Boolean near = PenInput.takeNearChange();
        if (near == null || getBridge() == null) return;
        getBridge().triggerWindowJSEvent("lessondeckpen", "{\"near\":" + near + "}");
    }

    private void showSideButton(boolean down) {
        if (down == sideButtonShown || getBridge() == null) return;
        sideButtonShown = down;
        String info = PenInput.lastInfo.replace("\"", "");
        getBridge().triggerWindowJSEvent("lessondecksidebutton", "{\"down\":" + down + ",\"info\":\"" + info + "\"}");
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    /** 상태 표시줄·내비게이션 바를 숨긴 전체 화면. 가장자리를 쓸어 넘기면 잠시 나타난다. */
    private void hideSystemBars() {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.hide(WindowInsetsCompat.Type.systemBars());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
