import { LocalNotifications } from "@capacitor/local-notifications";
import type { AlarmPlan } from "../doc/stickerFn";
import { onDocChange } from "../store/docStore";
import { alarmPlan } from "../store/fnStore";
import { onLibraryChange } from "../store/library";
import { goToPlace } from "./goTo";
import { isNativeApp, showToast } from "./platform";

// 기능 스티커의 알림·복습 (v1.4, SPEC 6장 "기능 스티커").
// 안드로이드 앱은 기기 알림으로 예약하고(앱이 꺼져 있어도 울린다), 웹은 앱을 켜 둔 동안만 화면 아래 알림으로

const CHANNEL = "lessondeck-alarm";
/** 고친 뒤 이만큼 잠잠하면 다시 예약 */
const SETTLE_MS = 1500;
/** 웹: 이보다 먼 것은 그때 가서 (setTimeout 한도) */
const WEB_AHEAD_MS = 20 * 3_600_000;

let timer = 0;
let webTimers: number[] = [];
let started = false;
let lastKey = "";

const openPlan = (p: { docId?: string; pageId?: string }) => {
  if (p.docId && p.pageId) goToPlace({ docId: p.docId, pageId: p.pageId });
};

async function scheduleNative(plans: AlarmPlan[]) {
  const key = JSON.stringify(plans);
  if (key === lastKey) return;
  if ((await LocalNotifications.checkPermissions()).display !== "granted") return;
  const old = (await LocalNotifications.getPending()).notifications;
  if (old.length) await LocalNotifications.cancel({ notifications: old.map((n) => ({ id: n.id })) });
  if (plans.length) {
    await LocalNotifications.createChannel({ id: CHANNEL, name: "알림 스티커 · 복습", description: "알림 스티커에 정한 시각과 복습할 날 아침", importance: 4, visibility: 1 });
    await LocalNotifications.schedule({
      notifications: plans.map((p) => ({
        id: p.id,
        title: p.title,
        body: p.body,
        channelId: CHANNEL,
        smallIcon: "ic_stat_lessondeck",
        iconColor: "#f18349",
        schedule: { at: new Date(p.at), allowWhileIdle: true },
        extra: { docId: p.docId, pageId: p.pageId },
      })),
    });
  }
  lastKey = key;
}

function scheduleWeb(plans: AlarmPlan[]) {
  for (const t of webTimers) clearTimeout(t);
  const now = Date.now();
  webTimers = plans
    .filter((p) => p.docId && p.at - now < WEB_AHEAD_MS)
    .map((p) =>
      window.setTimeout(() => {
        showToast(`⏰ ${p.title} — ${p.body}`, { label: "열기", run: () => openPlan(p) });
        refreshAlarms();
      }, p.at - now),
    );
}

/** 알림을 지금 문서들에 맞춰 다시 예약한다 (잠잠해지면 한 번) */
export function refreshAlarms() {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    alarmPlan()
      .then((plans) => (isNativeApp ? scheduleNative(plans) : scheduleWeb(plans)))
      .catch((err) => console.error("알림을 예약하지 못했습니다", err));
  }, SETTLE_MS);
}

/** 기기 알림 허락 받기 (알림·복습 스티커를 처음 쓸 때). 웹은 늘 된다 */
export async function askNotify(): Promise<boolean> {
  if (!isNativeApp) return true;
  try {
    let { display } = await LocalNotifications.checkPermissions();
    if (display !== "granted" && display !== "denied") display = (await LocalNotifications.requestPermissions()).display;
    if (display !== "granted") return false;
    lastKey = "";
    refreshAlarms();
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}

/** 앱을 켤 때 한 번 */
export function startAlarms() {
  if (started) return;
  started = true;
  if (isNativeApp)
    void LocalNotifications.addListener("localNotificationActionPerformed", (e) => openPlan((e.notification.extra ?? {}) as { docId?: string; pageId?: string })).catch((err) => console.error(err));
  onDocChange((_id, kind) => kind !== "thumb" && refreshAlarms());
  onLibraryChange(() => refreshAlarms());
  refreshAlarms();
}
