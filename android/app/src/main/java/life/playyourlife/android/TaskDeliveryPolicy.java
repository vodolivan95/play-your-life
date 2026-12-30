package life.playyourlife.android;

import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;

/** Pure, clock-injected delivery decisions; Android owns final notification presentation. */
final class TaskDeliveryPolicy {
    static final long MINUTE = 60000L;
    static final long MAX_AGE = 24 * 60 * MINUTE;
    static final int MAX_REPEATS = 3;

    static long retryDelay(int attempt) {
        return Math.min(30 * MINUTE, 30000L * (1L << Math.min(6, Math.max(0, attempt - 1))));
    }

    static long quietUntil(long now, boolean enabled, String from, String to, ZoneId zone) {
        if (!enabled) return now;
        try {
            var start = LocalTime.parse(from);
            var end = LocalTime.parse(to);
            if (start.equals(end)) return now;
            var local = Instant.ofEpochMilli(now).atZone(zone);
            var time = local.toLocalTime();
            boolean overnight = start.isAfter(end);
            boolean quiet = overnight ? !time.isBefore(start) || time.isBefore(end)
                : !time.isBefore(start) && time.isBefore(end);
            if (!quiet) return now;
            var day = local.toLocalDate();
            if (overnight && !time.isBefore(start)) day = day.plusDays(1);
            // During an autumn overlap the local end can occur twice. Choose
            // the first occurrence still in the future, not the earlier offset
            // unconditionally. For a spring gap, atZone shifts to the valid time.
            var target = day.atTime(end);
            var offsets = zone.getRules().getValidOffsets(target);
            long until = Long.MAX_VALUE;
            for (var offset : offsets) {
                long candidate = target.toInstant(offset).toEpochMilli();
                if (candidate > now) until = Math.min(until, candidate);
            }
            if (until == Long.MAX_VALUE) until = target.atZone(zone).toInstant().toEpochMilli();
            return Math.max(now, until);
        } catch (DateTimeParseException | NullPointerException ignored) { return now; }
    }

    static boolean expired(long now, long originalTime, int hours, boolean intentionallyDeferred) {
        return !intentionallyDeferred && now - originalTime > Math.min(24, Math.max(0, hours)) * 60L * MINUTE;
    }

    static boolean expireFailedDelivery(long now, long originalTime, int hours, boolean deferred, boolean previouslyPosted) {
        return !previouslyPosted && expired(now, originalTime, hours, deferred);
    }

    static long rescheduleRepeat(long lastPosted, long now, int minutes, int count) {
        long at = nextRepeat(lastPosted, true, minutes, count);
        return at == Long.MAX_VALUE ? at : Math.max(now, at);
    }

    static long nextRepeat(long now, boolean enabled, int minutes, int count) {
        if (!enabled || count >= MAX_REPEATS) return Long.MAX_VALUE;
        return now + Math.min(1440, Math.max(1, minutes)) * MINUTE;
    }
}
