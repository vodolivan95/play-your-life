package life.playyourlife.android;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import java.time.Duration;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import org.json.JSONObject;

/** Quiet, private status card; does not schedule an alarm or use the overlay. */
final class TaskShade {
    static final String CHANNEL = "pyl-task-shade";
    static final int ID = 454;
    private static String lastPayload;

    static void clear(Context context) {
        context.getSystemService(NotificationManager.class).cancel(ID);
        lastPayload = null;
    }

    static void update(Context context, JSONObject data) {
        var now = ZonedDateTime.now();
        if (!now.toLocalDate().toString().equals(data.optString("day"))) return;
        var lines = data.optJSONArray("lines");
        int today = data.optInt("today"), overdue = data.optInt("overdue");
        if (lines == null || lines.length() == 0 || (today <= 0 && overdue <= 0)) {
            clear(context);
            return;
        }
        if (!ReminderReceiver.permitted(context) || data.toString().equals(lastPayload)) return;
        var manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Сводка задач", NotificationManager.IMPORTANCE_LOW));
        var channel = manager.getNotificationChannel(CHANNEL);
        if (channel == null || channel.getImportance() == NotificationManager.IMPORTANCE_NONE) return;
        String title = now.format(DateTimeFormatter.ofPattern("EEE, d MMM", Locale.forLanguageTag("ru")));
        String counts = Math.max(0, today) + " сегодня, " + Math.max(0, overdue) + " просрочено";
        var open = PendingIntent.getActivity(context, ID, new Intent(context, MainActivity.class)
            .setData(Uri.parse("pyl-reminder://open/task-shade"))
            .putExtra(ReminderReceiver.ROUTE, "#open=tasks"),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        var expanded = new Notification.InboxStyle().setBigContentTitle(title).setSummaryText(counts);
        for (int i = 0; i < Math.min(6, lines.length()); i++) {
            String line = lines.optString(i);
            if (!line.trim().isEmpty()) expanded.addLine(line);
        }
        long untilTomorrow = Duration.between(now, now.toLocalDate().plusDays(1).atStartOfDay(now.getZone())).toMillis();
        var note = new Notification.Builder(context, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(title).setContentText(counts).setStyle(expanded)
            .setContentIntent(open).setCategory(Notification.CATEGORY_STATUS)
            .setVisibility(Notification.VISIBILITY_SECRET)
            .setOnlyAlertOnce(true).setShowWhen(false).setTimeoutAfter(Math.max(1, untilTomorrow))
            .addAction(new Notification.Action.Builder(null, "Мои задачи", open).build());
        manager.notify(ID, note.build());
        lastPayload = data.toString();
    }

    private TaskShade() {}
}
