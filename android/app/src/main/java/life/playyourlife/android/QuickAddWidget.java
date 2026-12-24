package life.playyourlife.android;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/** Small launcher widget that opens the task inbox with one tap. */
public final class QuickAddWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) {
            Intent open = new Intent(context, MainActivity.class)
                .setAction(Intent.ACTION_VIEW)
                .putExtra("pyl_widget_action", "quick-add")
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pending = PendingIntent.getActivity(context, id, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.quick_add_widget);
            views.setOnClickPendingIntent(R.id.quick_add_widget_button, pending);
            manager.updateAppWidget(id, views);
        }
    }
}
