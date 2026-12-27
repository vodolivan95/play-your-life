package life.playyourlife.android;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

// Только возврат из системного браузера. Проверка одноразового state выполняется в OneDriveLogin.
public final class OneDriveReturn extends Activity {
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        Uri data = getIntent().getData();
        if (Intent.ACTION_VIEW.equals(getIntent().getAction()) && OneDriveLogin.validReturn(data)) {
            startActivity(new Intent(this, MainActivity.class).setAction(OneDriveLogin.ACTION).setData(data)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        }
        finish();
    }
}
