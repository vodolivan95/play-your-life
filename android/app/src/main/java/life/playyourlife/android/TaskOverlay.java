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
import android.widget.ScrollView;
import org.json.JSONObject;

/** Optional, transient window. A private notification remains available after timeout. */
final class TaskOverlay {
    private static TaskOverlay showing;
    private final Context context;
    private final WindowManager manager;
    private final LinearLayout window;
    private final LinearLayout card;
    private final LinearLayout choices;
    private final String token;
    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { hide(); }
    };

    static void show(Context c, String token, String time, JSONObject row) {
        if (showing != null || !c.getSystemService(PowerManager.class).isInteractive()
                || c.getSystemService(KeyguardManager.class).isKeyguardLocked()) return;
        var overlay = new TaskOverlay(c, token, time, row);
        var params = new WindowManager.LayoutParams(
            Math.min(overlay.dp(440), c.getResources().getDisplayMetrics().widthPixels - overlay.dp(24)),
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_SECURE,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        params.y = overlay.dp(12);
        params.setTitle("PLAY YOUR LIFE");
        try {
            overlay.manager.addView(overlay.window, params);
        } catch (WindowManager.BadTokenException | SecurityException | WindowManager.InvalidDisplayException ignored) {
            return; // Permission revoked or display removed.
        }
        showing = overlay;
        var filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(overlay.screen, filter, Context.RECEIVER_NOT_EXPORTED);
        else c.registerReceiver(overlay.screen, filter);
        overlay.window.postDelayed(() -> { if (showing == overlay) hide(); }, 60000);
    }

    static void remove(String token) {
        if (showing != null && showing.token.equals(token)) hide();
    }

    static void hide() {
        var old = showing;
        if (old == null) return;
        showing = null;
        old.context.unregisterReceiver(old.screen);
        try { old.manager.removeView(old.window); } catch (IllegalArgumentException ignored) { }
    }

    private TaskOverlay(Context c, String token, String time, JSONObject row) {
        context = c;
        this.token = token;
        manager = context.getSystemService(WindowManager.class);
        window = new LinearLayout(c);
        window.setOrientation(LinearLayout.VERTICAL);
        var scroll = new ScrollView(c);
        card = new LinearLayout(c);
        scroll.addView(card, -1, -2);
        card.setOrientation(LinearLayout.VERTICAL);
        window.setBackground(surface(0xff142b4b, 0xff09182f, 0xffffda7c, 24));
        window.setPadding(dp(10), dp(4), dp(10), dp(12));
        var header = new LinearLayout(c);
        header.setGravity(Gravity.CENTER_VERTICAL);
        var date = label("  🔔  " + time + "   ✎", 15, 0xffffda7c);
        date.setMinHeight(dp(44));
        date.setGravity(Gravity.CENTER_VERTICAL);
        date.setContentDescription("Изменить время задачи · " + time);
        date.setOnClickListener(v -> open("plan"));
        header.addView(date, new LinearLayout.LayoutParams(0, -2, 1));
        var close = label("×", 27, 0xffa4b9d1);
        close.setGravity(Gravity.CENTER);
        close.setContentDescription("Закрыть напоминание");
        close.setOnClickListener(v -> resolve(0));
        header.addView(close, dp(46), dp(46));
        window.addView(header);
        window.addView(scroll, new LinearLayout.LayoutParams(-1, -2, 1));
        var title = label(row.optString("name"), 24, Color.WHITE);
        title.setPadding(dp(9), 0, dp(9), dp(6));
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setOnClickListener(v -> open("open"));
        card.addView(title);
        if (!row.optString("description").isEmpty()) {
            var notes = label(row.optString("description"), 15, 0xffc6d5ec);
            notes.setMaxLines(5);
            notes.setTypeface(Typeface.DEFAULT);
            notes.setPadding(dp(9), 0, dp(9), dp(8));
            card.addView(notes);
            var expand = label("Развернуть", 14, 0xffffda7c);
            expand.setPadding(dp(9), 0, dp(9), 0);
            expand.setGravity(Gravity.CENTER_VERTICAL);
            expand.setMinHeight(dp(44));
            expand.setVisibility(View.GONE);
            card.addView(expand);
            notes.addOnLayoutChangeListener((view, left, top, right, bottom, oldL, oldT, oldR, oldB) -> {
                var layout = notes.getLayout();
                if (layout == null || layout.getLineCount() == 0) return;
                boolean more = notes.getMaxLines() != 5 || layout.getEllipsisCount(layout.getLineCount() - 1) > 0;
                expand.setVisibility(more ? View.VISIBLE : View.GONE);
            });
            expand.setOnClickListener(v -> {
                boolean more = notes.getMaxLines() == 5;
                notes.setMaxLines(more ? Integer.MAX_VALUE : 5);
                notes.setEllipsize(more ? null : TextUtils.TruncateAt.END);
                expand.setText(more ? "Свернуть" : "Развернуть");
                scroll.scrollTo(0, 0);
            });
        }
        var tags = tagRow();
        String icon = row.optString("sphereIcon");
        tag(tags, "💼".equals(icon) ? R.drawable.alarm_case : 0, icon, "Сфера", row.optString("sphere"), 0xff6cc4ff);
        tag(tags, R.drawable.alarm_flag, "", "Приоритет", row.optString("priority"), TaskScheduler.priorityColor(row));
        if (!row.optString("project").isEmpty()) {
            var links = tagRow();
            tag(links, R.drawable.alarm_folder, "", "Проект", row.optString("project"), 0xff6cc4ff);
            if (!row.optString("stage").isEmpty()) {
                tag(links, R.drawable.alarm_layers, "", "Этап", row.optString("stage"), 0xffb5a2ff);
            }
        }
        card.setPadding(0, 0, 0, dp(14));
        choices = new LinearLayout(c);
        window.addView(choices);
        actions();
    }

    private LinearLayout tagRow() {
        var row = new LinearLayout(context);
        row.setPadding(0, dp(6), 0, 0);
        card.addView(row, -1, -2);
        return row;
    }

    private void tag(LinearLayout tags, int image, String icon, String caption, String value, int accent) {
        var chip = new LinearLayout(context);
        chip.setPadding(dp(6), dp(7), dp(6), dp(7));
        chip.setGravity(Gravity.CENTER_VERTICAL);
        int top = Color.rgb(9 + Color.red(accent) / 4, 24 + Color.green(accent) / 4, 48 + Color.blue(accent) / 4);
        chip.setBackground(surface(top, 0xff0a1934, accent, 14));
        View symbol;
        if (image == 0) symbol = label(icon, 19, accent);
        else {
            var art = new ImageView(context);
            art.setImageResource(image);
            if (image == R.drawable.alarm_flag) art.setColorFilter(accent);
            symbol = art;
        }
        symbol.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        symbol.setPadding(0, 0, dp(4), 0);
        chip.addView(symbol, dp(27), -2);
        var lines = new LinearLayout(context);
        lines.setOrientation(LinearLayout.VERTICAL);
        lines.addView(label(caption, 11, accent));
        var name = label(value, 13, Color.WHITE);
        name.setMaxLines(Integer.MAX_VALUE);
        lines.addView(name);
        chip.addView(lines, new LinearLayout.LayoutParams(0, -2, 1));
        var lp = new LinearLayout.LayoutParams(0, -1, 1);
        if (tags.getChildCount() != 0) lp.setMarginStart(dp(6));
        tags.addView(chip, lp);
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
