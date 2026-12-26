package life.playyourlife.android;

import java.util.regex.Pattern;

/** Only an exact canonical route; no extras, parameters, fragments or URL alias decoding. */
final class TaskLinkRoute {
    private static final Pattern PATH = Pattern.compile("pyl-task://task/open/([A-Za-z0-9][A-Za-z0-9._~-]{0,127})");

    private TaskLinkRoute() {}

    static String fromViewData(String data) {
        if (data == null || data.length() > 150) return null;
        var match = PATH.matcher(data);
        return match.matches() ? "#/tasks/" + match.group(1) : null;
    }
}
