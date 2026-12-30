package life.playyourlife.android;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;

public final class ReminderReceiver extends BroadcastReceiver {
    private static final String CHANNEL = "pyl-reminders";
    private static final String SNOOZE = "pyl-reminder-snooze";
    private static final String SHOW = "pyl-reminder-show";
    static final String ROUTE = "pyl-reminder-route";

    static boolean permitted(Context context) {
        return (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
            && context.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    static boolean validRoute(String route) {
        return route != null && (route.isEmpty() || route.matches("#open=[a-z0-9-]{1,60}|#/tasks/[a-zA-Z0-9_.%~-]{1,300}|#our/chat"));
    }

    static void send(Context context, String title, String text, String route, String tag) {
        if (!permitted(context) || !validRoute(route) || title.trim().isEmpty()) return;
        post(context, new Intent().putExtra("title", title).putExtra("text", text).putExtra(ROUTE, route)
            .putExtra("tag", tag.trim().isEmpty() ? title : tag));
    }

    private static PendingIntent broadcast(Context context, String action, Intent details) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, ReminderReceiver.class)
            .setAction(action)
            .setData(new Uri.Builder().scheme("pyl-reminder").authority("notification")
                .appendPath(details.getStringExtra("tag")).build())
            .putExtras(details), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void post(Context context, Intent details) {
        if (!permitted(context)) return;
        String tag = details.getStringExtra("tag");
        String text = details.getStringExtra("text");
        String route = details.getStringExtra(ROUTE);
        var manager = context.getSystemService(NotificationManager.class);
        // Profile test uses the same channel as task alarms, not the legacy default channel.
        String channelId = "pyl-test-notification".equals(tag) ? TaskScheduler.channel(context).getId() : CHANNEL;
        if (TaskScheduler.CHANNEL.equals(channelId)) TaskScheduler.channel(context);
        else manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Напоминания Play Your Life", NotificationManager.IMPORTANCE_DEFAULT));
        var open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class)
            .setData(new Uri.Builder().scheme("pyl-reminder").authority("open").appendPath(tag).build())
            .putExtra(ROUTE, route), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        var note = new Notification.Builder(context, channelId)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle(details.getStringExtra("title"))
            .setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .addAction(new Notification.Action.Builder(null, "Открыть", open).build());
        if (!route.isEmpty()) note.addAction(new Notification.Action.Builder(null, "Напомнить через 15 минут",
            broadcast(context, SNOOZE, details)).build());
        manager.notify(tag, 1, note.build());
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (!validRoute(intent.getStringExtra(ROUTE))) return;
        if (SNOOZE.equals(intent.getAction())) {
            context.getSystemService(NotificationManager.class).cancel(intent.getStringExtra("tag"), 1);
            context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP,
                SystemClock.elapsedRealtime() + 15 * 60 * 1000, broadcast(context, SHOW, intent));
        } else if (SHOW.equals(intent.getAction())) post(context, intent);
    }
}
