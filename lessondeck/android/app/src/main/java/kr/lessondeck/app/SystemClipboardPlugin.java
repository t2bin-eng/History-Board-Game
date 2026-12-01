package kr.lessondeck.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 다른 앱에서 복사한 것 읽기 (기기 클립보드).
 * 웹뷰의 navigator.clipboard는 안드로이드 앱에서 읽기 권한을 받을 수 없어 네이티브로 읽는다.
 * - 그림: { type: "image", mime, data(base64), stamp, detail }
 * - 글·웹 주소: { type: "text", text, stamp, detail }
 * - 없음·읽을 수 없는 형식: { type: "empty", stamp, detail }
 * stamp: 기기 클립보드에 담긴 시각(System.currentTimeMillis, 안드로이드 8 아래는 0) — 앱 안 클립보드와 어느 쪽이 나중인지
 * detail: 무엇을 찾았고 왜 못 읽었는지 (입력 디버그 기록용)
 *
 * v0.64 S펜 캡처: 스마트 셀렉트·캡처 후 쓰기의 "복사"는 그림 형식을 알려 주지 않는 content URI(형식 text/uri-list 등)나
 * HTML(&lt;img src&gt;)로 담기기도 해서, 첫 항목의 형식이 image/*일 때만 읽던 0.63까지는 "붙여넣을 것이 없습니다"가 됐다.
 * 이제 모든 항목의 URI·HTML 그림·파일 주소 글을 차례로 열어 보고, 형식을 모르면 파일 머리(PNG·JPEG·GIF·WebP·BMP·HEIC)로 알아본다.
 */
@CapacitorPlugin(name = "SystemClipboard")
public class SystemClipboardPlugin extends Plugin {

    /** 이보다 큰 그림은 읽지 않는다 */
    private static final int MAX_IMAGE_BYTES = 25 * 1024 * 1024;
    /** HTML 안 그림 주소 */
    private static final Pattern IMG_SRC = Pattern.compile("<img[^>]*?\\ssrc\\s*=\\s*[\"']([^\"']+)[\"']", Pattern.CASE_INSENSITIVE);

