package kr.lessondeck.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.Presentation;
import android.content.Context;
import android.graphics.Color;
import android.hardware.display.DisplayManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Display;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

/**
 * 교실 화면 (v1.6): HDMI·스마트 뷰로 이은 TV에 태블릿과 다른 화면을 띄운다 (안드로이드 Presentation).
 * TV에는 웹뷰를 하나 더 열어 앱의 교실 화면(/?screen=class)을 보인다. 앱 파일은 본 웹뷰와 같은 곳에서 주고(같은 주소라 기기 저장소도 같다),
 * 교사 화면이 거른 내용만 evaluateJavascript로 넘긴다. 웹앱·동영상 쪽에서는 잠깐 비켜(step) 태블릿 화면이 그대로 비치게 한다.
 */
@CapacitorPlugin(name = "ClassScreen")
public class ClassScreenPlugin extends Plugin {

    private DisplayManager manager;
    private Screen screen;
    private boolean aside = false;

    private final DisplayManager.DisplayListener listener = new DisplayManager.DisplayListener() {
        @Override
        public void onDisplayAdded(int id) {
            tell();
        }

        @Override
        public void onDisplayRemoved(int id) {
            tell();
        }

        @Override
        public void onDisplayChanged(int id) {
            tell();
        }
    };

    @Override
    public void load() {
        manager = (DisplayManager) getContext().getSystemService(Context.DISPLAY_SERVICE);
        manager.registerDisplayListener(listener, new Handler(Looper.getMainLooper()));
    }

    @Override
    protected void handleOnDestroy() {
        manager.unregisterDisplayListener(listener);
        shut();
    }

    /** 다른 화면을 띄울 수 있는 바깥 화면 (없으면 null) */
    private Display external() {
        Display[] list = manager.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION);
        return list.length > 0 ? list[0] : null;
    }

    private JSObject info() {
        Display d = external();
        JSObject out = new JSObject();
        out.put("connected", d != null);
        out.put("name", d != null ? d.getName() : "");
        out.put("on", screen != null);
        return out;
    }

    private void tell() {
        notifyListeners("display", info());
    }

    @PluginMethod
    public void state(PluginCall call) {
        call.resolve(info());
    }

    @PluginMethod
    public void open(PluginCall call) {
        String path = call.getString("path", "/");
        onUi(call, () -> {
            Display d = external();
            if (d == null) throw new IllegalStateException("이어진 TV가 없습니다. HDMI나 스마트 뷰로 먼저 이어 주세요");
            shut();
            aside = false;
            Screen next = new Screen(getActivity(), d, getBridge().getLocalUrl() + path);
            next.setOnDismissListener((dialog) -> {
                // 선을 뽑으면 안드로이드가 스스로 닫는다
                if (screen != next) return;
                screen = null;
                next.release();
                tell();
            });
            next.show();
            screen = next;
            tell();
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        onUi(call, () -> {
            shut();
            tell();
        });
    }

    @PluginMethod
    public void step(PluginCall call) {
        boolean to = Boolean.TRUE.equals(call.getBoolean("aside", false));
        onUi(call, () -> {
            aside = to;
            if (screen == null) return;
            if (aside) screen.hide();
            else screen.show();
        });
    }

    @PluginMethod
    public void post(PluginCall call) {
        String data = call.getString("data", "");
        onUi(call, () -> {
            if (screen != null) screen.send(data);
        });
    }

    private void shut() {
        Screen was = screen;
        screen = null;
        if (was == null) return;
        try {
            was.dismiss();
        } catch (RuntimeException e) {
            // 화면이 이미 끊겼다
        }
        was.release();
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
            } catch (IllegalStateException e) {
                call.reject(e.getMessage());
            } catch (RuntimeException e) {
                call.reject("교실 화면을 띄우지 못했습니다: " + e.getMessage());
            }
        });
    }

    /** 교실 화면 → 교사 화면 (웹뷰의 다른 스레드에서 불린다) */
    private final class Port {

        @JavascriptInterface
        public void post(String data) {
            JSObject m = new JSObject();
            m.put("data", data);
            notifyListeners("message", m);
        }
    }

    /** TV에 띄우는 창 */
    private final class Screen extends Presentation {

        private final String url;
        private WebView web;

        Screen(Context context, Display display, String url) {
            super(context, display);
            this.url = url;
        }

        @SuppressLint("SetJavaScriptEnabled")
        @Override
        protected void onCreate(Bundle state) {
            super.onCreate(state);
            setCancelable(false);
            Window w = getWindow();
            if (w != null) {
                w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
                w.setBackgroundDrawableResource(android.R.color.black);
            }
            web = new WebView(getContext());
            web.setBackgroundColor(Color.BLACK);
            web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setTextZoom(100);
            s.setAllowFileAccess(false);
            s.setAllowContentAccess(false);
            web.addJavascriptInterface(new Port(), "lessondeckClass");
            web.setWebViewClient(
                new WebViewClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                        return getBridge().getLocalServer().shouldInterceptRequest(request);
                    }

                    // 교실 화면은 다른 곳으로 가지 않는다
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        return true;
                    }

                    @Override
                    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                        // 메모리가 모자라 멈췄다: 교실 화면만 닫고 앱은 그대로
                        shut();
                        tell();
                        return true;
                    }
                }
            );
            setContentView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            web.loadUrl(url);
        }

        void send(String data) {
            if (web == null) return;
            web.evaluateJavascript("window.lessondeckClassReceive&&window.lessondeckClassReceive(" + JSONObject.quote(data) + ")", null);
        }

        void release() {
            if (web == null) return;
            WebView old = web;
            web = null;
            if (old.getParent() instanceof ViewGroup) ((ViewGroup) old.getParent()).removeView(old);
            old.destroy();
        }
    }
}
