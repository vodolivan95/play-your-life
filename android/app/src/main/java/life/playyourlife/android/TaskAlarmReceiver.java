package life.playyourlife.android;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.UUID;

public final class TaskAlarmReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        var scheduler = new TaskScheduler(context);
        if (TaskScheduler.PROBE.equals(intent.getAction())) {
            ReminderReceiver.send(context, "Проверка уведомления", "Проверь баннер, звук и вибрацию.", "#open=quests", "pyl-test-notification");
        } else if (TaskScheduler.RESOLVE.equals(intent.getAction())) {
            scheduler.resolve(intent.getStringExtra("token"), intent.getIntExtra("minutes", 0));
        } else if (Intent.ACTION_TIME_CHANGED.equals(intent.getAction())
                || Intent.ACTION_TIMEZONE_CHANGED.equals(intent.getAction())) scheduler.refresh(true);
        else scheduler.refresh();
    }
}

/** One OS alarm for the next deadline. All mutations run on Android's main thread. */
final class TaskScheduler {
    static final String CHANNEL = "pyl-task-alerts-v1";
    static final String CHANNEL_DND = "pyl-task-alerts-dnd-v1";
    static final String ACTION = "pyl.task.action";
    private static final String WAKE = "pyl.task.wake";
    static final String RESOLVE = "pyl.task.resolve";
    static final String PROBE = "pyl.task.probe";
    private static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;
    private static final long MINUTE = 60000L;
    private static final Handler timer = new Handler(Looper.getMainLooper());
    private static MainActivity foreground;
    private final Context context;
    private final NotificationManager notifications;
    private final AlarmManager alarms;
    private final SharedPreferences store;
    private final String owner;
    private JSONObject rows;

    TaskScheduler(Context c) {
        context = c.getApplicationContext();
        notifications = context.getSystemService(NotificationManager.class);
        alarms = context.getSystemService(AlarmManager.class);
        store = context.getSharedPreferences("task-alarms", Context.MODE_PRIVATE);
        owner = store.getString("owner", "");
        try { rows = new JSONObject(store.getString("rows", "{}")); }
        catch (JSONException ignored) { rows = new JSONObject(); }
    }

    static void resume(MainActivity activity) {
        foreground = activity;
        TaskOverlay.hide();
        new TaskScheduler(activity).refresh();
    }

    static void pause(MainActivity activity) {
        if (foreground == activity) {
            foreground = null;
            timer.removeCallbacksAndMessages(null);
        }
    }

    static boolean dndAccess(Context context) {
        return Build.VERSION.SDK_INT < 23 || context.getSystemService(NotificationManager.class).isNotificationPolicyAccessGranted();
    }

    static String channelId(Context context) { return dndAccess(context) ? CHANNEL_DND : CHANNEL; }
    static String importantChannelId(Context context) { return dndAccess(context) ? "pyl-task-important-dnd-v1" : "pyl-task-important-v1"; }

