package kr.lessondeck.app;

import android.Manifest;
import android.accounts.Account;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Intent;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.CalendarContract;
import android.provider.CalendarContract.Calendars;
import android.provider.CalendarContract.Events;
import android.provider.CalendarContract.Instances;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.util.HashSet;
import java.util.Set;

/**
 * 홈 캘린더 위젯 (v0.81): 태블릿에 동기화된 캘린더(구글 계정 포함)를 읽는다.
 * 읽기만 한다 (READ_CALENDAR). 새 일정·고치기는 구글 캘린더 앱을 연다.
 * 권한 확인·묻기는 Capacitor가 주는 checkPermissions · requestPermissions를 쓴다.
 */
@CapacitorPlugin(name = "DeviceCalendar", permissions = { @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR }) })
public class CalendarPlugin extends Plugin {

    private static final String GOOGLE_ACCOUNT = "com.google";
    private static final String GOOGLE_CALENDAR_APP = "com.google.android.calendar";
    /** 설명이 아주 긴 일정(회의 안내 등)은 앞부분만 */
    private static final int NOTE_MAX = 2000;

    private ContentObserver observer;

    @Override
    public void load() {
        watch();
    }

    @Override
    protected void handleOnDestroy() {
        if (observer != null) getContext().getContentResolver().unregisterContentObserver(observer);
        observer = null;
    }

    private boolean allowed() {
        return getPermissionState("calendar") == PermissionState.GRANTED;
    }

