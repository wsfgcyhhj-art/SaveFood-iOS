package kg.savefood.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int CAMERA_PERMISSION_REQUEST_CODE = 1001;
    private static final String ALLOWED_DEEP_LINK_HOST = "82.27.77.11.sslip.io";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.CAMERA },
                CAMERA_PERMISSION_REQUEST_CODE
            );
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleDeepLinkIntent(intent);
    }

    private void handleDeepLinkIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }
        Uri data = intent.getData();
        if (
            data == null ||
            !"https".equalsIgnoreCase(data.getScheme()) ||
            !ALLOWED_DEEP_LINK_HOST.equalsIgnoreCase(data.getHost())
        ) {
            return;
        }
        if (getBridge() != null && getBridge().getWebView() != null) {
            final String targetUrl = data.toString();
            final WebView webView = getBridge().getWebView();
            webView.post(() -> webView.loadUrl(targetUrl));
        }
    }
}
