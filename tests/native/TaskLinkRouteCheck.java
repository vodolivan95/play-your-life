package life.playyourlife.android;

/** Run with javac/java in the Android build job; no Android runtime or credentials required. */
public final class TaskLinkRouteCheck {
    private static void expect(String uri, String expected) {
        if (!java.util.Objects.equals(expected, TaskLinkRoute.fromViewData(uri))) {
            throw new AssertionError("Unexpected task route for " + uri);
        }
    }

    public static void main(String[] args) {
        expect("pyl-task://task/open/00000000-0000-4000-8000-000000000001",
            "#/tasks/00000000-0000-4000-8000-000000000001");
        expect("pyl-task://task/open/Exact.Task_1~", "#/tasks/Exact.Task_1~");
        expect("pyl-task://task/open/" + "a".repeat(128), "#/tasks/" + "a".repeat(128));
        for (String invalid : new String[]{null, "https://task/open/id", "pyl-task://other/open/id",
                "pyl-task://task/open/", "pyl-task://task/open/%49d", "pyl-task://task/open/id%2Fmore",
                "pyl-task://task/open/id?account=someone", "pyl-task://task/open/id#x",
                "pyl-task://task/open/id/another", "pyl-task://task/open/id\n", "pyl-task://task/open/id%0A",
                "pyl-task://task:8080/open/id", "pyl-task://who@task/open/id",
                "pyl-task://task/open/" + "a".repeat(129)}) expect(invalid, null);
    }
}
