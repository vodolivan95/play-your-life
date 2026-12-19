package life.playyourlife.android;

import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.PowerManager;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ImageView;
import android.widget.TextView;

/** Optional, transient window. A private notification remains available after timeout. */
final class TaskOverlay {
    private static TaskOverlay showing;
    private final Context context;
    private final WindowManager manager;
    private final LinearLayout card;
    private final LinearLayout choices;
    private final String token;
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { hide(); }
    };

    static void show(Context c, String token, String time, String name) {
        if (showing != null || !c.getSystemService(PowerManager.class).isInteractive()
                || c.getSystemService(KeyguardManager.class).isKeyguardLocked()) return;
        var overlay = new TaskOverlay(c, token, time, name);
        var params = new WindowManager.LayoutParams(
            Math.min(overlay.dp(440), c.getResources().getDisplayMetrics().widthPixels - overlay.dp(24)),
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_SECURE,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        params.y = overlay.dp(12);
        params.setTitle("PLAY YOUR LIFE");
        try {
            overlay.manager.addView(overlay.card, params);
        } catch (WindowManager.BadTokenException | SecurityException | WindowManager.InvalidDisplayException ignored) {
            return; // Permission revoked or display removed.
        }
        showing = overlay;
        var filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(overlay.screen, filter, Context.RECEIVER_NOT_EXPORTED);
        else c.registerReceiver(overlay.screen, filter);
        overlay.card.postDelayed(() -> { if (showing == overlay) hide(); }, 60000);
    }

    static void remove(String token) {
        if (showing != null && showing.token.equals(token)) hide();
    }

    static void hide() {
        var old = showing;
        if (old == null) return;
        showing = null;
        old.context.unregisterReceiver(old.screen);
        try { old.manager.removeView(old.card); } catch (IllegalArgumentException ignored) { }
    }

    private TaskOverlay(Context c, String token, String time, String name) {
        context = c;
        this.token = token;
        manager = context.getSystemService(WindowManager.class);
        card = new LinearLayout(c);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(surface(0xff142b4b, 0xff09182f, 0xffffda7c, 24));
        card.setPadding(dp(10), dp(4), dp(10), dp(12));
        var header = new LinearLayout(c);
        header.setGravity(Gravity.CENTER_VERTICAL);
        var date = label("  🔔  " + time, 15, 0xffffda7c);
        header.addView(date, new LinearLayout.LayoutParams(0, -2, 1));
        var close = label("×", 27, 0xffa4b9d1);
        close.setGravity(Gravity.CENTER);
        close.setContentDescription("Закрыть напоминание");
        close.setOnClickListener(v -> resolve(0));
        header.addView(close, dp(46), dp(46));
        card.addView(header);
        var title = label(name, 22, Color.WHITE);
        title.setPadding(dp(9), 0, dp(9), dp(6));
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setOnClickListener(v -> open("open"));
        card.addView(title);
        var list = label("Мои задачи", 14, 0xff98c9f8);
        list.setPadding(dp(9), 0, dp(9), dp(14));
        card.addView(list);
        choices = new LinearLayout(c);
        card.addView(choices);
        actions();
    }

    private void actions() {
        choices.removeAllViews();
        button("◷", "Отсрочка", false, v -> {
            choices.removeAllViews();
            button("←", "Назад", false, back -> actions());
            for (int delay : new int[]{5, 15, 30, 60}) {
                button(String.valueOf(delay), "мин", false, b -> resolve(delay));
            }
        });
        button(null, "Фокус", false, v -> open("focus"));
        button("✓", "Завершить", true, v -> open("finish"));
    }

    private void resolve(int delay) {
        new TaskScheduler(context).resolve(token, delay);
    }

    private void open(String command) {
        if (context.getSystemService(KeyguardManager.class).isKeyguardLocked()) { hide(); return; }
        context.startActivity(TaskScheduler.command(context, token, command));
    }

    private void button(String icon, String text, boolean gold, View.OnClickListener click) {
        var button = new LinearLayout(context);
        button.setOrientation(LinearLayout.VERTICAL);
        button.setGravity(Gravity.CENTER);
        button.setMinimumHeight(dp(88));
        button.setPadding(0,dp(5),0,dp(5));
        button.setBackground(gold ? surface(0xffffe38a, 0xffefb34d, 0xffffe698, 18)
            : surface(0xff284977, 0xff112442, 0xff5d8abf, 18));
        int ink = gold ? 0xff0a1c37 : Color.WHITE;
        if (icon == null) {
            var rocket = new ImageView(context);
            rocket.setImageResource(R.drawable.focus_rocket);
            button.addView(rocket, dp(48), dp(48));
        } else {
            var symbol = label(icon, 27, ink);
            symbol.setGravity(Gravity.CENTER);
            button.addView(symbol, -1, dp(48));
        }
        var caption = label(text, context.getResources().getConfiguration().screenWidthDp < 360 ? 12 : 14, ink);
        caption.setGravity(Gravity.CENTER);
        button.addView(caption);
        button.setContentDescription(text);
        button.setOnClickListener(click);
        var lp = new LinearLayout.LayoutParams(0, -1, 1);
        if (choices.getChildCount() > 0) lp.setMarginStart(dp(6));
        choices.addView(button, lp);
    }

    private int dp(int value) { return Math.round(context.getResources().getDisplayMetrics().density * value); }

    private TextView label(String text, int sp, int color) {
        var view = new TextView(context);
        view.setText(text);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setMaxLines(2);
        view.setEllipsize(TextUtils.TruncateAt.END);
        view.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        return view;
    }

    private GradientDrawable surface(int top, int bottom, int edge, int radius) {
        var d = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[]{top, bottom});
        d.setCornerRadius(dp(radius));
        d.setStroke(dp(1),edge);
        return d;
    }
}
