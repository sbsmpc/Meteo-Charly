package fr.meteoch.charly;

import android.app.*;
import android.app.job.*;
import android.content.*;
import org.json.*;
import java.net.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * #189 : « Bouge demain ! ». Option désactivée par défaut (Plus › Réglages). Le soir, à l'heure choisie, une seule
 * requête groupée à Open-Meteo (le dernier lieu connu et au plus 19 spots à portée), le calcul de Bouger pour demain
 * (MoveHint), et une notification seulement si Bouger dirait « Bouge ! ». Une vérification par soir au plus
 * (on ne réessaie que si le réseau a manqué), jamais après 22 h. Aucun suivi GPS : le lieu vient de l'appli.
 */
public class MoveHintJob extends JobService {
  private static final int ID = 1905, NOTIFY = 1906;
  private static final String CHANNEL = "charly-move";
  static final String EXTRA = "charly-move-hint";
  private volatile boolean cancelled;
  private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("move-hint", MODE_PRIVATE); }

  public static void configure(Context c, String raw) {
    try {
      JSONObject cfg = new JSONObject(raw);
      prefs(c).edit().putString("config", raw).apply();
      JobScheduler s = c.getSystemService(JobScheduler.class);
      if (!cfg.optBoolean("enabled")) { s.cancel(ID); return; }
      if (s.getPendingJob(ID) == null)
        s.schedule(new JobInfo.Builder(ID, new ComponentName(c, MoveHintJob.class))
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(60 * 60 * 1000L, 20 * 60 * 1000L)
          .setPersisted(true).build());
    } catch (Exception ignored) {}
  }

  @Override public boolean onStartJob(JobParameters p) {
    cancelled = false;
    new Thread(() -> { try { check(); } catch (Exception ignored) {} finally { if (!cancelled) jobFinished(p, false); } }).start();
    return true;
  }
  @Override public boolean onStopJob(JobParameters p) { cancelled = true; return true; }

  static String today(Calendar c) { return c.get(Calendar.YEAR) + "-" + c.get(Calendar.DAY_OF_YEAR); }

  private static Object fetch(String url) throws Exception {
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    c.setConnectTimeout(12000); c.setReadTimeout(15000);
    c.setRequestProperty("Accept", "application/json");
    try { int code = c.getResponseCode(); if (code < 200 || code >= 300) throw new IOException("HTTP " + code); }
    catch (IOException e) { c.disconnect(); throw e; }
    try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
      byte[] b = new byte[8192]; int n;
      while ((n = in.read(b)) != -1) { if (out.size() + n > 3000000) throw new IOException(); out.write(b, 0, n); }
      return new JSONTokener(new String(out.toByteArray(), StandardCharsets.UTF_8)).nextValue();
    } finally { c.disconnect(); }
  }

  /** Les heures de demain (heure du téléphone) tirées de la réponse (temps en secondes, GMT). */
  static MoveHint.Day day(JSONObject data, Calendar tomorrow) {
    MoveHint.Day d = new MoveHint.Day();
    JSONObject h = data == null ? null : data.optJSONObject("hourly");
    JSONArray time = h == null ? null : h.optJSONArray("time");
    if (time == null) return d;
    Calendar c = (Calendar) tomorrow.clone();
    for (int hour = 0; hour < 24; hour++) {
      c.set(Calendar.HOUR_OF_DAY, hour); c.set(Calendar.MINUTE, 0); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0);
      long t = c.getTimeInMillis() / 1000;
      for (int i = 0; i < time.length(); i++) {
        long x = time.optLong(i, 0);
        if (x <= t && t < x + 3600) {
          d.t[hour] = at(h, "temperature_2m", i); d.gust[hour] = at(h, "wind_gusts_10m", i);
          d.prob[hour] = at(h, "precipitation_probability", i); d.rain[hour] = at(h, "precipitation", i);
          d.cloud[hour] = at(h, "cloud_cover", i); d.code[hour] = at(h, "weather_code", i); d.isDay[hour] = at(h, "is_day", i);
          break;
        }
      }
    }
    return d;
  }
  private static double at(JSONObject h, String k, int i) {
    JSONArray a = h.optJSONArray(k);
    return a == null || a.isNull(i) ? Double.NaN : a.optDouble(i, Double.NaN);
  }

  private void check() throws Exception {
    JSONObject cfg = new JSONObject(prefs(this).getString("config", "{}"));
    if (!cfg.optBoolean("enabled")) return;
    NotificationManager nm = getSystemService(NotificationManager.class);
    if (!nm.areNotificationsEnabled()) return;
    Calendar now = Calendar.getInstance();
    String day = today(now);
    if (!MoveHint.due(cfg.optInt("hour", 19), now.get(Calendar.HOUR_OF_DAY), day, prefs(this).getString("checked", ""))) return;
    JSONObject origin = cfg.optJSONObject("origin");
    JSONArray spots = cfg.optJSONArray("spots");
    if (origin == null || spots == null || spots.length() == 0) return;
    if (origin.optLong("until", 0) * 1000 < System.currentTimeMillis()) return; // dernier lieu connu trop ancien
    double lat0 = origin.optDouble("lat"), lon0 = origin.optDouble("lon");
    StringJoiner lat = new StringJoiner(","), lon = new StringJoiner(",");
    lat.add(String.format(Locale.US, "%.4f", lat0)); lon.add(String.format(Locale.US, "%.4f", lon0));
    List<JSONObject> list = new ArrayList<>();
    for (int i = 0; i < spots.length() && list.size() < 19; i++) {
      JSONObject s = spots.optJSONObject(i);
      if (s == null || !Double.isFinite(s.optDouble("lat")) || !Double.isFinite(s.optDouble("lon"))) continue;
      list.add(s);
      lat.add(String.format(Locale.US, "%.4f", s.optDouble("lat"))); lon.add(String.format(Locale.US, "%.4f", s.optDouble("lon")));
    }
    Object raw = fetch("https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon
      + "&hourly=temperature_2m,wind_gusts_10m,precipitation_probability,precipitation,weather_code,cloud_cover,is_day"
      + "&forecast_days=3&timezone=GMT&timeformat=unixtime");
    if (cancelled) return;
    prefs(this).edit().putString("checked", day).putLong("lastCheck", System.currentTimeMillis() / 1000).apply();
    JSONArray arr = raw instanceof JSONArray ? (JSONArray) raw : new JSONArray().put(raw);
    Calendar tomorrow = (Calendar) now.clone();
    tomorrow.add(Calendar.DAY_OF_YEAR, 1);
    List<MoveHint.Spot> places = new ArrayList<>();
    for (int i = 0; i < list.size(); i++) {
      JSONObject s = list.get(i);
      places.add(new MoveHint.Spot(s.optString("id"), s.optString("name", Texts.get(this, "spot", "Spot")),
        s.optDouble("lat"), s.optDouble("lon"), s.optBoolean("aire"), day(arr.optJSONObject(i + 1), tomorrow)));
    }
    MoveHint.Result r = MoveHint.plan(lat0, lon0, day(arr.optJSONObject(0), tomorrow), places,
      cfg.optDouble("temp", 22), cfg.optString("wind", "normal"));
    if (r == null || !r.move() || cancelled) return;
    notify(nm, r);
  }

  /** « Crique abritée, à 45 min : +6 h de soleil, pluie 5 % au lieu de 90 % » */
  private void notify(NotificationManager nm, MoveHint.Result r) throws JSONException {
    MoveHint.Option b = r.best;
    int sun = (int) Math.round(b.stats.sunHours - r.here.sunHours);
    StringJoiner facts = new StringJoiner(", ");
    if (sun >= 1) facts.add(Texts.get(this, "hint.sun", "+{n} h de soleil", "n", sun));
    if (r.here.probMax - b.stats.probMax >= 25)
      facts.add(Texts.get(this, "hint.rain", "pluie {there} % au lieu de {here} %", "there", Math.round(b.stats.probMax), "here", Math.round(r.here.probMax)));
    if (facts.length() == 0) facts.add(Texts.get(this, "hint.nicer", "un peu plus agréable"));
    String text = Texts.get(this, "hint.text", "{name}, à {drive} : {facts}", "name", b.spot.name, "drive", duration(b.drive), "facts", facts.toString());
    NotificationChannel ch = new NotificationChannel(CHANNEL, Texts.get(this, "hint.channel", "Bouge demain"), NotificationManager.IMPORTANCE_DEFAULT);
    ch.setDescription(Texts.get(this, "hint.channelDesc", "Le soir, quand un de tes spots à portée sera bien plus beau demain."));
    nm.createNotificationChannel(ch);
    Intent i = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    Calendar t = Calendar.getInstance(); t.add(Calendar.DAY_OF_YEAR, 1);
    String date = String.format(Locale.US, "%04d-%02d-%02d", t.get(Calendar.YEAR), t.get(Calendar.MONTH) + 1, t.get(Calendar.DAY_OF_MONTH));
    i.putExtra(EXTRA, new JSONObject().put("id", b.spot.id).put("date", date).toString());
    PendingIntent open = PendingIntent.getActivity(this, NOTIFY, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    int icon = getResources().getIdentifier("ic_notify", "drawable", getPackageName());
    nm.notify(NOTIFY, new Notification.Builder(this, CHANNEL).setSmallIcon(icon != 0 ? icon : android.R.drawable.ic_dialog_info)
      .setContentTitle(Texts.get(this, "hint.title", "🚐 Bouge demain !")).setContentText(text)
      .setStyle(new Notification.BigTextStyle().bigText(text)).setContentIntent(open).setAutoCancel(true).build());
    prefs(this).edit().putLong("lastSent", System.currentTimeMillis() / 1000).putString("lastText", text).apply();
  }
  /** « 45 min », « 1 h 30 », comme Bouger (au pas de 5 min). */
  private String duration(double h) {
    int m = Math.max(5, (int) Math.round(h * 60 / 5) * 5);
    if (m < 60) return Texts.get(this, "time.min", "{n} min", "n", m);
    if (m % 60 == 0) return Texts.get(this, "time.h", "{h} h", "h", m / 60);
    return Texts.get(this, "time.hm", "{h} h {m}", "h", m / 60, "m", String.format(Locale.US, "%02d", m % 60));
  }
}
