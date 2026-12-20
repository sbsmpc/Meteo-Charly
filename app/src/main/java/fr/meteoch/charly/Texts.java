package fr.meteoch.charly;

import android.content.Context;
import org.json.JSONObject;

/**
 * #81 : textes affichés par Java (notifications, messages, sélecteurs), traduits côté JS.
 * L'appli envoie au démarrage ses textes dans la langue choisie (fichiers PO, comme le reste) ;
 * ils sont gardés pour la vérification météo en arrière-plan. Sans eux : le français écrit ici.
 */
final class Texts {
  private Texts() {}
  private static JSONObject cache;
  private static android.content.SharedPreferences prefs(Context c) {
    return c.getSharedPreferences("texts", Context.MODE_PRIVATE);
  }
  static synchronized void save(Context c, String json) {
    try { cache = new JSONObject(json); prefs(c).edit().putString("texts", json).apply(); } catch (Exception ignored) {}
  }
  private static synchronized JSONObject all(Context c) {
    if (cache == null) {
      try { cache = new JSONObject(prefs(c).getString("texts", "{}")); } catch (Exception e) { cache = new JSONObject(); }
    }
    return cache;
  }
  /** Texte simple ; vars : paires nom, valeur pour les {nom} du texte. */
  static String get(Context c, String key, String fr, Object... vars) {
    String v = all(c).optString(key, "");
    return fill(v.isEmpty() ? fr : v, vars);
  }
  /** Heure de la journée déjà écrite par l'appli (« 14 h », « 2 PM ») ; sinon « 14 h ». */
  static String hour(Context c, int h) {
    org.json.JSONArray a = all(c).optJSONArray("hours");
    String v = a == null ? "" : a.optString(h, "");
    return v.isEmpty() ? h + " h" : v;
  }
  /** Texte au singulier ou au pluriel selon n (n vaut toujours au moins 1 ici). */
  static String plural(Context c, String key, long n, String frOne, String frOther, Object... vars) {
    JSONObject o = all(c).optJSONObject(key);
    String v = o == null ? "" : o.optString(n == 1 ? "one" : "other", o.optString("other", ""));
    if (v.isEmpty()) { String s = all(c).optString(key, ""); v = s.startsWith("{") ? "" : s; }
    if (v.isEmpty()) v = n == 1 ? frOne : frOther;
    Object[] all = new Object[vars.length + 2];
    all[0] = "n"; all[1] = n;
    System.arraycopy(vars, 0, all, 2, vars.length);
    return fill(v, all);
  }
  private static String fill(String s, Object... vars) {
    for (int i = 0; i + 1 < vars.length; i += 2) s = s.replace("{" + vars[i] + "}", String.valueOf(vars[i + 1]));
    return s;
  }
}
