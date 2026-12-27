'use strict';
/* #26 : cap du voyage, déduit tout seul. Les vanlifers vont souvent dans une direction (le sud à l'automne,
   le nord au printemps) : Dormir favorise les lieux devant soi, sans écarter ceux de derrière.
   Sources : les positions GPS déjà obtenues par l'app (Me localiser, Dormir, Bouger) et les destinations
   « Y aller ». Tout reste sur le téléphone (clé charly-trail), 14 jours au plus, effaçable dans À propos. */
const CharlyHeading = (() => {
  const KEY = 'charly-trail',
    KEEP = 14 * 864e5, // on garde deux semaines
    WINDOW = 7 * 864e5, // le cap se lit sur la dernière semaine
    MIN_KM = 60, // en dessous, on tourne autour d'un lieu : pas de cap
    STRAIGHT = 0.5, // distance nette / chemin parcouru : en dessous, c'est une boucle
    MAX_POINTS = 80;
  const NAMES = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'],
    ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];
  const rad = Math.PI / 180;
  function distance(a, b) {
    const dlat = (b.lat - a.lat) * rad,
      dlon = (b.lon - a.lon) * rad;
    const x = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dlon / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, x)));
  }
  // Cap de a vers b, en degrés (0 = nord, 90 = est).
  function bearing(a, b) {
    const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad),
      x =
        Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
        Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }
  const gap = (a, b) => {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  };
  const sector = deg => Math.round(deg / 45) % 8;

  // Ajoute un point à la trace (pure) : un point à moins d'1 km du précédent et de moins de 6 h le remplace.
  function add(trail, lat, lon, t, kind = 'gps') {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return trail;
    const out = (Array.isArray(trail) ? trail : []).filter(p => t - p.t < KEEP && p.t <= t);
    const last = out[out.length - 1],
      p = { lat: Math.round(lat * 1e4) / 1e4, lon: Math.round(lon * 1e4) / 1e4, t, kind };
    if (last && distance(last, p) < 1 && t - last.t < 6 * 36e5) out[out.length - 1] = p;
    else out.push(p);
    return out.slice(-MAX_POINTS);
  }

  /* Le cap de la dernière semaine, ou null. Du plus ancien point au plus récent (une destination « Y aller »
     compte comme le point le plus récent : c'est là qu'on va). */
  function compute(trail, now) {
    const pts = (Array.isArray(trail) ? trail : []).filter(p => now - p.t < WINDOW && p.t <= now + 6e4);
    if (pts.length < 2) return null;
    const a = pts[0],
      b = pts[pts.length - 1],
      km = distance(a, b);
    if (km < MIN_KM) return null;
    let path = 0;
    for (let i = 1; i < pts.length; i++) path += distance(pts[i - 1], pts[i]);
    if (km / path < STRAIGHT) return null;
    const deg = bearing(a, b),
      s = sector(deg);
    // #81 : direction dans la langue de l'app (« vers le nord-est »…).
    return { deg, km: Math.round(km), name: tr('heading.' + s), arrow: ARROWS[s], since: a.t, points: pts.length };
  }

  /* Bonus de classement pour un lieu vu depuis `origin` : devant (+8 / +4), sur le côté (0), derrière (−4 / −8).
     Rien sous 5 km : tout près, la direction ne veut rien dire. */
  function bias(heading, origin, place) {
    if (heading?.goal && origin) return goalBias(heading.goal, origin, place);
    if (!heading || !origin || distance(origin, place) < 5) return { points: 0, side: null };
    const d = gap(heading.deg, bearing(origin, place));
    if (d <= 45) return { points: 8, side: 'ahead' };
    if (d <= 75) return { points: 4, side: 'ahead' };
    if (d >= 135) return { points: -8, side: 'behind' };
    if (d >= 105) return { points: -4, side: 'behind' };
    return { points: 0, side: null };
  }

  /* #229 : « 🎯 J'y vais ». Une destination choisie remplace le cap deviné : les lieux qui en rapprochent passent
     devant, ceux qui en éloignent derrière. À vol d'oiseau (pas d'itinéraire) : on compare la distance à la
     destination depuis le départ et depuis le lieu, et le détour par rapport à la ligne droite. */
  function goalBias(g, origin, place) {
    if (distance(place, g) < 2) return { points: 12, side: 'goal' }; // c'est la destination (ou juste à côté)
    const direct = distance(origin, g),
      gain = direct - distance(place, g),
      detour = distance(origin, place) + distance(place, g) - direct;
    if (distance(origin, place) < 5) return { points: 0, side: null };
    if (gain > 0 && detour <= Math.max(5, 0.25 * distance(origin, place))) return { points: 8, side: 'ahead' };
    if (gain > 0) return { points: 4, side: 'ahead' };
    if (gain < -15) return { points: -8, side: 'behind' };
    if (gain < -5) return { points: -4, side: 'behind' };
    return { points: 0, side: null };
  }

  /* ---------- Stockage (dans l'app) ---------- */
  const hasStore = () => typeof store === 'object' && store;
  const trail = () => (hasStore() ? store.get(KEY, []) : []);
  const GOAL = 'charly-goal';
  const goal = () => {
    const g = hasStore() ? store.get(GOAL, null) : null;
    return g && Number.isFinite(g.lat) && Number.isFinite(g.lon) ? g : null;
  };
  const announce = () => typeof document === 'object' && document.dispatchEvent(new Event('charly-goal'));
  function setGoal(p) {
    if (!hasStore() || !Number.isFinite(p?.lat) || !Number.isFinite(p?.lon)) return;
    store.set(GOAL, { name: p.name || '', lat: p.lat, lon: p.lon, spotId: p.spotId || null, at: Date.now() });
    announce();
  }
  function clearGoal() {
    if (!hasStore() || !store.get(GOAL, null)) return;
    store.set(GOAL, null);
    announce();
  }
  // Arrivé (moins d'1 km), ou 📍 J'y suis sur ce spot : la destination s'efface d'elle-même.
  function arrived(lat, lon, spotId) {
    const g = goal();
    if (g && ((spotId && g.spotId === spotId) || distance({ lat, lon }, g) < 1)) clearGoal();
  }
  function record(lat, lon, kind = 'gps') {
    if (hasStore()) store.set(KEY, add(trail(), lat, lon, Date.now(), kind));
    if (kind === 'gps') arrived(lat, lon);
    // 4.7 : les alertes surveillent aussi ce dernier point (« là où je dors »).
    if (typeof Charly === 'object') Charly.syncAlerts?.();
    if (typeof CharlyMoveHint === 'object') CharlyMoveHint.sync(); // #189 : le dernier lieu connu
  }
  // Avec une destination : le cap vers elle (depuis le dernier point connu), sinon le cap deviné.
  function current() {
    const g = goal();
    if (g) {
      const t = trail(),
        last = t[t.length - 1],
        deg = last ? bearing(last, g) : 0,
        s = sector(deg);
      return {
        goal: g,
        deg,
        km: last ? Math.round(distance(last, g)) : null,
        name: g.name,
        arrow: last ? ARROWS[s] : '',
        label: tr('goal.chip', { name: g.name })
      };
    }
    return compute(trail(), Date.now());
  }
  const enabled = () => !hasStore() || store.get('charly-heading-use', true) !== false;
  function clear() {
    if (hasStore()) store.set(KEY, []);
    if (typeof Charly === 'object') Charly.syncAlerts?.();
  }
  return {
    add,
    compute,
    bias,
    goalBias,
    bearing,
    distance,
    gap,
    record,
    trail,
    current,
    enabled,
    clear,
    goal,
    setGoal,
    clearGoal,
    arrived,
    NAMES,
    ARROWS
  };
})();
