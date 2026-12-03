package com.paperrockets.v22;

import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.WebSettings;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Native source-set isolated registration:
        // In debug builds, registers NativeDebugBridgePlugin and enables WebView debugging.
        // In release and benchmark builds, DebugRegistrar is a no-op that disables WebView debugging.
        DebugRegistrar.register(this);
        super.onCreate(savedInstanceState);

        // Owner 2026-10-22: the app always fills the whole screen, camera strip included.
        // Browser full screen could not do this (Chrome ignores the page width and the cutout there).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams params = getWindow().getAttributes();
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(params);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        hideSystemBars();

        // The page asks for a 757 px wide layout on phones (index.html); a WebView only honours that width with these on.
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        // Owner 2026-10-23: the phone's system text size (115% on the S25) grew only the text, not the boxes,
        // so tab names overlapped and labels broke mid-word. The page sets its own size instead.
        settings.setTextZoom(100);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Bars come back after the app was left or a swipe showed them; hide them again.
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.hide(WindowInsetsCompat.Type.systemBars());
        // A swipe from the edge shows the bars for a moment, then they hide again.
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