    static boolean exact(Context context) {
        return Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    static NotificationChannel channel(Context context) {
        var manager = context.getSystemService(NotificationManager.class);
        String id = channelId(context);
        var channel = manager.getNotificationChannel(id);
        if (channel == null) {
            channel = new NotificationChannel(id, "Напоминания о задачах", NotificationManager.IMPORTANCE_HIGH);
            if (Build.VERSION.SDK_INT >= 29) channel.setBypassDnd(dndAccess(context));
            channel.setSound(android.provider.Settings.System.DEFAULT_NOTIFICATION_URI,
                new android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_EVENT)
                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
            channel.setVibrationPattern(new long[]{0, 220, 100, 300});
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        return channel;
    }

    boolean hasGuestCommand() {
        if (!"local".equals(owner)) return false;
        for (var it = rows.keys(); it.hasNext();) {
            var row = rows.optJSONObject(it.next());
            if (row != null && row.has("command")) return true;
        }
        return false;
    }

    void selectOwner(String next) {
        if (owner.equals(next)) return;
        for (var it = rows.keys(); it.hasNext();) cancel(rows.optJSONObject(it.next()));
        alarms.cancel(wake());
        notifications.cancel("pyl-missed-summary", 3);
        timer.removeCallbacksAndMessages(null);
        TaskOverlay.hide();
        store.edit().clear().putString("owner", next).apply();
    }

    void sync(String account, JSONArray items) throws JSONException {
        if (owner.isEmpty() || !owner.equals(account)) return;
        var updated = new JSONObject();
        int added = 0;
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            String key = item.getString("key");
            long at = item.getLong("at");
            JSONObject row = rows.optJSONObject(key);
            if (row == null) {
                if (at <= now - 5 * MINUTE) continue;
                row = new JSONObject().put("at", at).put("eventId", UUID.randomUUID().toString());
                added++;
            } else if (!row.has("eventId")) {
                row.put("eventId", UUID.randomUUID().toString());
            }
            if (row != null && !row.has("snoozed") && !row.has("token") && !row.has("dismissed")) {
                row.put("at", at);
            }
            if (row.has("dismissed") && at <= now - 5 * MINUTE) continue;
            int previousRepeatMinutes = row.optInt("repeatMinutes", 15);
            boolean previousRepeatEnabled = row.optBoolean("repeatEnabled");
            // Quiet deferral and transport retry have different clocks. Re-evaluate only
            // the former when the user changes quiet hours.
            boolean quietChanged = row.optBoolean("quietEnabled") != item.optBoolean("quietEnabled")
                || !row.optString("quietFrom", "22:00").equals(item.optString("quietFrom", "22:00"))
                || !row.optString("quietTo", "08:00").equals(item.optString("quietTo", "08:00"));
            if (quietChanged && row.optBoolean("quietDeferred")) row.remove("retryAt");
            if (quietChanged && row.optBoolean("quietRepeat")) {
                row.put("repeatAt", row.optLong("repeatOriginalAt", now));
                row.remove("quietRepeat"); row.remove("repeatOriginalAt");
            }
            String visibility = item.optString("visibility", "full");
            if (row.has("token") && !visibility.equals(row.optString("visibility", "full"))) {
                row.put("refreshVisibility", true);
                row.remove("visibilityRetryAt");
                TaskOverlay.remove(row.optString("token"));
            }
            row.put("key", key).put("name", item.getString("name")).put("start", item.getLong("start"))
                .put("sphere", item.optString("sphere")).put("project", item.optString("project"))
                .put("sphereIcon", item.optString("sphereIcon")).put("stage", item.optString("stage"))
                .put("priority", item.optString("priority")).put("priorityColor", item.optString("priorityColor"))
                .put("description", item.optString("description")).put("visibility", visibility)
                .put("end", item.optLong("end")).put("localStart", item.opt("localStart"))
                .put("localEnd", item.opt("localEnd")).put("advance", item.getLong("start") - at)
                .put("quietEnabled", item.optBoolean("quietEnabled"))
                .put("quietFrom", item.optString("quietFrom", "22:00")).put("quietTo", item.optString("quietTo", "08:00"))
                .put("repeatEnabled", item.optBoolean("repeatEnabled"))
                .put("repeatMinutes", Math.min(1440, Math.max(1, item.optInt("repeatMinutes", 15))))
                .put("missedHours", Math.min(24, Math.max(0, item.optInt("missedHours", 24))));
            if (!row.optBoolean("repeatEnabled")) {
                row.remove("repeatAt"); row.remove("quietRepeat"); row.remove("repeatOriginalAt");
                if (row.optBoolean("retryRepeat")) {
                    row.remove("retryRepeat"); row.remove("deliveryPending"); row.remove("retryAt"); row.remove("attempt");
                }
            } else if (row.has("token") && !previousRepeatEnabled && !row.optBoolean("deliveryPending")) {
                row.put("repeatAt", TaskDeliveryPolicy.nextRepeat(now, true, row.optInt("repeatMinutes", 15), row.optInt("repeatCount")));
            } else if (row.has("token") && previousRepeatMinutes != row.optInt("repeatMinutes", 15)) {
                if (row.optBoolean("retryRepeat")) {
                    row.remove("retryRepeat"); row.remove("deliveryPending"); row.remove("retryAt"); row.remove("attempt");
                }
                row.remove("quietRepeat"); row.remove("repeatOriginalAt");
                row.put("repeatAt", TaskDeliveryPolicy.rescheduleRepeat(row.optLong("lastPostedAt", now), now,
                    row.optInt("repeatMinutes", 15), row.optInt("repeatCount")));
            } else if (row.has("token") && !row.has("repeatAt") && !row.optBoolean("deliveryPending")) {
                row.put("repeatAt", TaskDeliveryPolicy.nextRepeat(now, true, row.optInt("repeatMinutes", 15), row.optInt("repeatCount")));
            }
            updated.put(key, row);
        }
        JSONObject previous = rows;
        rows = updated;
        if (!saveRows()) { rows = previous; throw new JSONException("Не удалось сохранить расписание"); }
        if (added > 0) journal("scheduled");
        // Cancel obsolete alarms only after the replacement schedule is durable.
        for (var it = previous.keys(); it.hasNext();) {
            String key = it.next();
            if (!updated.has(key)) cancel(previous.optJSONObject(key));
        }
        refresh();
    }

    private PendingIntent wake() {
        return PendingIntent.getBroadcast(context, 0,
            new Intent(context, TaskAlarmReceiver.class).setAction(WAKE), FLAGS);
    }

    private void arm(long next) {
        timer.removeCallbacksAndMessages(null);
        if (next == Long.MAX_VALUE) { alarms.cancel(wake()); return; }
        if (foreground != null) {
            timer.postDelayed(() -> new TaskScheduler(context).refresh(),
                Math.max(1, next - System.currentTimeMillis()));
        }
        if (exact(context)) {
            try {
                alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake());
                return;
            } catch (SecurityException ignored) { /* revoked between check and set */ }
        }
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, wake());
    }

    private static void localTimes(JSONObject row) throws JSONException {
        try {
            var zone = ZoneId.systemDefault();
            if (row.has("localStart")) {
                long start = LocalDateTime.parse(row.getString("localStart")).atZone(zone).toInstant().toEpochMilli();
                row.put("start", start);
                if (!row.has("snoozed") && !row.has("token")) row.put("at", start - row.optLong("advance"));
            }
            if (row.has("localEnd"))
                row.put("end", LocalDateTime.parse(row.getString("localEnd")).atZone(zone).toInstant().toEpochMilli());
        } catch (DateTimeParseException ignored) { /* use the WebView timestamp */ }
    }

    private boolean saveRows() {
        // Persist the token before posting, so a process restart reuses the same notification identity.
        if (!owner.isEmpty() || store.contains("rows"))
            return store.edit().putString("rows", rows.toString()).commit();
        return true;
    }

    private String deviceId() {
        String id = store.getString("deviceId", "");
        if (!id.isEmpty()) return id;
        id = UUID.randomUUID().toString();
        store.edit().putString("deviceId", id).apply();
        return id;
    }

    private void journal(String event) {
        JSONArray log;
        try { log = new JSONArray(store.getString("journal", "[]")); }
        catch (JSONException ignored) { log = new JSONArray(); }
        JSONArray next = new JSONArray();
        for (int i = Math.max(0, log.length() - 98); i < log.length(); i++) next.put(log.opt(i));
        try { next.put(new JSONObject().put("id", UUID.randomUUID().toString()).put("deviceId", deviceId()).put("at", System.currentTimeMillis()).put("event", event)); }
        catch (JSONException ignored) { return; }
        // No task titles, account IDs or descriptions in the journal.
        store.edit().putString("journal", next.toString()).apply();
    }

    JSONObject diagnostics() throws JSONException {
        int pending = 0;
        long next = Long.MAX_VALUE;
        for (var it = rows.keys(); it.hasNext();) {
            var row = rows.optJSONObject(it.next());
            if (row == null || row.has("dismissed") || row.has("command")) continue;
            if (row.optBoolean("deliveryPending")) pending++;
            if (!row.has("token")) next = Math.min(next, row.optLong("at", Long.MAX_VALUE));
            else next = Math.min(next, Math.min(row.optLong("retryAt", Long.MAX_VALUE), row.optLong("repeatAt", Long.MAX_VALUE)));
        }
        JSONArray log;
        try { log = new JSONArray(store.getString("journal", "[]")); }
        catch (JSONException ignored) { log = new JSONArray(); }
        return new JSONObject().put("type", "diagnostics").put("schema", 1).put("deviceId", deviceId()).put("pending", pending)
            .put("nextAt", next == Long.MAX_VALUE ? 0 : next).put("journal", log);
    }

    static void scheduleProbe(Context context) {
        var alarm = context.getSystemService(AlarmManager.class);
        var intent = PendingIntent.getBroadcast(context, 1, new Intent(context, TaskAlarmReceiver.class).setAction(PROBE), FLAGS);
        long when = System.currentTimeMillis() + MINUTE;
        if (exact(context)) {
            try { alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, intent); return; }
            catch (SecurityException ignored) { }
        }
        alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, intent);
    }

    private long quietUntil(JSONObject row, long now) {
        return TaskDeliveryPolicy.quietUntil(now, row.optBoolean("quietEnabled"),
            row.optString("quietFrom", "22:00"), row.optString("quietTo", "08:00"), ZoneId.systemDefault());
    }

    void refresh() { refresh(false); }

    void refresh(boolean timeChanged) {
        String zone = ZoneId.systemDefault().getId();
        boolean recheckQuiet = timeChanged || !zone.equals(store.getString("deliveryZone", zone));
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        int eligibleMissed = 0, newlyGrouped = 0;
        for (var it = rows.keys(); it.hasNext();) {
            var row = rows.optJSONObject(it.next());
            if (row != null && !row.has("dismissed") && !row.has("token") && !row.optBoolean("quietDeferred")
                    && now - row.optLong("at", now) > 5 * MINUTE
                    && now - row.optLong("at", now) <= row.optInt("missedHours", 24) * 60L * MINUTE) eligibleMissed++;
        }
        JSONArray active = new JSONArray();
        try {
            for (var it = rows.keys(); it.hasNext();) {
                var row = rows.getJSONObject(it.next());
                if (row.has("dismissed")) continue;
                if (row.has("command")) {
                    if (row.has("token")) active.put(new JSONObject().put("key", row.getString("key"))
                        .put("token", row.getString("token")).put("command", row.opt("command")));
                    continue;
                }
                if (recheckQuiet) {
                    if (row.optBoolean("quietDeferred") && row.optInt("attempt", 0) == 0) row.remove("retryAt");
                    if (row.optBoolean("quietRepeat")) {
                        row.put("repeatAt", row.optLong("repeatOriginalAt", now));
                        row.remove("quietRepeat"); row.remove("repeatOriginalAt");
                    }
                }
                // Older releases persisted a token after a successful post, but
                // did not record lastPostedAt. A failed first post instead has
                // deliveryPending=true. Migrate before processing privacy changes.
                if (row.has("token") && !row.has("lastPostedAt") && !row.optBoolean("deliveryPending")) {
                    row.put("lastPostedAt", Math.min(now, row.optLong("at", now)));
                }
                localTimes(row);
                long at = row.getLong("at");
                if (!row.has("token") && at > now) { next = Math.min(next, at); continue; }
                if (!row.has("token") && TaskDeliveryPolicy.expired(now, at, row.optInt("missedHours", 24), row.optBoolean("quietDeferred"))) {
                    row.put("dismissed", true); journal("expired"); continue;
                }
                if (row.optBoolean("deliveryPending") && row.optInt("attempt") > 0
                        && TaskDeliveryPolicy.expireFailedDelivery(now, at, row.optInt("missedHours", 24),
                            row.optBoolean("quietDeferred"), row.has("lastPostedAt") || row.optBoolean("retryRepeat"))) {
                    cancel(row); row.put("dismissed", true); journal("expired"); continue;
                }
                // Privacy changes must not wait behind a delivery retry or quiet hours.
                // If replacement fails, remove the old, potentially more revealing notification.
                // A token is persisted before the first post. It does not prove that
                // Android received it. Remove any uncertain old payload, then let
                // normal delivery honor quiet hours and transport retries.
                if (row.optBoolean("refreshVisibility") && !row.has("lastPostedAt")) {
                    cancel(row);
                    row.remove("refreshVisibility"); row.remove("visibilityRetryAt");
                }
                if (row.optBoolean("refreshVisibility") && row.has("token")) {
                    long visibilityRetry = row.optLong("visibilityRetryAt", 0);
                    if (visibilityRetry > now) {
                        next = Math.min(next, visibilityRetry);
                        active.put(new JSONObject().put("key", row.getString("key")).put("token", row.getString("token")));
                        continue;
                    }
                    boolean replaced = false;
                    try { replaced = post(row, true); } catch (RuntimeException error) { journal("visibility_error_" + error.getClass().getSimpleName()); }
                    if (!replaced) {
                        cancel(row);
                        long retry = now + TaskDeliveryPolicy.retryDelay(Math.max(1, row.optInt("attempt", 1)));
                        row.put("visibilityRetryAt", retry);
                        next = Math.min(next, retry);
                        active.put(new JSONObject().put("key", row.getString("key")).put("token", row.getString("token")));
                        continue;
                    }
                    row.remove("refreshVisibility"); row.remove("visibilityRetryAt");
                }
                boolean pending = !row.has("token") || row.optBoolean("deliveryPending");
                long retryAt = row.optLong("retryAt", 0);
                if (pending && retryAt > now) {
                    next = Math.min(next, retryAt);
                    if (row.has("token")) active.put(new JSONObject().put("key", row.getString("key")).put("token", row.getString("token")));
                    continue;
                }
                long quiet = quietUntil(row, now);
                if (pending && quiet > now && !row.optBoolean("refreshVisibility")) {
                    row.put("deliveryPending", true);
                    row.put("retryAt", quiet).put("quietDeferred", true);
                    next = Math.min(next, quiet);
                    if (row.has("token")) active.put(new JSONObject().put("key", row.getString("key")).put("token", row.getString("token")));
                    continue;
                }
                long repeat = row.optLong("repeatAt", Long.MAX_VALUE);
                boolean repeatNow = row.optBoolean("repeatEnabled")
                    && ((!pending && repeat <= now) || row.optBoolean("retryRepeat"));
                if (repeatNow && quiet > now) {
                    if (!row.optBoolean("quietRepeat")) row.put("repeatOriginalAt", repeat);
                    row.put("quietRepeat", true).put("repeatAt", quiet);
                    next = Math.min(next, quiet);
                    repeatNow = false;
                }
                if (pending || repeatNow) {
                    if (!row.has("token")) {
                        row.put("token", UUID.randomUUID().toString());
                        row.put("deliveryPending", true);
                    }
                    if (repeatNow) row.put("alertAgain", true);
                    if (!repeatNow && !row.optBoolean("quietDeferred") && eligibleMissed > 1 && now - at > 5 * MINUTE) row.put("missed", true);
                    if (!saveRows()) { next = Math.min(next, now + 30000); continue; }
                    boolean firstDelivery = !row.has("lastPostedAt") && !repeatNow;
                    boolean posted = false;
                    try { posted = post(row, row.optBoolean("refreshVisibility")); }
                    catch (RuntimeException error) { journal("post_error_" + error.getClass().getSimpleName()); }
                    row.remove("alertAgain");
                    if (posted) {
                        if (firstDelivery && row.optBoolean("missed")) newlyGrouped++;
                        row.remove("deliveryPending"); row.remove("refreshVisibility");
                        row.remove("retryAt"); row.remove("attempt"); row.remove("retryRepeat"); row.remove("quietDeferred"); row.remove("quietRepeat"); row.remove("repeatOriginalAt");
                        int count = row.optInt("repeatCount", 0) + (repeatNow ? 1 : 0);
                        row.put("repeatCount", count).put("lastPostedAt", now);
                        long nextRepeat = TaskDeliveryPolicy.nextRepeat(now, row.optBoolean("repeatEnabled"),
                            row.optInt("repeatMinutes", 15), count);
                        row.put("repeatAt", nextRepeat);
                        journal(repeatNow ? "repeat_posted" : "posted_to_android");
                    } else {
                        if (repeatNow) row.put("retryRepeat", true);
                        int attempt = Math.min(20, row.optInt("attempt", 0) + 1);
                        long retryTime = now + TaskDeliveryPolicy.retryDelay(attempt);
                        row.put("attempt", attempt).put("deliveryPending", true).put("retryAt", retryTime);
                        next = Math.min(next, retryTime);
                        journal("delivery_unavailable");
                        // The system can reject a post while the app is open. Keep the
                        // in-app card actionable independently of the transport retry.
                        active.put(new JSONObject().put("key", row.getString("key"))
                            .put("token", row.getString("token")).put("command", row.opt("command")));
                        continue;
                    }
                }
                if (row.has("token")) {
                    next = Math.min(next, row.optLong("repeatAt", Long.MAX_VALUE));
                    active.put(new JSONObject().put("key", row.getString("key")).put("token", row.getString("token"))
                        .put("command", row.opt("command")));
                }
            }
            saveRows();
            if ((!owner.isEmpty() || store.contains("rows")) && (recheckQuiet || !store.contains("deliveryZone")))
                store.edit().putString("deliveryZone", zone).apply();
            int grouped = 0;
            for (var it = rows.keys(); it.hasNext();) {
                var row = rows.optJSONObject(it.next());
                if (row != null && row.optBoolean("missed") && row.has("token")
                        && !row.has("dismissed") && !row.has("command") && !row.optBoolean("deliveryPending")) grouped++;
            }
            int previousGroupCount = store.getInt("missedSummaryCount", 0);
            if (grouped != previousGroupCount || newlyGrouped > 0) {
                if (grouped > 0) postMissedSummary(grouped, newlyGrouped > 0);
                else notifications.cancel("pyl-missed-summary", 3);
                store.edit().putInt("missedSummaryCount", grouped).apply();
            }
            arm(next);
            if (foreground != null) foreground.sendAlarms(new JSONObject().put("type", "alarms")
                .put("owner", owner).put("active", active).toString());
        } catch (JSONException ignored) { /* invalid local cache is replaced by the next sync */ }
    }

    private void cancel(JSONObject row) {
        if (row == null || !row.has("token")) return;
        notifications.cancel(row.optString("token"), 2);
        TaskOverlay.remove(row.optString("token"));
    }

    private JSONObject find(String token) {
        if (token == null || token.isEmpty()) return null;
        for (var it = rows.keys(); it.hasNext();) {
            var row = rows.optJSONObject(it.next());
            if (row != null && token.equals(row.optString("token"))) return row;
        }
        return null;
    }

    void retry(String token) {
        var row = find(token);
        if (row == null || !row.has("command")) return;
        row.remove("command");
        refresh();
    }

    void resolve(String token, int minutes) {
        var row = find(token);
        if (row == null) return;
        try {
            if (minutes == 0) row.put("dismissed", true);
            else if (minutes == 5 || minutes == 15 || minutes == 30 || minutes == 60 || minutes == 1440) {
                row.remove("missed"); row.remove("quietDeferred");
                row.put("at", System.currentTimeMillis() + minutes * MINUTE).put("snoozed", true);
            } else return;
            cancel(row);
            row.remove("token");
            row.remove("command"); row.remove("repeatAt"); row.remove("repeatCount"); row.remove("lastPostedAt");
            row.remove("retryAt"); row.remove("deliveryPending"); row.remove("attempt"); row.remove("retryRepeat"); row.remove("quietRepeat"); row.remove("repeatOriginalAt");
            journal(minutes == 0 ? "acknowledged" : "snoozed");
            refresh();
        } catch (JSONException ignored) { }
    }

    // MainActivity is exported. Only accept one-shot capabilities from a live notification.
    void accept(Intent intent) {
        if (!ACTION.equals(intent.getAction())) return;
        String action = intent.getStringExtra("command");
        if (!"open".equals(action) && !"plan".equals(action) && !"focus".equals(action) && !"finish".equals(action)) return;
        var row = find(intent.getStringExtra("token"));
        if (row == null || row.has("command")) return;
        try {
            row.put("command", action);
            cancel(row);
            refresh();
        } catch (JSONException ignored) { }
    }

    static Intent command(Context c, String token, String action) {
        return new Intent(c, MainActivity.class).setAction(ACTION)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("token", token).putExtra("command", action);
    }

    private PendingIntent open(String token, String action) {
        return PendingIntent.getActivity(context, 0, command(context, token, action)
            .setData(Uri.parse("pyl-alarm://" + action + "/" + token)), FLAGS);
    }

    private PendingIntent dismiss(String token, int minutes) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, TaskAlarmReceiver.class)
            .setAction(RESOLVE).setData(Uri.parse("pyl-alarm://resolve/" + token + "/" + minutes))
            .putExtra("token", token).putExtra("minutes", minutes), FLAGS);
    }

    private static String time(JSONObject row) {
        var zone = ZoneId.systemDefault();
        var start = Instant.ofEpochMilli(row.optLong("start")).atZone(zone);
        var date = DateTimeFormatter.ofPattern("d MMM", new Locale("ru"));
        var clock = DateTimeFormatter.ofPattern("HH:mm");
        String text = (start.toLocalDate().equals(LocalDate.now()) ? "Сегодня" : date.format(start)) + ", " + clock.format(start);
        if (row.optLong("end") > row.optLong("start")) {
            var end = Instant.ofEpochMilli(row.optLong("end")).atZone(zone);
            text += " – " + (start.toLocalDate().equals(end.toLocalDate()) ? "" : date.format(end) + ", ") + clock.format(end);
        }
        return text;
    }

    static int priorityColor(JSONObject row) {
        String color = row.optString("priorityColor", "");
        if (!color.matches("#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?")) return 0xffffdb44;
        try { return android.graphics.Color.parseColor(color); }
        catch (IllegalArgumentException ignored) { return 0xffffdb44; }
    }

    private void postMissedSummary(int count, boolean alertNewGroup) {
        if (!ReminderReceiver.permitted(context) || channel(context).getImportance() == NotificationManager.IMPORTANCE_NONE) return;
        try {
            var open = PendingIntent.getActivity(context, 3, new Intent(context, MainActivity.class)
                .setData(Uri.parse("pyl-missed://tasks")).putExtra(ReminderReceiver.ROUTE, "#open=quests"), FLAGS);
            var note = new Notification.Builder(context, channel(context).getId())
                .setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Пропущенные напоминания")
                .setContentText("Напоминаний: " + count).setContentIntent(open).setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE).setOnlyAlertOnce(!alertNewGroup)
                .setGroup("pyl-missed").setGroupSummary(true).build();
            notifications.notify("pyl-missed-summary", 3, note);
        } catch (RuntimeException ignored) { journal("summary_unavailable"); }
    }

    static NotificationChannel importantChannel(Context context) {
        var base = channel(context);
        if (base.getImportance() < NotificationManager.IMPORTANCE_HIGH
                || base.getSound() == null || !base.shouldVibrate()) return base;
        var manager = context.getSystemService(NotificationManager.class);
        String id = importantChannelId(context);
        var important = manager.getNotificationChannel(id);
        if (important == null) {
            important = new NotificationChannel(id, "Важные задачи", NotificationManager.IMPORTANCE_HIGH);
            if (Build.VERSION.SDK_INT >= 29) important.setBypassDnd(dndAccess(context));
            important.setSound(base.getSound(), base.getAudioAttributes());
            important.setVibrationPattern(new long[]{0, 300, 120, 400, 120, 300});
            important.enableVibration(base.shouldVibrate());
            manager.createNotificationChannel(important);
        }
        return important;
    }

    private NotificationChannel deliveryChannel(JSONObject row) {
        String priority = row.optString("priority");
        return "Высокий".equals(priority) || "Критичный".equals(priority)
            ? importantChannel(context) : channel(context);
    }

    private boolean post(JSONObject row, boolean replace) {
        if (!ReminderReceiver.permitted(context)) return false;
        String token = row.optString("token"), name = row.optString("name"), when = time(row);
        var channel = deliveryChannel(row);
        if (channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        var finish = new Notification.Action.Builder(null, "Завершить", open(token, "finish"));
        if (Build.VERSION.SDK_INT >= 31) finish.setAuthenticationRequired(true);
        String summary = when + " · " + row.optString("sphere");
        String detail = summary + "\nПриоритет · " + row.optString("priority");
        if (!row.optString("project").isEmpty()) detail += "\n📁 " + row.optString("project");
        if (!row.optString("stage").isEmpty()) detail += "\nЭтап · " + row.optString("stage");
        if (!row.optString("description").isEmpty()) detail += "\n" + row.optString("description");
        var note = new Notification.Builder(context, channel.getId())
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setColor(priorityColor(row))
            .setCategory(Notification.CATEGORY_REMINDER).setPriority(Notification.PRIORITY_HIGH)
            .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE).setOnlyAlertOnce(!row.optBoolean("alertAgain"))
            .setContentTitle(name).setContentText(summary)
            .setStyle(new Notification.BigTextStyle().bigText(detail))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(open(token, "open")).setDeleteIntent(dismiss(token, 0))
            .addAction(new Notification.Action.Builder(null, "Отсрочка 15 мин", dismiss(token, 15)).build())
            .addAction(new Notification.Action.Builder(null, "Завтра", dismiss(token, 1440)).build())
            .addAction(new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(context, R.drawable.focus_rocket), "Фокус", open(token, "focus")).build())
            .addAction(finish.build());
        if (row.optBoolean("missed")) note.setGroup("pyl-missed").setGroupAlertBehavior(
            row.optBoolean("alertAgain") ? Notification.GROUP_ALERT_ALL : Notification.GROUP_ALERT_SUMMARY);
        String visibility = row.optString("visibility", "full");
        // PRIVATE lets Android reveal full content only when the user allows sensitive lock-screen content.
        if ("hidden".equals(visibility)) note.setVisibility(Notification.VISIBILITY_SECRET);
        if ("title".equals(visibility)) {
            note.setPublicVersion(new Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle(name).build());
        }
        notifications.notify(token, 2, note.build());
        if (!replace && "full".equals(visibility) && foreground == null && Settings.canDrawOverlays(context)
                && notifications.getCurrentInterruptionFilter() == NotificationManager.INTERRUPTION_FILTER_ALL
                && channel.getImportance() >= NotificationManager.IMPORTANCE_HIGH) {
            TaskOverlay.show(context, token, when, row);
        }
        return true;
    }

}
