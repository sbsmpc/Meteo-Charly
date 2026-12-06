package fr.meteoch.charly;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import java.util.Locale;

public class MainActivity extends Activity {
  private static final String HOST = "meteo-charly.local";
  private static final String ORIGIN = "https://" + HOST;
  private static final int REQ_LOCATION = 15;
  private static final int BAR_COLOR = 0xff0f4c4f;

  private static final int REQ_IMPORT = 16, REQ_EXPORT = 17;
  private static final int MAX_GPX = 10 * 1024 * 1024;
  private String pendingExport;
  private WebView web;
  private GeolocationPermissions.Callback pending;
  private String pendingOrigin;

  /** Pont JavaScript minimal : copier des coordonnées, ouvrir l'app de navigation. */
  public final class Bridge {
    @JavascriptInterface public void importGPX() {
      runOnUiThread(() -> {
        try {
          Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
          startActivityForResult(i, REQ_IMPORT);
        } catch (Exception e) { notice("Impossible d’ouvrir le sélecteur de fichiers."); }
      });
    }
    @JavascriptInterface public void exportGPX(String xml) {
      runOnUiThread(() -> {
        if (xml == null || xml.getBytes(StandardCharsets.UTF_8).length > MAX_GPX) { notice("Fichier GPX trop volumineux."); return; }
        pendingExport = xml;
        try {
          Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/gpx+xml").putExtra(Intent.EXTRA_TITLE, "Meteo-Charly-spots.gpx");
          startActivityForResult(i, REQ_EXPORT);
        } catch (Exception e) { pendingExport = null; notice("Impossible d’ouvrir le sélecteur de fichiers."); }
      });
    }
    @JavascriptInterface public boolean copy(String value) {
      if (value == null || value.length() > 60 || !value.matches("-?[0-9]{1,3}(\\.[0-9]{1,8})?, -?[0-9]{1,3}(\\.[0-9]{1,8})?")) return false;
      runOnUiThread(() -> {
        ClipboardManager cb = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (cb != null) cb.setPrimaryClip(ClipData.newPlainText("Coordonnées GPS", value));
      });
      return true;
    }

    @JavascriptInterface public void navigate(double lat, double lon, String label) {
      if (Double.isNaN(lat) || Double.isNaN(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return;
      String name = label == null ? "" : label.replaceAll("[\\p{Cntrl}()]", " ").trim();
      if (name.length() > 80) name = name.substring(0, 80);
      String ll = String.format(Locale.US, "%.6f,%.6f", lat, lon);
      final Uri geo = Uri.parse("geo:" + ll + "?q=" + ll + (name.isEmpty() ? "" : "(" + Uri.encode(name) + ")"));
      final Uri fallback = Uri.parse("https://www.google.com/maps/dir/?api=1&destination=" + ll);
      runOnUiThread(() -> {
        try { startActivity(new Intent(Intent.ACTION_VIEW, geo)); }
        catch (ActivityNotFoundException e) {
          try { startActivity(new Intent(Intent.ACTION_VIEW, fallback)); } catch (Exception ignored) { }
        }
      });
    }
  }

  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().setStatusBarColor(BAR_COLOR);
    getWindow().setNavigationBarColor(0xffffffff);
    getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);

    web = new WebView(this);
    web.setBackgroundColor(0xffdfeae8);
    FrameLayout root = new FrameLayout(this);
    root.setFitsSystemWindows(true);
    root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setGeolocationEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setTextZoom(100); // la taille de police système ne doit pas casser la mise en page
    web.addJavascriptInterface(new Bridge(), "CharlyBridge");

    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return null;
        String p = u.getPath();
        if (p == null || p.equals("/")) p = "/index.html";
        if (p.contains("..")) return notFound();
        String mime = p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css"
          : p.endsWith(".png") ? "image/png" : p.endsWith(".svg") ? "image/svg+xml"
          : p.endsWith(".json") ? "application/json" : "text/html";
        try { return new WebResourceResponse(mime, "UTF-8", getAssets().open(p.substring(1))); }
        catch (Exception e) { return notFound(); }
      }

      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        String scheme = u.getScheme();
        if ("https".equals(scheme) && HOST.equals(u.getHost())) return false;
        if ("https".equals(scheme) || "geo".equals(scheme)) {
          try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
        }
        return true;
      }
    });

    web.setWebChromeClient(new WebChromeClient() {
      @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
        if (origin == null || !origin.startsWith(ORIGIN)) { cb.invoke(origin, false, false); return; }
        if (hasLocation()) { cb.invoke(origin, true, false); return; }
        pending = cb; pendingOrigin = origin;
        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
      }
    });

    web.loadUrl(ORIGIN + "/index.html");
  }

  private void callback(String name, String value) {
    runOnUiThread(() -> {
      if (web != null) web.evaluateJavascript("window." + name + "&&window." + name + "(" + JSONObject.quote(value) + ")", null);
    });
  }
  private void notice(String text) { callback("charlyGPXNotice", text); }
  @Override protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request != REQ_IMPORT && request != REQ_EXPORT) return;
    final String xml = pendingExport;
    if (request == REQ_EXPORT) pendingExport = null;
    if (result != RESULT_OK || data == null || data.getData() == null) return;
    final Uri uri = data.getData();
    new Thread(() -> {
      try {
        if (request == REQ_IMPORT) {
          try (InputStream in = getContentResolver().openInputStream(uri); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            if (in == null) throw new java.io.IOException();
            byte[] buf = new byte[8192]; int n;
            while ((n = in.read(buf)) != -1) {
              if (out.size() + n > MAX_GPX) { notice("Fichier GPX trop volumineux (10 Mo maximum)."); return; }
              out.write(buf, 0, n);
            }
            callback("charlyImportGPX", new String(out.toByteArray(), StandardCharsets.UTF_8));
          }
        } else {
          if (xml == null) { notice("Export interrompu, réessayez."); return; }
          try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new java.io.IOException();
            out.write(xml.getBytes(StandardCharsets.UTF_8));
          }
          notice("Export GPX terminé.");
        }
      } catch (Exception e) { notice("Erreur de lecture ou d’écriture du fichier GPX."); }
    }).start();
  }

  private static WebResourceResponse notFound() {
    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
  }

  private boolean hasLocation() {
    return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
      || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
  }

  @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
    super.onRequestPermissionsResult(request, permissions, results);
    if (request == REQ_LOCATION && pending != null) {
      boolean allowed = false;
      for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) allowed = true;
      pending.invoke(pendingOrigin, allowed, false);
      pending = null; pendingOrigin = null;
    }
  }

  /** Retour : ferme d'abord la fiche, la recherche ou la fenêtre « À propos », puis quitte. */
  @Override public void onBackPressed() {
    if (web == null) { super.onBackPressed(); return; }
    web.evaluateJavascript("(window.charlyBack&&window.charlyBack())===true", v -> {
      if (!"true".equals(v)) super.onBackPressed();
    });
  }

  @Override protected void onPause() {
    if (web != null) web.onPause();
    super.onPause();
  }

  @Override protected void onResume() {
    super.onResume();
    if (web != null) {
      web.onResume();
      web.evaluateJavascript("window.charlyResume&&window.charlyResume()", null);
    }
  }

  @Override protected void onDestroy() {
    if (web != null) { web.removeJavascriptInterface("CharlyBridge"); web.destroy(); web = null; }
    super.onDestroy();
  }
}
