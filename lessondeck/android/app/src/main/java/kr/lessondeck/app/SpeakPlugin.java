package kr.lessondeck.app;

import android.speech.tts.TextToSpeech;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * 영어사전의 발음 듣기 (v1.12). 안드로이드 웹뷰에는 speechSynthesis가 없어 태블릿의 음성 합성(TTS)으로 읽는다.
 * 읽을 말은 태블릿에 깔린 음성 엔진에만 넘기고 저장하지 않는다.
 * 못 읽으면 까닭을 코드로: NO_ENGINE(음성 엔진 없음) · NO_VOICE(영어 음성 없음) · FAILED
 */
@CapacitorPlugin(name = "Speak")
public class SpeakPlugin extends Plugin {

    private static final int MAX_CHARS = 400;

    private TextToSpeech tts;
    /** 엔진이 준비됐는지: 0 준비 중 · 1 됨 · -1 안 됨 */
    private int state = 0;
    /** 준비되면 읽을 부탁 (마지막 것만) */
    private PluginCall waiting;

    @PluginMethod
    public void speak(PluginCall call) {
        getActivity()
            .runOnUiThread(() -> {
                if (tts == null) {
                    drop();
                    waiting = call;
                    state = 0;
                    tts = new TextToSpeech(getContext(), (status) -> getActivity().runOnUiThread(() -> ready(status == TextToSpeech.SUCCESS)));
                } else if (state == 0) {
                    drop();
                    waiting = call;
                } else {
                    say(call);
                }
            });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity()
            .runOnUiThread(() -> {
                drop();
                if (tts != null && state == 1) tts.stop();
                call.resolve();
            });
    }

    private void ready(boolean ok) {
        state = ok ? 1 : -1;
        PluginCall call = waiting;
        waiting = null;
        if (call != null) say(call);
        // 엔진이 없었으면 다음에 누를 때 다시 찾아 본다 (그 사이 깔았을 수 있다)
        if (!ok) shutdown();
    }

    private void say(PluginCall call) {
        if (state != 1 || tts == null) {
            call.reject("no speech engine", "NO_ENGINE");
            return;
        }
        try {
            int lang = tts.setLanguage(Locale.US);
            if (lang == TextToSpeech.LANG_MISSING_DATA || lang == TextToSpeech.LANG_NOT_SUPPORTED) lang = tts.setLanguage(Locale.ENGLISH);
            if (lang == TextToSpeech.LANG_MISSING_DATA || lang == TextToSpeech.LANG_NOT_SUPPORTED) {
                call.reject("no English voice", "NO_VOICE");
                shutdown();
                return;
            }
            String text = call.getString("text", "");
            if (text.length() > MAX_CHARS) text = text.substring(0, MAX_CHARS);
            tts.setSpeechRate(call.getFloat("rate", 0.95f));
            if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "lessondeck") == TextToSpeech.SUCCESS) call.resolve();
            else call.reject("speak failed", "FAILED");
        } catch (Exception e) {
            call.reject("speak failed", "FAILED", e);
        }
    }

    /** 기다리던 부탁은 새 부탁에 밀려난 것으로 */
    private void drop() {
        if (waiting != null) waiting.resolve();
        waiting = null;
    }

    private void shutdown() {
        if (tts != null) tts.shutdown();
        tts = null;
        state = 0;
    }

    @Override
    protected void handleOnDestroy() {
        shutdown();
        super.handleOnDestroy();
    }
}
