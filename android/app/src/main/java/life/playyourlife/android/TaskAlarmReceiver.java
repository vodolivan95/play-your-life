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
        if (TaskScheduler.RESOLVE.equals(intent.getAction())) {
            scheduler.resolve(intent.getStringExtra("token"), intent.getIntExtra("minutes", 0));
        } else scheduler.refresh();
    }
}

/** One OS alarm for the next deadline. All mutations run on Android's main thread. */
final class TaskScheduler {
    static final String CHANNEL = "pyl-task-alerts-v1";
    static final String ACTION = "pyl.task.action";
    private static final String WAKE = "pyl.task.wake";
    static final String RESOLVE = "pyl.task.resolve";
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

    static boolean exact(Context context) {
        return Build.VERSION.SDK_INT < 31 || context.getSystemService(AlarmManager.class).canScheduleExactAlarms();
    }

    static NotificationChannel channel(Context context) {
        var manager = context.getSystemService(NotificationManager.class);
        var channel = manager.getNotificationChannel(CHANNEL);
        if (channel == null) {
            channel = new NotificationChannel(CHANNEL, "Напоминания о задачах", NotificationManager.IMPORTANCE_HIGH);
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
        timer.removeCallbacksAndMessages(null);
        TaskOverlay.hide();
        store.edit().clear().putString("owner", next).apply();
    }

    void sync(String account, JSONArray items) throws JSONException {
        if (owner.isEmpty() || !owner.equals(account)) return;
        var updated = new JSONObject();
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            String key = item.getString("key");
            long at = item.getLong("at");
            JSONObject row = rows.optJSONObject(key);
            if (row == null) {
                if (at <= now - 5 * MINUTE) continue;
                row = new JSONObject().put("at", at);
            } else if (!row.has("snoozed") && !row.has("token") && !row.has("dismissed")) {
                row.put("at", at);
            }
            if (row.has("dismissed") && at <= now - 5 * MINUTE) continue;
            String visibility = item.optString("visibility", "full");
            if (row.has("token") && !visibility.equals(row.optString("visibility", "full"))) {
                row.put("refreshVisibility", true);
                TaskOverlay.remove(row.optString("token"));
            }
            row.put("key", key).put("name", item.getString("name")).put("start", item.getLong("start"))
                .put("sphere", item.optString("sphere")).put("project", item.optString("project"))
                .put("sphereIcon", item.optString("sphereIcon")).put("stage", item.optString("stage"))
                .put("priority", item.optString("priority")).put("priorityColor", item.optString("priorityColor"))
                .put("description", item.optString("description")).put("visibility", visibility)
                .put("end", item.optLong("end")).put("localStart", item.opt("localStart"))
                .put("localEnd", item.opt("localEnd")).put("advance", item.getLong("start") - at);
            updated.put(key, row);
        }
        for (var it = rows.keys(); it.hasNext();) {
            String key = it.next();
            if (!updated.has(key)) cancel(rows.optJSONObject(key));
        }
        rows = updated;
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

    void refresh() {
        long now = System.currentTimeMillis(), next = Long.MAX_VALUE;
        JSONArray active = new JSONArray();
        try {
            for (var it = rows.keys(); it.hasNext();) {
                var row = rows.getJSONObject(it.next());
                if (row.has("dismissed")) continue;
                localTimes(row);
                long at = row.getLong("at");
                if (!row.has("token")) {
                    if (at > now) { next = Math.min(next, at); continue; }
                    if (at < now - 24 * 60 * MINUTE) { it.remove(); continue; }
                    row.put("token", UUID.randomUUID().toString());
                    if (!post(row, false)) row.put("deliveryPending", true);
                } else if (row.optBoolean("refreshVisibility") || row.optBoolean("deliveryPending")) {
                    if (post(row, row.optBoolean("refreshVisibility"))) {
                        row.remove("refreshVisibility");
                        row.remove("deliveryPending");
                    }
                }
                active.put(new JSONObject().put("key", row.getString("key")).put("token", row.getString("token"))
                    .put("command", row.opt("command")));
            }
            // Android can notify us about exact alarm access before the first launch.
            if (!owner.isEmpty() || store.contains("rows"))
                store.edit().putString("rows", rows.toString()).apply();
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
                row.put("at", System.currentTimeMillis() + minutes * MINUTE).put("snoozed", true);
            } else return;
            cancel(row);
            row.remove("token");
            row.remove("command");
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
        try { return android.graphics.Color.parseColor(row.optString("priorityColor", "#ffdb44")); }
        catch (IllegalArgumentException ignored) { return 0xffffdb44; }
    }

    private boolean post(JSONObject row, boolean replace) {
        if (!ReminderReceiver.permitted(context)) return false;
        String token = row.optString("token"), name = row.optString("name"), when = time(row);
        var channel = channel(context);
        if (channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return false;
        var finish = new Notification.Action.Builder(null, "Завершить", open(token, "finish"));
        if (Build.VERSION.SDK_INT >= 31) finish.setAuthenticationRequired(true);
        String summary = when + " · " + row.optString("sphere");
        String detail = summary + "\nПриоритет · " + row.optString("priority");
        if (!row.optString("project").isEmpty()) detail += "\n📁 " + row.optString("project");
        if (!row.optString("stage").isEmpty()) detail += "\nЭтап · " + row.optString("stage");
        if (!row.optString("description").isEmpty()) detail += "\n" + row.optString("description");
        var note = new Notification.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setColor(priorityColor(row))
            .setCategory(Notification.CATEGORY_REMINDER).setPriority(Notification.PRIORITY_HIGH)
            .setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE).setOnlyAlertOnce(true)
            .setContentTitle(name).setContentText(summary)
            .setStyle(new Notification.BigTextStyle().bigText(detail))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(open(token, "open")).setDeleteIntent(dismiss(token, 0))
            .addAction(new Notification.Action.Builder(null, "Отсрочка 15 мин", dismiss(token, 15)).build())
            .addAction(new Notification.Action.Builder(null, "Завтра", dismiss(token, 1440)).build())
            .addAction(new Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(context, R.drawable.focus_rocket), "Фокус", open(token, "focus")).build())
            .addAction(finish.build());
        String visibility = row.optString("visibility", "full");
        // The user explicitly chose full text; Android still applies its lock-screen policy.
        if ("full".equals(visibility)) note.setVisibility(Notification.VISIBILITY_PUBLIC);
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
