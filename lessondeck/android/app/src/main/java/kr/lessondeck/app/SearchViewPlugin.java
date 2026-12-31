package kr.lessondeck.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Outline;
import android.net.Uri;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.URISyntaxException;

/**
 * 팝업 검색창 (v1.0): 결과를 보이는 따로 된 웹뷰를 레슨덱 화면 위의 정해진 자리에 겹쳐 놓는다.
 * 구글·네이버는 다른 사이트의 iframe 안에 뜨기를 막지만, 이 웹뷰에서는 최상위 문서라 평범한 브라우저와 같다.
 * 레슨덱의 다리(Capacitor)나 자바스크립트 인터페이스는 이 웹뷰에 주지 않는다.
 */
@CapacitorPlugin(name = "SearchView")
public class SearchViewPlugin extends Plugin {

    /** 창 모서리에 맞춘 둥글기 (dp) */
    private static final float CORNER_DP = 12;

    /** 화면에 보이는 웹뷰 (MainActivity가 그 위의 접촉을 필기로 보지 않게) */
    private static volatile View shown;
    private static boolean touching = false;

    private WebView view;
    private int error = 0;

    /**
     * 이 접촉이 검색 웹뷰 위에서 시작했는지. 시작한 접촉은 뗄 때까지 그쪽 것이다.
     * MainActivity.dispatchTouchEvent가 맨 먼저 묻는다
     */
    static boolean takesTouch(MotionEvent ev) {
        if (ev.getActionMasked() == MotionEvent.ACTION_DOWN) {
            View v = shown;
            touching = false;
            if (v != null && v.getVisibility() == View.VISIBLE) {
                int[] at = new int[2];
                v.getLocationInWindow(at);
                float x = ev.getX() - at[0];
                float y = ev.getY() - at[1];
                touching = x >= 0 && y >= 0 && x < v.getWidth() && y < v.getHeight();
            }
        }
        return touching;
    }

    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url", "");
        if (!isWeb(Uri.parse(url))) {
            call.reject("열 수 없는 주소입니다");
            return;
        }
        onUi(call, () -> {
            if (view == null) create();
            layout(call);
            view.setVisibility(View.VISIBLE);
            error = 0;
            view.loadUrl(url);
        });
    }

    @PluginMethod
    public void place(PluginCall call) {
        onUi(call, () -> {
            if (view == null) return;
            layout(call);
            view.setVisibility(Boolean.TRUE.equals(call.getBoolean("visible", true)) ? View.VISIBLE : View.INVISIBLE);
        });
    }

    @PluginMethod
    public void back(PluginCall call) {
        onUi(call, () -> {
            if (view != null && view.canGoBack()) view.goBack();
        });
    }

    @PluginMethod
    public void reload(PluginCall call) {
        onUi(call, () -> {
            if (view == null) return;
            error = 0;
            view.reload();
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        onUi(call, this::destroyView);
    }

    @Override
    protected void handleOnPause() {
        if (view != null) view.onPause();
    }

    @Override
    protected void handleOnResume() {
        if (view != null) view.onResume();
    }

    @Override
    protected void handleOnDestroy() {
        destroyView();
    }

    private void onUi(PluginCall call, Runnable job) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("화면이 없습니다");
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                job.run();
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("검색 화면을 열지 못했습니다: " + e.getMessage());
            }
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void create() {
        WebView v = new WebView(getActivity());
        WebSettings s = v.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        // 창이 휴대전화만큼 좁다: 태블릿에는 컴퓨터용 화면을 주는 사이트가 많아 글씨가 깨알만 해진다
        String agent = s.getUserAgentString();
        if (agent != null && !agent.contains("Mobile")) s.setUserAgentString(agent.replace(" Safari/", " Mobile Safari/"));
        // 기기의 파일·다른 앱 자료는 읽지 못하게. 새 창(target=_blank)은 이 자리에서 연다
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        v.setBackgroundColor(Color.WHITE);
        float radius = CORNER_DP * density();
        v.setOutlineProvider(
            new ViewOutlineProvider() {
                @Override
                public void getOutline(View target, Outline outline) {
                    outline.setRoundRect(0, 0, target.getWidth(), target.getHeight(), radius);
                }
            }
        );
        v.setClipToOutline(true);
        v.setWebViewClient(new Client());
        v.setWebChromeClient(
            new WebChromeClient() {
                @Override
                public void onReceivedTitle(WebView w, String title) {
                    report(w, w.getProgress() < 100);
                }
            }
        );
        // 내려받기는 바깥 브라우저에 맡긴다
        v.setDownloadListener((url, userAgent, disposition, mime, length) -> openOutside(Uri.parse(url)));
        getActivity().addContentView(v, new FrameLayout.LayoutParams(1, 1));
        view = v;
        shown = v;
    }

    private void destroyView() {
        WebView v = view;
        view = null;
        shown = null;
        if (v == null) return;
        ViewGroup parent = (ViewGroup) v.getParent();
        if (parent != null) parent.removeView(v);
        v.stopLoading();
        v.destroy();
    }

    /** 레슨덱 화면의 CSS px 자리 → 이 창 안의 px */
    private void layout(PluginCall call) {
        View host = (View) view.getParent();
        if (host == null) return;
        int[] web = new int[2];
        int[] base = new int[2];
        getBridge().getWebView().getLocationInWindow(web);
        host.getLocationInWindow(base);
        float d = density();
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(
            Math.max(1, Math.round(call.getFloat("width", 1f) * d)),
            Math.max(1, Math.round(call.getFloat("height", 1f) * d))
        );
        p.leftMargin = web[0] - base[0] + Math.round(call.getFloat("x", 0f) * d);
        p.topMargin = web[1] - base[1] + Math.round(call.getFloat("y", 0f) * d);
        view.setLayoutParams(p);
        view.invalidateOutline();
    }

    private float density() {
        return getContext().getResources().getDisplayMetrics().density;
    }

    private static boolean isWeb(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme());
    }

    private void openOutside(Uri uri) {
        if (!isWeb(uri)) return;
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            // 열 앱이 없으면 그대로 둔다
        }
    }

    private void report(WebView w, boolean loading) {
        if (w != view) return;
        JSObject data = new JSObject();
        data.put("url", w.getUrl() == null ? "" : w.getUrl());
        data.put("title", w.getTitle() == null ? "" : w.getTitle());
        data.put("back", w.canGoBack());
        data.put("loading", loading);
        data.put("error", error);
        notifyListeners("state", data);
    }

    private class Client extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isWeb(uri)) return false;
            // "앱에서 열기"(intent://…)는 앱을 띄우지 않고, 함께 온 웹 주소가 있으면 그것을 연다
            if (request.isForMainFrame() && "intent".equalsIgnoreCase(uri.getScheme())) {
                try {
                    String fallback = Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).getStringExtra("browser_fallback_url");
                    if (fallback != null && isWeb(Uri.parse(fallback))) w.loadUrl(fallback);
                } catch (URISyntaxException e) {
                    // 읽을 수 없는 주소면 아무것도 하지 않는다
                }
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView w, String url, Bitmap favicon) {
            error = 0;
            report(w, true);
        }

        @Override
        public void onPageFinished(WebView w, String url) {
            report(w, false);
        }

        @Override
        public void doUpdateVisitedHistory(WebView w, String url, boolean isReload) {
            report(w, w.getProgress() < 100);
        }

        @Override
        public void onReceivedError(WebView w, WebResourceRequest request, WebResourceError err) {
            if (!request.isForMainFrame()) return;
            error = err.getErrorCode();
            report(w, false);
        }
    }
}