    /** 일정이 바뀌면(구글에서 받거나 다른 앱에서 고침) 화면에 알린다. 권한을 받은 뒤에만 걸 수 있다 */
    private synchronized void watch() {
        if (observer != null || !allowed()) return;
        ContentObserver o = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override
            public void onChange(boolean self) {
                notifyListeners("changed", new JSObject());
            }
        };
        try {
            getContext().getContentResolver().registerContentObserver(CalendarContract.CONTENT_URI, true, o);
            observer = o;
        } catch (RuntimeException e) {
            // 알림을 못 걸어도 앱으로 돌아올 때 다시 읽는다
        }
    }

    @PluginMethod
    public void calendars(PluginCall call) {
        if (!allowed()) {
            call.reject("캘린더 권한이 필요합니다", "NEED_PERMISSION");
            return;
        }
        watch();
        JSArray list = new JSArray();
        String[] columns = {
            Calendars._ID,
            Calendars.CALENDAR_DISPLAY_NAME,
            Calendars.ACCOUNT_NAME,
            Calendars.ACCOUNT_TYPE,
            Calendars.CALENDAR_COLOR,
            Calendars.VISIBLE
        };
        try (Cursor c = getContext().getContentResolver().query(Calendars.CONTENT_URI, columns, null, null, Calendars.CALENDAR_DISPLAY_NAME)) {
            while (c != null && c.moveToNext()) {
                JSObject o = new JSObject();
                o.put("id", String.valueOf(c.getLong(0)));
                o.put("name", text(c, 1));
                o.put("account", text(c, 2));
                o.put("google", GOOGLE_ACCOUNT.equals(c.getString(3)));
                o.put("color", color(c, 4));
                o.put("visible", c.getInt(5) == 1);
                list.put(o);
            }
        } catch (RuntimeException e) {
            call.reject("캘린더를 읽지 못했습니다", "FAILED", e);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("list", list);
        call.resolve(ret);
    }

    /** from~to에 걸친 일정. 되풀이 일정은 안드로이드가 하나씩 풀어 준다 */
    @PluginMethod
    public void events(PluginCall call) {
        if (!allowed()) {
            call.reject("캘린더 권한이 필요합니다", "NEED_PERMISSION");
            return;
        }
        Long from = call.getLong("from");
        Long to = call.getLong("to");
        if (from == null || to == null) {
            call.reject("from · to가 필요합니다");
            return;
        }
        Uri.Builder uri = Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(uri, from);
        ContentUris.appendId(uri, to);
        String[] columns = {
            Instances.EVENT_ID,
            Instances.CALENDAR_ID,
            Instances.TITLE,
            Instances.EVENT_LOCATION,
            Instances.DESCRIPTION,
            Instances.BEGIN,
            Instances.END,
            Instances.ALL_DAY,
            Instances.DISPLAY_COLOR,
            Instances.STATUS,
            Instances.SELF_ATTENDEE_STATUS
        };
        JSArray list = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(uri.build(), columns, null, null, Instances.BEGIN + " ASC")) {
            while (c != null && c.moveToNext()) {
                // 취소된 일정 · 내가 거절한 일정은 뺀다
                if (!c.isNull(9) && c.getInt(9) == Events.STATUS_CANCELED) continue;
                if (c.getInt(10) == CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED) continue;
                JSObject o = new JSObject();
                o.put("id", String.valueOf(c.getLong(0)));
                o.put("calendar", String.valueOf(c.getLong(1)));
                o.put("title", text(c, 2));
                o.put("place", text(c, 3));
                String note = text(c, 4);
                o.put("note", note.length() > NOTE_MAX ? note.substring(0, NOTE_MAX) : note);
                o.put("begin", c.getLong(5));
                o.put("end", c.getLong(6));
                o.put("allDay", c.getInt(7) == 1);
                o.put("color", color(c, 8));
                list.put(o);
            }
        } catch (RuntimeException e) {
            call.reject("일정을 읽지 못했습니다", "FAILED", e);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("list", list);
        call.resolve(ret);
    }

    /** 구글 캘린더 앱에서 열기. 없으면 기기의 다른 캘린더 앱 */
    @PluginMethod
    public void open(PluginCall call) {
        String id = call.getString("id");
        Long begin = call.getLong("begin");
        Long end = call.getLong("end");
        Intent intent;
        if (Boolean.TRUE.equals(call.getBoolean("create", false))) {
            intent = new Intent(Intent.ACTION_INSERT).setData(Events.CONTENT_URI);
        } else if (id != null) {
            try {
                intent = new Intent(Intent.ACTION_VIEW).setData(ContentUris.withAppendedId(Events.CONTENT_URI, Long.parseLong(id)));
            } catch (NumberFormatException e) {
                call.reject("일정을 찾지 못했습니다");
                return;
            }
        } else {
            Uri.Builder day = CalendarContract.CONTENT_URI.buildUpon().appendPath("time");
            ContentUris.appendId(day, begin != null ? begin : System.currentTimeMillis());
            intent = new Intent(Intent.ACTION_VIEW).setData(day.build());
        }
        if (begin != null) intent.putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, begin.longValue());
        if (end != null) intent.putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end.longValue());
        try {
            getActivity().startActivity(new Intent(intent).setPackage(GOOGLE_CALENDAR_APP));
        } catch (ActivityNotFoundException e) {
            try {
                getActivity().startActivity(intent);
            } catch (ActivityNotFoundException e2) {
                call.reject("캘린더 앱이 없습니다. 구글 캘린더를 설치해 주세요", "NO_APP");
                return;
            }
        }
        call.resolve();
    }

    /** 캘린더가 든 계정마다 "지금 동기화"를 부탁한다 (받은 뒤 바뀌면 changed로 알린다) */
    @PluginMethod
    public void sync(PluginCall call) {
        if (allowed()) {
            Bundle extras = new Bundle();
            extras.putBoolean(ContentResolver.SYNC_EXTRAS_MANUAL, true);
            extras.putBoolean(ContentResolver.SYNC_EXTRAS_EXPEDITED, true);
            Set<Account> accounts = new HashSet<>();
            String[] columns = { Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE };
            try (Cursor c = getContext().getContentResolver().query(Calendars.CONTENT_URI, columns, null, null, null)) {
                while (c != null && c.moveToNext()) {
                    if (GOOGLE_ACCOUNT.equals(c.getString(1)) && !text(c, 0).isEmpty()) accounts.add(new Account(c.getString(0), GOOGLE_ACCOUNT));
                }
                for (Account a : accounts) ContentResolver.requestSync(a, CalendarContract.AUTHORITY, extras);
            } catch (RuntimeException e) {
                // 부탁하지 못해도 안드로이드가 제때 동기화한다
            }
        }
        call.resolve();
    }

    /** 권한을 다시 묻지 못할 때: 앱 설정 화면 */
    @PluginMethod
    public void appSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("설정 화면을 열지 못했습니다");
        }
    }

    private static String text(Cursor c, int i) {
        String s = c.getString(i);
        return s == null ? "" : s;
    }

    private static String color(Cursor c, int i) {
        return c.isNull(i) ? "" : String.format("#%06x", c.getInt(i) & 0xFFFFFF);
    }
}
