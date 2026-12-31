package kr.lessondeck.app;

import android.graphics.Rect;
import android.os.Build;
import android.view.View;
import android.view.ViewParent;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;

/**
 * 임시 연습장 손잡이 (v1.8): 화면 오른쪽 가장자리의 그 자리에서 끄는 것은 안드로이드가 "뒤로 가기" 동작으로 가져가지 않게 한다.
 * 손잡이만 한 자리라 나머지 가장자리의 뒤로 가기는 그대로다. 안드로이드 10부터 있는 기능이라 그 전에는 할 일이 없다.
 */
@CapacitorPlugin(name = "EdgeGrip")
public class EdgePlugin extends Plugin {

    /** 자리 (CSS px): left·top·right·bottom. 넓이가 없으면 거둔다 */
    @PluginMethod
    public void set(PluginCall call) {
        final float left = call.getFloat("left", 0f);
        final float top = call.getFloat("top", 0f);
        final float right = call.getFloat("right", 0f);
        final float bottom = call.getFloat("bottom", 0f);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && getActivity() != null) {
            getActivity().runOnUiThread(() -> exclude(left, top, right, bottom));
        }
        call.resolve();
    }

    private void exclude(float left, float top, float right, float bottom) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || getBridge() == null) return;
        View web = getBridge().getWebView();
        // 웹뷰가 스스로 정하는 자리와 섞이지 않게 웹뷰를 담은 것에 둔다
        ViewParent parent = web.getParent();
        View view = parent instanceof View ? (View) parent : web;
        if (right <= left || bottom <= top) {
            view.setSystemGestureExclusionRects(Collections.<Rect>emptyList());
            return;
        }
        float d = getContext().getResources().getDisplayMetrics().density;
        int dx = view == web ? 0 : web.getLeft();
        int dy = view == web ? 0 : web.getTop();
        Rect rect = new Rect(Math.round(left * d) + dx, Math.round(top * d) + dy, Math.round(right * d) + dx, Math.round(bottom * d) + dy);
        view.setSystemGestureExclusionRects(Collections.singletonList(rect));
    }
}
