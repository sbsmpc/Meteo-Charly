package fr.meteoch.charly;

import java.util.ArrayList;
import java.util.List;

/**
 * #189 : « Bouge demain ! » — le calcul de Bouger pour demain (move-score.js, plan avec today = false et envie
 * « meilleur temps »), porté en Java pour tourner en arrière-plan sans WebView. Pas d'Android ici : le test
 * tests/bouge-demain-189.test.js compile cette classe et compare son verdict à celui du JavaScript.
 * Une journée = 24 heures du téléphone (index = heure), NaN si une donnée manque.
 */
final class MoveHint {
  private MoveHint() {}

  static final int END = 20, DEPART = 9;
  static final double ROAD = 1.3, SPEED = 65, MAX_DRIVE = 3.5, MAX_KM = MAX_DRIVE * SPEED / ROAD, AIRE_HANDICAP = 0.25;
  /** Rayons d'action : durée de route maximale, gain minimal (en bonnes heures). */
  static final double[][] BANDS = {{0.75, 1}, {1.5, 1.5}, {MAX_DRIVE, 3}};
  /** Envie « meilleur temps » : soleil, sec, douceur. */
  static final double W_SUN = 0.6, W_DRY = 0.25, W_WARM = 0.15;

  static final class Day {
    final double[] t = nan(), gust = nan(), prob = nan(), rain = nan(), cloud = nan(), code = nan(), isDay = nan();
    private static double[] nan() { double[] a = new double[24]; java.util.Arrays.fill(a, Double.NaN); return a; }
  }
  static final class Spot {
    final String id, name; final double lat, lon; final boolean aire; final Day day;
    Spot(String id, String name, double lat, double lon, boolean aire, Day day) {
      this.id = id; this.name = name; this.lat = lat; this.lon = lon; this.aire = aire; this.day = day;
    }
  }
  static final class Stats { int hours; double value, sunHours, probMax, gustMax, tMax = Double.NEGATIVE_INFINITY; }
  static final class Option {
    Spot spot; double km, drive, gain, score; int band; Stats stats;
  }
  static final class Result {
    Stats here; final List<Option> options = new ArrayList<>(); Option best; int compared;
    boolean move() { return best != null; }
  }

  /** Dans la fenêtre du soir : de l'heure choisie à 22 h (trois heures au plus), pas encore vérifié ce jour-là. */
  static boolean due(int hour, int now, String day, String checked) {
    return now >= hour && now < Math.min(22, hour + 3) && !day.equals(checked);
  }

  /** Tolérance au vent (Réglages › Mes goûts météo) : pleinement calme jusqu'à from, puis perd sa note sur span. */
  static double[] wind(String level) {
    if ("low".equals(level)) return new double[] {12, 30};
    if ("high".equals(level)) return new double[] {32, 48};
    return new double[] {20, 40};
  }
  private static boolean ok(double v) { return !Double.isNaN(v) && !Double.isInfinite(v); }
  private static double clamp(double v) { return Math.max(0, Math.min(1, v)); }

  static double distance(double lat1, double lon1, double lat2, double lon2) {
    double r = Math.PI / 180, dlat = (lat2 - lat1) * r, dlon = (lon2 - lon1) * r;
    double x = Math.pow(Math.sin(dlat / 2), 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.pow(Math.sin(dlon / 2), 2);
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
  }
  static double drive(double km) { return km * ROAD / SPEED; }

  /** Note d'une heure (0 à 1) et sa part de soleil ; null si une donnée manque (hourScore en JS). */
  static double[] hourScore(Day d, int h, double ideal, double[] wind) {
    double t = d.t[h], gust = d.gust[h], prob = d.prob[h], rain = d.rain[h], cloud = d.cloud[h], code = d.code[h];
    if (!ok(t) || !ok(gust) || !ok(prob) || !ok(rain) || !ok(code)) return null;
    boolean wet = code >= 51 || rain >= 0.3;
    double sun;
    if (wet) sun = 0;
    else if (ok(cloud)) sun = clamp(1 - cloud / 100);
    else sun = code == 0 ? 1 : code == 1 ? 0.8 : code == 2 ? 0.45 : code == 3 ? 0.1 : 0;
    double dry = clamp(1 - Math.max(prob / 100, rain / 2)),
      warm = clamp(1 - Math.abs(t - ideal) / 12);
    return new double[] {W_SUN * sun + W_DRY * dry + W_WARM * warm, sun};
  }

  /** Bilan de l'heure from (incluse) à END, heures de jour seulement ; null si une donnée manque. */
  static Stats stats(Day d, double from, double ideal, double[] wind) {
    Stats s = new Stats();
    for (int h = Math.max(0, (int) Math.ceil(from)); h < END; h++) {
      double day = d.isDay[h];
      if (day == 0 || (!ok(day) && (h < 9 || h > 18))) continue;
      double[] r = hourScore(d, h, ideal, wind);
      if (r == null) return null;
      s.hours++;
      s.value += r[0];
      s.sunHours += r[1];
      s.probMax = Math.max(s.probMax, d.prob[h]);
      s.gustMax = Math.max(s.gustMax, d.gust[h]);
      s.tMax = Math.max(s.tMax, d.t[h]);
    }
    return s;
  }

  /** Demain, depuis here (lat, lon) : « Bouge ! » si un spot rapporte assez de bonnes heures pour sa route. */
  static Result plan(double lat, double lon, Day here, List<Spot> spots, double ideal, String windLevel) {
    double[] wind = wind(windLevel);
    Result res = new Result();
    res.here = stats(here, DEPART, ideal, wind);
    if (res.here == null) return null;
    List<Option> rows = new ArrayList<>();
    for (Spot x : spots) {
      double km = distance(lat, lon, x.lat, x.lon);
      if (km < 3 || km > MAX_KM) continue;
      double hours = drive(km), arrive = DEPART + Math.max(1, Math.ceil(hours));
      if (END - arrive < 2) continue;
      Stats s = stats(x.day, arrive, ideal, wind);
      if (s == null || s.hours == 0) continue;
      Option o = new Option();
      o.spot = x; o.km = km; o.drive = hours; o.stats = s;
      o.gain = s.value - res.here.value;
      o.score = o.gain - (x.aire ? AIRE_HANDICAP : 0);
      for (int b = 0; b < BANDS.length; b++) if (hours <= BANDS[b][0]) { o.band = b; break; }
      rows.add(o);
    }
    rows.sort((a, b) -> a.score != b.score ? Double.compare(b.score, a.score) : Double.compare(a.km, b.km));
    res.compared = rows.size();
    for (int b = 0; b < BANDS.length; b++)
      for (Option r : rows)
        if (r.band == b && r.score >= BANDS[b][1] && r.gain > 0) { res.options.add(r); break; }
    for (Option o : res.options) if (res.best == null || o.score > res.best.score) res.best = o;
    return res;
  }
}
