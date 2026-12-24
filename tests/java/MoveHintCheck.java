package fr.meteoch.charly;

import java.io.*;
import java.util.*;

/** #189 : lit les situations écrites par tests/bouge-demain-189.test.js et rend le verdict de MoveHint (Java). */
public final class MoveHintCheck {
  private static MoveHint.Day day(BufferedReader in) throws IOException {
    MoveHint.Day d = new MoveHint.Day();
    double[][] rows = {d.t, d.gust, d.prob, d.rain, d.cloud, d.code, d.isDay};
    for (double[] row : rows) {
      String[] v = in.readLine().trim().split(" ");
      for (int h = 0; h < 24; h++) row[h] = "x".equals(v[h]) ? Double.NaN : Double.parseDouble(v[h]);
    }
    return d;
  }
  public static void main(String[] a) throws IOException {
    BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
    StringBuilder out = new StringBuilder();
    String line;
    while ((line = in.readLine()) != null && !line.isEmpty()) {
      String[] s = line.split(" "); // S ideal wind lat lon n
      double ideal = Double.parseDouble(s[1]), lat = Double.parseDouble(s[3]), lon = Double.parseDouble(s[4]);
      int n = Integer.parseInt(s[5]);
      MoveHint.Day here = day(in);
      List<MoveHint.Spot> spots = new ArrayList<>();
      for (int i = 0; i < n; i++) {
        String[] p = in.readLine().split(" "); // P id aire lat lon
        spots.add(new MoveHint.Spot(p[1], p[1], Double.parseDouble(p[3]), Double.parseDouble(p[4]), "1".equals(p[2]), day(in)));
      }
      MoveHint.Result r = MoveHint.plan(lat, lon, here, spots, ideal, s[2]);
      if (r == null) out.append("error\n");
      else
        out.append(r.move() ? "move " + r.best.spot.id + String.format(Locale.US, " %.4f", r.best.gain) : "stay - -")
          .append(" ").append(r.compared).append("\n");
    }
    System.out.print(out);
    // La fenêtre du soir.
    System.out.println(MoveHint.due(19, 19, "d", "") + " " + MoveHint.due(19, 18, "d", "") + " " + MoveHint.due(19, 21, "d", "")
      + " " + MoveHint.due(19, 22, "d", "") + " " + MoveHint.due(19, 20, "d", "d") + " " + MoveHint.due(21, 21, "d", ""));
  }
}
