package fr.meteoch.charly;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.provider.MediaStore;
import android.util.Base64;
import android.net.Uri;
import android.os.Bundle;
import android.graphics.Insets;
import android.os.Build;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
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
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {
  private static final String HOST = "meteo-charly.local";
  private static final String ORIGIN = "https://" + HOST;
  private static final int REQ_LOCATION = 15;
  private static final String PREF_LOCATION_ASKED = "location-asked";
  private static final int BAR_COLOR = 0xff1678bb;

  private static final int REQ_IMPORT = 16, REQ_EXPORT = 17;
  private static final int MAX_GPX = 10 * 1024 * 1024;
  private static final int REQ_CAMERA = 19, REQ_GALLERY = 20, PHOTO_SIDE = 1600, PHOTO_QUALITY = 82;
  private int photoRoom;
  private String pendingExport;
  private WebView web;
  private FrameLayout root;
  private View statusBar; // API 30+ : fond de la barre d'état, dessiné par l'app (affichage bord à bord)
  private OnBackInvokedCallback backCallback;
  private GeolocationPermissions.Callback pending;
  private String pendingOrigin;
  private boolean paused;

  /** Pont JavaScript minimal : copier des coordonnées, ouvrir l'app de navigation. */
  public final class Bridge {
    @JavascriptInterface public void appearance(boolean dark) {
      runOnUiThread(() -> barColors(dark));
    }
    /** 3.5 : taille du texte choisie dans le menu (100, 115 ou 130 %). */
    @JavascriptInterface public void textZoom(int percent) {
      final int p = Math.max(100, Math.min(130, percent));
      runOnUiThread(() -> { if (web != null) web.getSettings().setTextZoom(p); });
    }
    // 3.6 : petit « tic » à chaque heure franchie sur le curseur horaire (réglage système des vibrations respecté).
    @JavascriptInterface public void haptic() {
      runOnUiThread(() -> { if (web != null) web.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK); });
    }
    @JavascriptInterface public void configureAlerts(String config, boolean request) {
      if (config == null || config.length() > 2000000) return;
      runOnUiThread(() -> {
        WeatherAlertJob.configure(MainActivity.this, config);
        if(request && android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
          requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 18);
      });
    }
    /** #189 : « Bouge demain ! » (Réglages) : config du soir, et demande d'autorisation des notifications. */
    @JavascriptInterface public void configureMoveHint(String config, boolean request) {
      if (config == null || config.length() > 200000) return;
      runOnUiThread(() -> {
        MoveHintJob.configure(MainActivity.this, config);
        if(request && android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)
          requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 19);
      });
    }
    /** #189 : notification « Bouge demain » touchée : { id, date } du spot, rendu une seule fois. */
    @JavascriptInterface public String takeMoveHint() {
      synchronized (MainActivity.this) { String p = moveHint; moveHint = null; return p == null ? "" : p; }
    }
    @JavascriptInterface public boolean notificationsAllowed() {
      return getSystemService(android.app.NotificationManager.class).areNotificationsEnabled();
    }
    /** 4.7 (#99) : état réel des alertes (notifications permises, dernière vérification, dernière alerte). */
    /** #81 : textes de Java dans la langue de l'appli (voir Texts). */
    @JavascriptInterface public void texts(String json) {
      if (json == null || json.length() > 100000) return;
      Texts.save(MainActivity.this, json);
      WeatherAlertJob.renameChannels(MainActivity.this);
    }
    @JavascriptInterface public String alertState() { return WeatherAlertJob.state(MainActivity.this); }
    /** Envoie une notification d'essai ; sans autorisation (Android 13+), la demande d'abord. */
    @JavascriptInterface public boolean testAlert() {
      if (WeatherAlertJob.test(MainActivity.this)) return true;
      runOnUiThread(() -> {
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
          requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 18);
      });
      return false;
    }
    /** Ouvre les réglages de notification de l'app (seul recours quand Android ne redemande plus). */
    @JavascriptInterface public void openNotificationSettings() {
      runOnUiThread(() -> {
        try {
          startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, getPackageName()));
        } catch (ActivityNotFoundException ignored) { }
      });
    }
    /** Lieu confié par une notification touchée (JSON), rendu une seule fois. */
    @JavascriptInterface public String takeAlertSpot() {
      synchronized (MainActivity.this) { String p = alertPlace; alertPlace = null; return p == null ? "" : p; }
    }
    @JavascriptInterface public void importGPX() {
      runOnUiThread(() -> {
        try {
          Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
          startActivityForResult(i, REQ_IMPORT);
        } catch (Exception e) { notice(Texts.get(MainActivity.this, "files.pickerFailed", "Impossible d’ouvrir le sélecteur de fichiers.")); }
      });
    }
    @JavascriptInterface public void exportGPX(String xml) {
      runOnUiThread(() -> {
        if (xml == null || xml.getBytes(StandardCharsets.UTF_8).length > MAX_GPX) { notice(Texts.get(MainActivity.this, "gpx.tooBig", "Fichier GPX trop volumineux.")); return; }
        pendingExport = xml;
        try {
          Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/gpx+xml").putExtra(Intent.EXTRA_TITLE, "Meteo-Charly-spots.gpx");
          startActivityForResult(i, REQ_EXPORT);
        } catch (Exception e) { pendingExport = null; notice(Texts.get(MainActivity.this, "files.pickerFailed", "Impossible d’ouvrir le sélecteur de fichiers.")); }
      });
    }
    /** #35, #36 : partage d'un spot ou d'une liste (WhatsApp, Signal, SMS…) par la feuille de partage d'Android. */
    @JavascriptInterface public void share(String title, String text) {
      if (text == null || text.isEmpty() || text.length() > 30000) return; // #36 : une liste tient en 30 000 caractères
      final String subject = title == null ? "" : title.length() > 120 ? title.substring(0, 120) : title;
      runOnUiThread(() -> {
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
          .putExtra(Intent.EXTRA_TEXT, text).putExtra(Intent.EXTRA_SUBJECT, subject);
        try { startActivity(Intent.createChooser(send, Texts.get(MainActivity.this, "share.chooser", "Partager « {title} »", "title", subject))); }
        catch (Exception e) { notice(Texts.get(MainActivity.this, "share.none", "Aucune application pour partager.")); }
      });
    }
    /** #34 : photo d'un spot, prise à l'appareil photo ou choisie dans la galerie (sans permission). */
    @JavascriptInterface public void pickPhotos(String source, int max) {
      final int room = Math.max(1, Math.min(6, max));
      runOnUiThread(() -> {
        photoRoom = room;
        try {
          if ("camera".equals(source)) {
            Uri out = CameraProvider.uri(MainActivity.this);
            CameraProvider.file(MainActivity.this).delete();
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, out)
              .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("", out));
            startActivityForResult(i, REQ_CAMERA);
          } else if (Build.VERSION.SDK_INT >= 33) {
            Intent i = new Intent(MediaStore.ACTION_PICK_IMAGES); // sélecteur de photos d'Android 13+
            if (room > 1) i.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, room);
            startActivityForResult(i, REQ_GALLERY);
          } else {
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
              .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, room > 1);
            startActivityForResult(Intent.createChooser(i, Texts.get(MainActivity.this, "photos.choose", "Choisir des photos")), REQ_GALLERY);
          }
        } catch (Exception e) {
          photoNotice("camera".equals(source) ? Texts.get(MainActivity.this, "photos.noCamera", "Aucune application d’appareil photo.") : Texts.get(MainActivity.this, "photos.noGallery", "Impossible d’ouvrir la galerie."));
        }
      });
    }
    @JavascriptInterface public boolean copy(String value) {
      if (value == null || value.length() > 60 || !value.matches("-?[0-9]{1,3}(\\.[0-9]{1,8})?, -?[0-9]{1,3}(\\.[0-9]{1,8})?")) return false;
      runOnUiThread(() -> {
        ClipboardManager cb = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        if (cb != null) cb.setPrimaryClip(ClipData.newPlainText(Texts.get(MainActivity.this, "clip.coords", "Coordonnées GPS"), value));
      });
      return true;
    }

    /** 4.2 (#51) : granted, prompt (jamais demandée), denied (Android peut redemander) ou blocked (refusée deux
     *  fois : seuls les réglages de l'app peuvent la rendre). */
    @JavascriptInterface public String locationState() {
      if (hasLocation()) return "granted";
      if (!getPreferences(MODE_PRIVATE).getBoolean(PREF_LOCATION_ASKED, false)) return "prompt";
      return shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION) ? "denied" : "blocked";
    }

    /** 4.2 (#51) : ouvre la page « Infos sur l'appli » d'Android, où se trouvent les autorisations. */
    @JavascriptInterface public void openAppSettings() {
      runOnUiThread(() -> {
        try {
          startActivity(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", getPackageName(), null)));
        } catch (ActivityNotFoundException ignored) { }
      });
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

  private String alertPlace;
  private String moveHint;
  private void readAlertPlace(Intent i) {
    String p = i == null ? null : i.getStringExtra(WeatherAlertJob.EXTRA_PLACE);
    if (p != null && p.length() < 2000) synchronized (this) { alertPlace = p; }
    String m = i == null ? null : i.getStringExtra(MoveHintJob.EXTRA);
    if (m != null && m.length() < 2000) synchronized (this) { moveHint = m; }
  }
  /** 4.7 (#99) : notification touchée alors que l'app tourne déjà ; charlyResume (onResume) la lit ensuite. */
  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    setIntent(i);
    readAlertPlace(i);
  }

  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    readAlertPlace(getIntent());
    web = new WebView(this);
    web.setBackgroundColor(0xffe2edf5);
    root = new FrameLayout(this);
    statusBar = new View(this);
    root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    root.addView(statusBar, new FrameLayout.LayoutParams(-1, 0, Gravity.TOP));
    if (Build.VERSION.SDK_INT >= 30) edgeToEdge();
    else root.setFitsSystemWindows(true); // Android 8 à 10 : barres colorées par la fenêtre, comme avant
    barColors(false);
    setContentView(root);
    if (Build.VERSION.SDK_INT >= 33) predictiveBack();

    WebSettings s = web.getSettings();
    String version = "";
    try { version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception ignored) { }
    s.setUserAgentString(s.getUserAgentString() + " MeteoCharly/" + version);
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setCacheMode(WebSettings.LOAD_DEFAULT);
    s.setGeolocationEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setTextZoom(100); // la taille de police système ne doit pas casser la mise en page ; réglable dans le menu (3.5)
    web.addJavascriptInterface(new Bridge(), "CharlyBridge");

    web.setWebViewClient(new WebViewClient() {
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) return null;
        String p = u.getPath();
        if (p == null || p.equals("/")) p = "/index.html";
        if (p.contains("..")) return notFound();
        // Audit 5.0 : les photos de l'aide (.jpg) partaient en text/html, et tout fichier en UTF-8, même binaire.
        String mime = p.endsWith(".js") ? "application/javascript" : p.endsWith(".css") ? "text/css"
          : p.endsWith(".png") ? "image/png" : p.endsWith(".svg") ? "image/svg+xml"
          : p.endsWith(".jpg") || p.endsWith(".jpeg") ? "image/jpeg" : p.endsWith(".webp") ? "image/webp"
          : p.endsWith(".json") ? "application/json" : p.endsWith(".txt") ? "text/plain" : "text/html";
        boolean text = mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json") || mime.endsWith("svg+xml");
        try { return new WebResourceResponse(mime, text ? "UTF-8" : null, getAssets().open(p.substring(1))); }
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
        // Audit 5.0 : l'origine exacte (« https://meteo-charly.local.autre » commençait aussi par ORIGIN).
        if (origin == null || !(origin.equals(ORIGIN) || origin.startsWith(ORIGIN + "/"))) { cb.invoke(origin, false, false); return; }
        if (hasLocation()) { cb.invoke(origin, true, false); return; }
        pending = cb; pendingOrigin = origin;
        requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, REQ_LOCATION);
      }
    });

    web.loadUrl(ORIGIN + "/index.html");
  }

  /** API 36 (#17) : l'affichage bord à bord est imposé (Android 15+). La page reste sous les barres système :
   *  marges égales aux barres (et au clavier, adjustResize n'agissant plus), fond de barre d'état dessiné ici.
   *  Appliqué dès Android 11 pour un rendu identique partout. */
  private void edgeToEdge() {
    getWindow().setDecorFitsSystemWindows(false);
    if (Build.VERSION.SDK_INT < 35) {
      getWindow().setStatusBarColor(0);
      getWindow().setNavigationBarColor(0);
    }
    getWindow().setStatusBarContrastEnforced(false);
    getWindow().setNavigationBarContrastEnforced(false);
    root.setOnApplyWindowInsetsListener((v, insets) -> {
      Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
      Insets ime = insets.getInsets(WindowInsets.Type.ime());
      FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) web.getLayoutParams();
      lp.setMargins(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
      web.setLayoutParams(lp);
      FrameLayout.LayoutParams top = (FrameLayout.LayoutParams) statusBar.getLayoutParams();
      top.height = bars.top;
      statusBar.setLayoutParams(top);
      return WindowInsets.CONSUMED;
    });
  }

  /** Couleurs des barres : bleu Charly (ou nuit) en haut, blanc (ou nuit) en bas, icônes lisibles. */
  private void barColors(boolean dark) {
    int status = dark ? 0xff102239 : BAR_COLOR, nav = dark ? 0xff142b46 : 0xffffffff;
    if (Build.VERSION.SDK_INT >= 30) {
      statusBar.setBackgroundColor(status);
      root.setBackgroundColor(nav); // visible sous la barre de navigation et sur les côtés
      WindowInsetsController c = getWindow().getInsetsController();
      if (c != null) c.setSystemBarsAppearance(dark ? 0 : WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
    } else {
      getWindow().setStatusBarColor(status);
      getWindow().setNavigationBarColor(nav);
      getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
    }
  }

  /** API 36 (#17) : retour prédictif. onBackPressed() n'est plus appelé ; la page décide toujours en premier
   *  (fermer une fiche, réduire un panneau…), sinon l'app passe en arrière-plan comme le ferait Android. */
  private void predictiveBack() {
    backCallback = () -> {
      if (web == null) { leave(); return; }
      web.evaluateJavascript("(window.charlyBack&&window.charlyBack())===true", v -> { if (!"true".equals(v)) leave(); });
    };
    getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
  }
  private void leave() {
    if (Build.VERSION.SDK_INT >= 31) moveTaskToBack(true); // activité racine : Android 12+ ne la ferme pas
    else finish();
  }

  private void callback(String name, String value) {
    runOnUiThread(() -> {
      if (web != null) web.evaluateJavascript("window." + name + "&&window." + name + "(" + JSONObject.quote(value) + ")", null);
    });
  }
  private void notice(String text) { callback("charlyGPXNotice", text); }
  @Override protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request == REQ_CAMERA || request == REQ_GALLERY) { photoResult(request, result, data); return; }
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
              if (out.size() + n > MAX_GPX) { notice(Texts.get(MainActivity.this, "gpx.tooBigMax", "Fichier GPX trop volumineux (10 Mo maximum).")); return; }
              out.write(buf, 0, n);
            }
            callback("charlyImportGPX", new String(out.toByteArray(), StandardCharsets.UTF_8));
          }
        } else {
          if (xml == null) { notice(Texts.get(MainActivity.this, "gpx.interrupted", "Export interrompu, réessayez.")); return; }
          try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new java.io.IOException();
            out.write(xml.getBytes(StandardCharsets.UTF_8));
          }
          callback("charlyGPXExported", "");   // 3.5 : remet à zéro le rappel de sauvegarde
          notice(Texts.get(MainActivity.this, "gpx.exported", "Export GPX terminé."));
        }
      } catch (Exception e) { notice(Texts.get(MainActivity.this, "gpx.ioError", "Erreur de lecture ou d’écriture du fichier GPX.")); }
    }).start();
  }

  private void photoNotice(String text) { callback("charlyPhotoNotice", text); }
  private void photoResult(int request, int result, Intent data) {
    if (result != RESULT_OK) return;
    final List<Uri> uris = new ArrayList<>();
    if (request == REQ_CAMERA) uris.add(CameraProvider.uri(this));
    else if (data != null) {
      if (data.getClipData() != null)
        for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
      else if (data.getData() != null) uris.add(data.getData());
    }
    final int room = photoRoom;
    new Thread(() -> {
      int sent = 0, failed = 0;
      for (Uri u : uris) {
        if (sent >= room) break;
        try {
          String json = shrink(u);
          if (json == null) { failed++; continue; }
          callback("charlyPhoto", json);
          sent++;
        } catch (Throwable e) { failed++; }
      }
      if (request == REQ_CAMERA) CameraProvider.file(this).delete();
      if (failed > 0) photoNotice(Texts.plural(MainActivity.this, "photos.unreadable", failed, "Une photo n’a pas pu être lue.", "{n} photos n’ont pas pu être lues."));
      else if (uris.size() > room) photoNotice(Texts.get(MainActivity.this, "photos.max", "6 photos au plus par spot."));
    }).start();
  }
  /** Réduit l'image (1600 px au plus, orientation appliquée) et la réencode en JPEG : sans métadonnées EXIF. */
  private String shrink(Uri u) throws Exception {
    BitmapFactory.Options o = new BitmapFactory.Options();
    o.inJustDecodeBounds = true;
    try (InputStream in = getContentResolver().openInputStream(u)) { BitmapFactory.decodeStream(in, null, o); }
    if (o.outWidth <= 0 || o.outHeight <= 0) return null;
    int sample = 1;
    while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= PHOTO_SIDE) sample *= 2;
    BitmapFactory.Options d = new BitmapFactory.Options();
    d.inSampleSize = sample;
    Bitmap b;
    try (InputStream in = getContentResolver().openInputStream(u)) { b = BitmapFactory.decodeStream(in, null, d); }
    if (b == null) return null;
    int rotate = 0;
    try (InputStream in = getContentResolver().openInputStream(u)) {
      int or = new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
      rotate = or == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : or == ExifInterface.ORIENTATION_ROTATE_180 ? 180
        : or == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0;
    } catch (Exception ignored) { }
    float k = Math.min(1f, (float) PHOTO_SIDE / Math.max(b.getWidth(), b.getHeight()));
    if (k < 1f || rotate != 0) {
      Matrix m = new Matrix();
      m.postScale(k, k);
      m.postRotate(rotate);
      Bitmap r = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
      if (r != b) b.recycle();
      b = r;
    }
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    b.compress(Bitmap.CompressFormat.JPEG, PHOTO_QUALITY, out);
    JSONObject j = new JSONObject();
    j.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
    j.put("w", b.getWidth());
    j.put("h", b.getHeight());
    b.recycle();
    return j.toString();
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
    if (request == REQ_LOCATION && results.length > 0)
      getPreferences(MODE_PRIVATE).edit().putBoolean(PREF_LOCATION_ASKED, true).apply();
    if (request == REQ_LOCATION && pending != null) {
      boolean allowed = false;
      for (int r : results) if (r == PackageManager.PERMISSION_GRANTED) allowed = true;
      pending.invoke(pendingOrigin, allowed, false);
      pending = null; pendingOrigin = null;
    }
  }

  /** Retour (Android 8 à 12) : ferme d'abord la fiche, la recherche ou la fenêtre « À propos », puis quitte. */
  @Override public void onBackPressed() {
    if (web == null) { super.onBackPressed(); return; }
    web.evaluateJavascript("(window.charlyBack&&window.charlyBack())===true", v -> {
      if (!"true".equals(v)) super.onBackPressed();
    });
  }

  /** 3.5 : onPause() seul ne suspend pas les minuteurs JavaScript (setInterval de 60 s, relance de la carte…) :
   *  pauseTimers() les arrête vraiment en arrière-plan, après l'écriture du cache par charlyPause. */
  @Override protected void onPause() {
    paused = true;
    if (web != null) {
      web.evaluateJavascript("window.charlyPause&&window.charlyPause()", v -> { if (paused && web != null) web.pauseTimers(); });
      web.onPause();
    }
    super.onPause();
  }

  @Override protected void onResume() {
    super.onResume();
    paused = false;
    if (web != null) {
      web.resumeTimers();
      web.onResume();
      web.evaluateJavascript("window.charlyResume&&window.charlyResume()", null);
    }
  }

  @Override protected void onDestroy() {
    if (backCallback != null && Build.VERSION.SDK_INT >= 33)
      getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
    if (web != null) { web.removeJavascriptInterface("CharlyBridge"); web.destroy(); web = null; }
    super.onDestroy();
  }
}
