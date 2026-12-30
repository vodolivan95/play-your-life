package life.playyourlife.android;

import android.app.Activity;
import android.app.Instrumentation;
import android.app.NotificationManager;
import android.content.Context;
import android.graphics.Point;
import android.graphics.Rect;
import android.hardware.display.DisplayManager;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.view.Display;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.InputDevice;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inspector.WindowInspector;
import android.widget.TextView;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.concurrent.FutureTask;
import java.util.concurrent.Callable;
import org.json.JSONArray;
import org.json.JSONObject;

/** Runs only on a fresh Android emulator. No Activity, WebView, user account or network. */
public final class PopupCheck extends Instrumentation {
    private static final String OWNER = "isolated-emulator";
    private static final String TITLE = "Проверка интервала";
    private final StringBuilder trace = new StringBuilder();
    private boolean overlay;
    private boolean cold;

    @Override public void onCreate(Bundle args) {
        cold = "cold".equals(args.getString("overlay"));
        overlay = cold || "yes".equals(args.getString("overlay"));
        start();
    }

    private static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }

    private <T> T main(Callable<T> work) throws Exception {
        var task = new FutureTask<>(work);
        runOnMainSync(task);
        return task.get();
    }

    private static View find(View view, String text) {
        if (text.contentEquals(view.getContentDescription() == null ? "" : view.getContentDescription())
            || (view instanceof TextView && text.contentEquals(((TextView) view).getText()))) return view;
        if (view instanceof ViewGroup group) {
            for (int i = 0; i < group.getChildCount(); i++) {
                View result = find(group.getChildAt(i), text);
                if (result != null) return result;
            }
        }
        return null;
    }

    private static View popup() {
        for (View root : WindowInspector.getGlobalWindowViews()) {
            if (root.getLayoutParams() instanceof WindowManager.LayoutParams p
                    && p.type == WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                    && root.isShown() && root.getHeight() > 0) return root;
        }
        return null;
    }

    private void waitUntil(Callable<Boolean> condition, String reason) throws Exception {
        long end = SystemClock.elapsedRealtime() + 25000;
        while (!main(condition)) {
            check(SystemClock.elapsedRealtime() < end, reason);
            SystemClock.sleep(120);
        }
    }

    private void tap(String text) throws Exception {
        waitUntil(() -> popup() != null && find(popup(), text) != null && find(popup(), text).getWidth() > 0, text);
        Point point = main(() -> {
            View button = find(popup(), text);
            int[] xy = new int[2];
            button.getLocationOnScreen(xy);
            return new Point(xy[0] + button.getWidth() / 2, xy[1] + button.getHeight() / 2);
        });
        long down = SystemClock.uptimeMillis();
        for (int action : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, point.x, point.y, 0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            sendPointerSync(event);
            event.recycle();
            SystemClock.sleep(100);
        }
    }

    @Override public void onStart() {
        Bundle report = new Bundle();
        int result = Activity.RESULT_CANCELED;
        try {
            check(TaskScheduler.priorityColor(new JSONObject().put("priorityColor", "")) == 0xffffdb44,
                "empty priority color fallback");
            check(TaskScheduler.priorityColor(new JSONObject().put("priorityColor", "#ff9d49")) == 0xffff9d49,
                "valid priority color");
            var zone = java.time.ZoneId.of("Europe/Moscow");
            long late = java.time.ZonedDateTime.of(2026, 12, 30, 23, 0, 0, 0, zone).toInstant().toEpochMilli();
            long morning = java.time.ZonedDateTime.of(2026, 12, 31, 8, 0, 0, 0, zone).toInstant().toEpochMilli();
            check(TaskDeliveryPolicy.quietUntil(late, true, "22:00", "08:00", zone) == morning, "overnight quiet");
            check(TaskDeliveryPolicy.quietUntil(morning, true, "22:00", "08:00", zone) == morning, "quiet boundary");
            check(TaskDeliveryPolicy.rescheduleRepeat(late, late + 60000, 60, 0) == late + 3600000, "repeat interval changed");
            check(TaskDeliveryPolicy.rescheduleRepeat(late, late + 60000, 1, 0) == late + 60000, "repeat due now");
            check(TaskDeliveryPolicy.retryDelay(1) == 30000 && TaskDeliveryPolicy.retryDelay(20) == 1800000, "backoff bounds");
            check(TaskDeliveryPolicy.nextRepeat(late, true, 15, 3) == Long.MAX_VALUE
                && TaskDeliveryPolicy.nextRepeat(late, false, 15, 0) == Long.MAX_VALUE, "repeat bounds");
            check(TaskDeliveryPolicy.expired(morning, late, 6, false), "offline missed limit");
            check(!TaskDeliveryPolicy.expired(morning, late, 6, true), "quiet deferral must survive missed limit");
            check(!TaskDeliveryPolicy.expireFailedDelivery(morning, late, 1, false, true), "repeat must survive missed limit");
            check(TaskDeliveryPolicy.expireFailedDelivery(morning, late, 1, false, false), "old initial delivery expires");
            var dst = java.time.ZoneId.of("Europe/Berlin");
            long dstStart = java.time.ZonedDateTime.of(2026, 3, 29, 1, 30, 0, 0, dst).toInstant().toEpochMilli();
            long dstEnd = java.time.ZonedDateTime.of(2026, 3, 29, 8, 0, 0, 0, dst).toInstant().toEpochMilli();
            check(TaskDeliveryPolicy.quietUntil(dstStart, true, "22:00", "08:00", dst) == dstEnd, "DST quiet");
            var overlapStart = java.time.LocalDateTime.of(2026, 10, 25, 2, 15);
            var overlapEnd = java.time.LocalDateTime.of(2026, 10, 25, 2, 30);
            for (int offsetHours : new int[]{2, 1}) {
                var offset = java.time.ZoneOffset.ofHours(offsetHours);
                long before = overlapStart.toInstant(offset).toEpochMilli();
                long until = overlapEnd.toInstant(offset).toEpochMilli();
                check(TaskDeliveryPolicy.quietUntil(before, true, "22:00", "02:30", dst) == until,
                    "DST quiet overlap " + offset);
            }
            Context c = getTargetContext();
            check(android.os.Build.MODEL.contains("sdk") || android.os.Build.HARDWARE.startsWith("ranchu")
                || android.os.Build.FINGERPRINT.contains("generic"), "Use a fresh emulator");
            var prefs = c.getSharedPreferences("task-alarms", Context.MODE_PRIVATE);
            check(prefs.getAll().isEmpty() || OWNER.equals(prefs.getString("owner", "")), "Use an empty installation");
            if (prefs.getAll().isEmpty()) {
                main(() -> { new TaskScheduler(c).refresh(); return null; });
                check(prefs.getAll().isEmpty(), "refresh before first launch must keep alarm storage empty");
            }
            var notifications = c.getSystemService(NotificationManager.class);
            check(ReminderReceiver.permitted(c), "notifications disabled");
            if (!overlay) {
                // A quiet-hours deferral is not an offline missed reminder. Turning quiet hours
                // off must release it immediately even when its original time is outside the window.
                main(() -> {
                    var scheduler = new TaskScheduler(c);
                    scheduler.selectOwner(OWNER);
                    return null;
                });
                long oldAt = System.currentTimeMillis() - 9 * 60 * 60000L;
                String probeKey = "quiet-regression";
                var stored = new JSONObject().put(probeKey, new JSONObject().put("key", probeKey)
                    .put("name", "Тихие часы").put("start", oldAt).put("at", oldAt)
                    .put("quietEnabled", true).put("quietFrom", "22:00").put("quietTo", "08:00")
                    .put("quietDeferred", true).put("deliveryPending", true)
                    .put("missedHours", 6).put("retryAt", System.currentTimeMillis() + 3600000));
                check(prefs.edit().putString("rows", stored.toString()).commit(), "quiet fixture");
                var released = new JSONObject().put("key", probeKey).put("name", "Тихие часы")
                    .put("start", oldAt).put("at", oldAt).put("quietEnabled", false)
                    .put("missedHours", 6).put("repeatEnabled", true).put("repeatMinutes", 15);
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray().put(released)); return null; });
                try {
                    waitUntil(() -> notifications.getActiveNotifications().length > 0, "quiet deferral not released");
                } catch (AssertionError error) {
                    throw new AssertionError("quiet fixture rows=" + prefs.getString("rows", "{}")
                        + " journal=" + prefs.getString("journal", "[]") + " active="
                        + notifications.getActiveNotifications().length, error);
                }
                check(notifications.getActiveNotifications().length == 1, "duplicate quiet notification");
                var activeNote = notifications.getActiveNotifications()[0];
                long postedAt = activeNote.getPostTime();
                var savedRows = new JSONObject(prefs.getString("rows", "{}"));
                savedRows.getJSONObject(probeKey).put("quietRepeat", true).put("quietEnabled", true)
                    .put("repeatOriginalAt", System.currentTimeMillis() - 1000)
                    .put("repeatAt", System.currentTimeMillis() + 3600000);
                check(prefs.edit().putString("rows", savedRows.toString()).commit(), "quiet repeat fixture");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray().put(released)); return null; });
                waitUntil(() -> new JSONObject(prefs.getString("rows", "{}")).getJSONObject(probeKey)
                    .optInt("repeatCount") == 1, "quiet repeat not released");
                postedAt = notifications.getActiveNotifications()[0].getPostTime();
                savedRows = new JSONObject(prefs.getString("rows", "{}"));
                savedRows.getJSONObject(probeKey).put("repeatAt", System.currentTimeMillis() - 1);
                check(prefs.edit().putString("rows", savedRows.toString()).commit(), "repeat fixture");
                main(() -> {
                    new TaskScheduler(c).sync(OWNER, new JSONArray().put(released.put("repeatEnabled", false)));
                    return null;
                });
                SystemClock.sleep(300);
                check(notifications.getActiveNotifications().length == 1
                    && notifications.getActiveNotifications()[0].getPostTime() == postedAt, "disabled repeat buzzed");
                long enabledAt = System.currentTimeMillis();
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray().put(released.put("repeatEnabled", true))); return null; });
                savedRows = new JSONObject(prefs.getString("rows", "{}"));
                long enabledRepeatAt = savedRows.getJSONObject(probeKey).getLong("repeatAt");
                check(enabledRepeatAt >= enabledAt + 15 * 60000 && enabledRepeatAt < enabledAt + 15 * 60000 + 10000,
                    "enabling repeat must schedule the next alert");
                savedRows.getJSONObject(probeKey).put("missed", true)
                    .put("repeatAt", System.currentTimeMillis() - 1).put("repeatCount", 0);
                check(prefs.edit().putString("rows", savedRows.toString()).commit(), "missed repeat fixture");
                main(() -> {
                    new TaskScheduler(c).sync(OWNER, new JSONArray().put(released.put("repeatEnabled", true)));
                    return null;
                });
                String childToken = new JSONObject(prefs.getString("rows", "{}")).getJSONObject(probeKey).getString("token");
                waitUntil(() -> java.util.Arrays.stream(notifications.getActiveNotifications())
                    .anyMatch(note -> childToken.equals(note.getTag())
                        && note.getNotification().getGroupAlertBehavior() == android.app.Notification.GROUP_ALERT_ALL),
                    "missed repeat must alert");
                savedRows = new JSONObject(prefs.getString("rows", "{}"));
                String token = savedRows.getJSONObject(probeKey).getString("token");
                main(() -> { new TaskScheduler(c).resolve(token, 15); return null; });
                check(!new JSONObject(prefs.getString("rows", "{}")).getJSONObject(probeKey).has("missed"),
                    "snoozed reminder must not retain missed group");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray()); return null; });
                waitUntil(() -> notifications.getActiveNotifications().length == 0, "regression cleanup");
                // Upgrading from a release that did not persist lastPostedAt
                // must retain and redact an already posted notification.
                long legacyAt = System.currentTimeMillis() - 60000;
                var legacy = new JSONObject().put("key", "legacy-privacy").put("name", "Старая задача")
                    .put("start", legacyAt).put("at", legacyAt).put("token", "legacy-token")
                    .put("visibility", "full");
                check(prefs.edit().putString("rows", new JSONObject().put("legacy-privacy", legacy).toString()).commit(), "legacy fixture");
                main(() -> {
                    var note = new android.app.Notification.Builder(c, TaskScheduler.CHANNEL)
                        .setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Старая задача").build();
                    notifications.notify("legacy-token", 2, note);
                    new TaskScheduler(c).sync(OWNER, new JSONArray().put(new JSONObject()
                        .put("key", "legacy-privacy").put("name", "Старая задача")
                        .put("start", legacyAt).put("at", legacyAt).put("visibility", "hidden")));
                    return null;
                });
                waitUntil(() -> java.util.Arrays.stream(notifications.getActiveNotifications())
                    .anyMatch(note -> "legacy-token".equals(note.getTag())
                        && note.getNotification().visibility == android.app.Notification.VISIBILITY_SECRET),
                    "legacy notification lost on privacy change");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray()); return null; });
                waitUntil(() -> notifications.getActiveNotifications().length == 0, "legacy cleanup");
                // A token may exist after a failed first post. A privacy change
                // must not bypass quiet hours or publish that first alert early.
                var clock = java.time.ZonedDateTime.now();
                var hhmm = DateTimeFormatter.ofPattern("HH:mm");
                String quietFrom = clock.minusHours(1).format(hhmm), quietTo = clock.plusHours(1).format(hhmm);
                long firstAt = System.currentTimeMillis() - 600000;
                var firstRow = new JSONObject().put("key", "privacy-first").put("name", "Первая доставка")
                    .put("start", firstAt).put("at", firstAt).put("token", "unposted-token")
                    .put("visibility", "full").put("deliveryPending", true).put("attempt", 1)
                    .put("quietDeferred", true).put("retryAt", System.currentTimeMillis() + 3600000);
                check(prefs.edit().putString("rows", new JSONObject().put("privacy-first", firstRow).toString()).commit(), "first privacy fixture");
                var firstItem = new JSONObject().put("key", "privacy-first").put("name", "Первая доставка")
                    .put("start", firstAt).put("at", firstAt).put("visibility", "hidden")
                    .put("quietEnabled", true).put("quietFrom", quietFrom).put("quietTo", quietTo);
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray().put(firstItem)); return null; });
                SystemClock.sleep(300);
                check(notifications.getActiveNotifications().length == 0
                    && !new JSONObject(prefs.getString("rows", "{}")).getJSONObject("privacy-first").has("lastPostedAt"),
                    "privacy change delivered first alert during quiet hours");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray().put(firstItem.put("quietEnabled", false))); return null; });
                waitUntil(() -> notifications.getActiveNotifications().length == 1, "first alert not released");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray()); return null; });
                waitUntil(() -> notifications.getActiveNotifications().length == 0, "privacy fixture cleanup");
                var zoneRows = new JSONObject().put("zone-regression", new JSONObject().put("key", "zone-regression")
                    .put("name", "Смена пояса").put("start", System.currentTimeMillis() - 600000)
                    .put("at", System.currentTimeMillis() - 600000).put("quietDeferred", true)
                    .put("deliveryPending", true).put("quietEnabled", false)
                    .put("retryAt", System.currentTimeMillis() + 3600000));
                check(prefs.edit().putString("rows", zoneRows.toString()).putString("deliveryZone", "old-zone").commit(), "zone fixture");
                main(() -> { new TaskScheduler(c).refresh(); return null; });
                waitUntil(() -> notifications.getActiveNotifications().length == 1, "zone deferral not recalculated");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray()); return null; });
                waitUntil(() -> notifications.getActiveNotifications().length == 0, "zone cleanup");
                var groupedRows = new JSONObject();
                long missedAt = System.currentTimeMillis() - 600000;
                for (String id : new String[]{"missed-a", "missed-b"}) {
                    groupedRows.put(id, new JSONObject().put("key", id).put("name", "Пропущено")
                        .put("start", missedAt).put("at", missedAt).put("missedHours", 24));
                }
                check(prefs.edit().putString("rows", groupedRows.toString()).commit(), "group fixture");
                main(() -> { new TaskScheduler(c).refresh(); return null; });
                waitUntil(() -> java.util.Arrays.stream(notifications.getActiveNotifications())
                    .anyMatch(note -> "pyl-missed-summary".equals(note.getTag())), "first missed summary");
                groupedRows = new JSONObject(prefs.getString("rows", "{}"));
                for (String id : new String[]{"missed-c", "missed-d"}) {
                    groupedRows.put(id, new JSONObject().put("key", id).put("name", "Новая группа")
                        .put("start", missedAt).put("at", missedAt).put("missedHours", 24));
                }
                check(prefs.edit().putString("rows", groupedRows.toString()).commit(), "second group fixture");
                main(() -> { new TaskScheduler(c).refresh(); return null; });
                waitUntil(() -> java.util.Arrays.stream(notifications.getActiveNotifications())
                    .anyMatch(note -> "pyl-missed-summary".equals(note.getTag())
                        && (note.getNotification().flags & android.app.Notification.FLAG_ONLY_ALERT_ONCE) == 0),
                    "new missed group must alert");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray()); return null; });
                waitUntil(() -> notifications.getActiveNotifications().length == 0, "group cleanup");
                main(() -> {
                    var summary = new android.app.Notification.Builder(c, TaskScheduler.CHANNEL)
                        .setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Тест сводки")
                        .setGroup("pyl-missed").setGroupSummary(true).build();
                    notifications.notify("pyl-missed-summary", 3, summary);
                    new TaskScheduler(c).selectOwner("other-isolated-emulator");
                    new TaskScheduler(c).selectOwner(OWNER);
                    return null;
                });
                waitUntil(() -> notifications.getActiveNotifications().length == 0, "old account summary retained");
                main(() -> { ReminderReceiver.send(c, "Проверка из профиля", "Доставка", "#open=quests", "pyl-test-notification"); return null; });
                waitUntil(() -> java.util.Arrays.stream(notifications.getActiveNotifications())
                    .anyMatch(note -> "pyl-test-notification".equals(note.getTag())), "profile test notification not delivered");
                notifications.cancel("pyl-test-notification", 1);
                waitUntil(() -> notifications.getActiveNotifications().length == 0, "test notification not cleared");
            }

            check(Settings.canDrawOverlays(c) == overlay, "overlay permission");
            check(TaskScheduler.exact(c), "exact alarms disabled");
            check(notifications.getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_ALL, "DND");
            var channel = TaskScheduler.channel(c);
            check(channel.getImportance() == NotificationManager.IMPORTANCE_HIGH && channel.shouldVibrate(), "channel");
            long trigger = System.currentTimeMillis() + (cold ? 20000 : 6000);
            long start = trigger + (overlay ? 15 * 60000 : 0), end = start + 90 * 60000;
            // A new occurrence must not inherit the previous run's snoozed token.
            String key = new JSONArray().put("range").put(start).put(end).put(overlay ? 15 : 0).toString();
            var row = new JSONObject().put("key", key).put("at", trigger).put("name", TITLE)
                .put("start", start).put("end", end).put("sphere", "Карьера и бизнес").put("sphereIcon", "💼")
                .put("priority", "Высокий").put("priorityColor", "#ff9d49")
                .put("project", "Проект").put("stage", "Проверка").put("description", "Описание задачи");
            main(() -> {
                new TaskScheduler(c).selectOwner(OWNER);
                new TaskScheduler(c).sync(OWNER, new JSONArray().put(row));
                return null;
            });
            var scheduled = new JSONObject(prefs.getString("rows", "{}")).getJSONObject(key);
            check(scheduled.getLong("at") == trigger && !scheduled.has("token"), "unexpected schedule " + scheduled);
            check(System.currentTimeMillis() < trigger && main(PopupCheck::popup) == null, "early popup");
            if (cold) {
                // Leave the scheduled alarm in place and let adb verify the new process and window.
                check(prefs.edit().commit(), "failed to flush cold alarm");
                report.putString("stream", "POPUP_ARMED pid=" + android.os.Process.myPid() + " at=" + trigger);
                finish(Activity.RESULT_OK, report);
                return;
            }
            waitUntil(() -> notifications.getActiveNotifications().length == 1, "no notification from AlarmManager");
            trace.append("overlay=").append(overlay).append(", delayMs=").append(System.currentTimeMillis() - trigger).append(", ");
            var note = notifications.getActiveNotifications()[0].getNotification();
            check(note.actions.length == 4, "missing actions");
            check(note.visibility == android.app.Notification.VISIBILITY_PRIVATE, "respect system lock-screen privacy");
            check(channel.getSound() != null && channel.shouldVibrate()
                && channel.getImportance() >= NotificationManager.IMPORTANCE_HIGH, "alert channel");
            var fmt = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT).withZone(ZoneId.systemDefault());
            String from = fmt.format(Instant.ofEpochMilli(start)), to = fmt.format(Instant.ofEpochMilli(end));
            String summary = note.extras.getString(android.app.Notification.EXTRA_TEXT, "");
            check(summary.contains(from) && summary.contains(to), "range: " + summary);
            trace.append("alarm, vibration channel, 4 actions, range ").append(from).append(" - ").append(to);
            if (overlay) {
                waitUntil(() -> popup() != null, "no overlay on launcher");
                main(() -> {
                    View root = popup();
                    var params = (WindowManager.LayoutParams) root.getLayoutParams();
                    check((params.gravity & Gravity.VERTICAL_GRAVITY_MASK) == Gravity.BOTTOM, "gravity");
                    int[] xy = new int[2];
                    root.getLocationOnScreen(xy);
                    var screen = new Point();
                    c.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealSize(screen);
                    int gap = screen.y - xy[1] - root.getHeight();
                    float density = c.getResources().getDisplayMetrics().density;
                    trace.append(", screen=").append(screen).append(", top=").append(xy[1])
                        .append(", height=").append(root.getHeight()).append(", gap=").append(gap);
                    check(xy[1] > 0 && gap >= 0 && gap < 100 * density, "not near bottom");
                    check(find(root, TITLE) != null, "wrong task");
                    for (String action : new String[]{"Отсрочка", "Фокус", "Завершить"}) {
                        View button = find(root, action);
                        Rect visible = new Rect();
                        check(button != null && button.isClickable() && button.getLocalVisibleRect(visible)
                            && visible.height() == button.getHeight() && visible.width() == button.getWidth(), action);
                    }
                    return null;
                });
                tap("Отсрочка");
                tap("5");
                waitUntil(() -> popup() == null && notifications.getActiveNotifications().length == 0, "dismiss after snooze");
                var saved = new JSONObject(prefs.getString("rows", "{}")).getJSONObject(key);
                check(saved.getBoolean("snoozed") && saved.getLong("start") == start && saved.getLong("end") == end
                    && Math.abs(saved.getLong("at") - System.currentTimeMillis() - 300000) < 15000, "snooze moved task");
                trace.append(", touch snooze 5m OK");
            } else {
                SystemClock.sleep(800);
                check(main(PopupCheck::popup) == null, "overlay without permission");
                trace.append(", notification fallback OK");
                var originalKey = notifications.getActiveNotifications()[0].getKey();
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray().put(row.put("visibility", "title"))); return null; });
                waitUntil(() -> {
                    var current = notifications.getActiveNotifications();
                    return current.length == 1 && current[0].getNotification().publicVersion != null;
                }, "missing title-only replacement");
                var current = notifications.getActiveNotifications()[0];
                var redacted = current.getNotification().publicVersion;
                check(originalKey.equals(current.getKey()), "visibility change created a new notification");
                check(TITLE.contentEquals(redacted.extras.getCharSequence(android.app.Notification.EXTRA_TITLE)),
                    "wrong title-only payload");
                check(redacted.extras.getCharSequence(android.app.Notification.EXTRA_TEXT) == null,
                    "title-only payload leaked details");
                var pendingRows = new JSONObject(prefs.getString("rows", "{}"));
                pendingRows.getJSONObject(key).put("deliveryPending", true).put("attempt", 1)
                    .put("retryAt", System.currentTimeMillis() + 3600000);
                check(prefs.edit().putString("rows", pendingRows.toString()).commit(), "visibility retry fixture");
                main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray().put(row.put("visibility", "hidden"))); return null; });
                waitUntil(() -> {
                    var active = notifications.getActiveNotifications();
                    return active.length == 1 && active[0].getNotification().visibility == android.app.Notification.VISIBILITY_SECRET;
                }, "hidden notification is not set to secret");
                check(originalKey.equals(notifications.getActiveNotifications()[0].getKey()), "duplicate hidden notification");
                trace.append(", lock-screen payload and no duplicate OK");
            }
            main(() -> { new TaskScheduler(c).sync(OWNER, new JSONArray()); return null; });
            // Finish the test process only after pending SharedPreferences writes have drained.
            check(prefs.edit().commit(), "failed to flush fixture");
            report.putString("stream", "POPUP_PASS " + trace);
            result = Activity.RESULT_OK;
        } catch (Throwable error) {
            report.putString("stream", "POPUP_FAIL " + trace + "\n" + Log.getStackTraceString(error));
        }
        finish(result, report);
    }
}