    /** 지금 기기 클립보드에 담긴 시각만 (내용은 읽지 않음). 없으면 0 */
    @PluginMethod
    public void stamp(PluginCall call) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            JSObject result = new JSObject();
            try {
                ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                ClipDescription desc = cm == null ? null : cm.getPrimaryClipDescription();
                result.put("stamp", stampOf(desc));
            } catch (Exception e) {
                result.put("stamp", 0);
            }
            call.resolve(result);
        });
    }

    @PluginMethod
    public void read(PluginCall call) {
        Activity activity = getActivity();
        // 안드로이드 10부터 앱이 앞에 있을 때만 읽을 수 있다 (화면에 보이는 앱이 누른 직후라 괜찮다)
        activity.runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) activity.getSystemService(Context.CLIPBOARD_SERVICE);
                ClipData clip = cm == null ? null : cm.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) {
                    resolveEmpty(call, 0, "클립보드가 비었음");
                    return;
                }
                ClipDescription desc = clip.getDescription();
                long stamp = stampOf(desc);
                StringBuilder detail = new StringBuilder();
                detail.append("항목 ").append(clip.getItemCount()).append(" · 형식");
                List<String> declared = new ArrayList<>();
                if (desc != null) for (int i = 0; i < desc.getMimeTypeCount(); i++) declared.add(desc.getMimeType(i));
                detail.append(" ").append(declared);
                // 그림일 수 있는 것: 항목마다 URI, HTML 안 그림 주소, 파일 주소처럼 생긴 글
                List<Uri> uris = new ArrayList<>();
                List<String> dataUrls = new ArrayList<>();
                for (int i = 0; i < clip.getItemCount(); i++) {
                    ClipData.Item item = clip.getItemAt(i);
                    Uri uri = item.getUri();
                    if (uri != null && isLocal(uri)) uris.add(uri);
                    String html = item.getHtmlText();
                    if (html != null) {
                        Matcher m = IMG_SRC.matcher(html);
                        while (m.find()) {
                            String src = m.group(1).replace("&amp;", "&");
                            if (src.startsWith("data:image/")) dataUrls.add(src);
                            else {
                                Uri u = Uri.parse(src);
                                if (isLocal(u)) uris.add(u);
                            }
                        }
                    }
                    CharSequence text = item.getText();
                    if (text != null) {
                        String t = text.toString().trim();
                        if (!t.contains("\n") && (t.startsWith("content://") || t.startsWith("file://"))) uris.add(Uri.parse(t));
                    }
                }
                ContentResolver resolver = activity.getContentResolver();
                ClipData.Item first = clip.getItemAt(0);
                if (uris.isEmpty() && dataUrls.isEmpty()) {
                    resolveText(call, first, activity, stamp, detail.toString());
                    return;
                }
                // 파일 읽기는 화면 스레드 밖에서
                new Thread(() -> {
                    for (String d : dataUrls) {
                        if (tryDataUrl(call, d, stamp, detail)) return;
                    }
                    for (Uri u : uris) {
                        if (tryImage(call, resolver, u, declared, stamp, detail)) return;
                    }
                    // 그림을 열 수 없으면 글로라도
                    activity.runOnUiThread(() -> resolveText(call, first, activity, stamp, detail.toString()));
                }).start();
            } catch (SecurityException e) {
                call.reject("클립보드를 읽을 수 없습니다");
            } catch (Exception e) {
                call.reject("클립보드를 읽지 못했습니다");
            }
        });
    }

    private static long stampOf(ClipDescription desc) {
        if (desc == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return 0;
        return desc.getTimestamp();
    }

    private static boolean isLocal(Uri uri) {
        String scheme = uri.getScheme();
        return "content".equals(scheme) || "file".equals(scheme);
    }

    /** data:image/...;base64,... */
    private static boolean tryDataUrl(PluginCall call, String url, long stamp, StringBuilder detail) {
        try {
            int comma = url.indexOf(',');
            if (comma < 0 || !url.substring(0, comma).contains(";base64")) return false;
            byte[] bytes = Base64.decode(url.substring(comma + 1), Base64.DEFAULT);
            String mime = sniff(bytes, bytes.length);
            if (mime == null) mime = url.substring(5, url.indexOf(';'));
            if (bytes.length > MAX_IMAGE_BYTES) {
                call.reject("그림이 너무 큽니다 (25MB까지)");
                return true;
            }
            detail.append(" · HTML 그림");
            resolveImage(call, mime, bytes, stamp, detail.toString());
            return true;
        } catch (Exception e) {
            detail.append(" · HTML 그림 못 읽음");
            return false;
        }
    }

    /** URI를 열어 그림이면 돌려준다 (형식을 알려 주지 않으면 파일 머리로) */
    private static boolean tryImage(PluginCall call, ContentResolver resolver, Uri uri, List<String> declared, long stamp, StringBuilder detail) {
        String type = null;
        try {
            type = resolver.getType(uri);
        } catch (Exception ignored) {
            // 형식을 알려 주지 않는 앱
        }
        detail.append(" · ").append(uri.getScheme()).append("://").append(uri.getAuthority()).append(" (").append(type).append(")");
        try (InputStream in = resolver.openInputStream(uri)) {
            if (in == null) throw new IllegalStateException("no stream");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[64 * 1024];
            int n;
            int total = 0;
            String mime = null;
            while ((n = in.read(buf)) > 0) {
                if (total == 0) {
                    // 첫 조각으로 그림인지: 파일 머리 → 알려 준 형식 → 클립 형식
                    mime = sniff(buf, n);
                    if (mime == null && type != null && type.startsWith("image/")) mime = type;
                    if (mime == null) for (String m : declared) if (m != null && m.startsWith("image/") && !m.equals("image/*")) mime = m;
                    if (mime == null) {
                        detail.append(" 그림 아님");
                        return false;
                    }
                }
                total += n;
                if (total > MAX_IMAGE_BYTES) {
                    call.reject("그림이 너무 큽니다 (25MB까지)");
                    return true;
                }
                out.write(buf, 0, n);
            }
            if (mime == null) {
                detail.append(" 빈 파일");
                return false;
            }
            resolveImage(call, mime, out.toByteArray(), stamp, detail.toString());
            return true;
        } catch (Exception e) {
            detail.append(" 열 수 없음(").append(e.getClass().getSimpleName()).append(")");
            return false;
        }
    }

    /** 파일 머리로 그림 형식 (모르면 null) */
    static String sniff(byte[] b, int n) {
        if (n >= 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
        if (n >= 3 && (b[0] & 0xff) == 0xff && (b[1] & 0xff) == 0xd8 && (b[2] & 0xff) == 0xff) return "image/jpeg";
        if (n >= 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' && b[3] == '8') return "image/gif";
        if (n >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "image/webp";
        if (n >= 2 && b[0] == 'B' && b[1] == 'M') return "image/bmp";
        if (n >= 12 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p') {
            String brand = new String(b, 8, 4);
            if (brand.startsWith("hei") || brand.startsWith("hev") || brand.equals("mif1") || brand.equals("msf1")) return "image/heic";
            if (brand.startsWith("avi")) return "image/avif";
        }
        return null;
    }

    private static void resolveImage(PluginCall call, String mime, byte[] bytes, long stamp, String detail) {
        JSObject result = new JSObject();
        result.put("type", "image");
        result.put("mime", mime);
        result.put("data", Base64.encodeToString(bytes, Base64.NO_WRAP));
        result.put("stamp", stamp);
        result.put("detail", detail + " → 그림 " + mime + " " + (bytes.length / 1024) + "KB");
        call.resolve(result);
    }

    private static void resolveText(PluginCall call, ClipData.Item item, Activity activity, long stamp, String detail) {
        CharSequence text = item.getText();
        Uri uri = item.getUri();
        if (text == null && uri != null) {
            String scheme = uri.getScheme();
            // 웹 주소는 글로, 그 밖의 파일 주소(content://)는 붙이지 않는다
            if ("http".equals(scheme) || "https".equals(scheme)) text = uri.toString();
        }
        if (text == null && item.getIntent() == null && uri == null) text = item.coerceToText(activity);
        String t = text == null ? "" : text.toString();
        // 파일 주소 글(그림을 열지 못한 것)은 붙이지 않는다
        String trimmed = t.trim();
        if (trimmed.isEmpty() || (!trimmed.contains("\n") && (trimmed.startsWith("content://") || trimmed.startsWith("file://")))) {
            resolveEmpty(call, stamp, detail + " → 붙일 것 없음");
            return;
        }
        JSObject result = new JSObject();
        result.put("type", "text");
        result.put("text", t);
        result.put("stamp", stamp);
        result.put("detail", detail + " → 글 " + t.length() + "자");
        call.resolve(result);
    }

    private static void resolveEmpty(PluginCall call, long stamp, String detail) {
        JSObject result = new JSObject();
        result.put("type", "empty");
        result.put("stamp", stamp);
        result.put("detail", detail);
        call.resolve(result);
    }
}
