'use strict';
/* #193 étape 2 : Charly te propose un réglage de tes goûts météo, il ne décide pas.
   Signaux, sur le téléphone uniquement :
   - tes visites « 📍 J'y suis » (#202), qui gardent la météo du moment ;
   - tes « 🧭 Y aller » depuis Bouger, avec la météo prévue à l'arrivée (clé charly-taste-signals).
   Après au moins MIN signaux, une proposition, une à la fois, refusable : « Non merci » n'est pas reproposé
   avant 60 jours. Jamais de changement silencieux. Les « Y aller » gardés s'effacent dans Réglages et À propos. */
const CharlyLearn = (() => {
  const KEY = 'charly-taste-signals',
    ASKED = 'charly-taste-asked',
    DAY = 864e5,
    KEEP = 180 * DAY, // on lit les six derniers mois
    MAX = 60,
    MIN = 5, // pas de proposition avant cinq signaux
    GAP = 3, // écart (°) à partir duquel une température idéale vaut la peine d'être proposée
    REFUSED = 60 * DAY,
    ACCEPTED = 30 * DAY,
    WINDY_SHARE = 0.6, // part de signaux venteux pour proposer « J'adore le vent »
    WINDY_WIND = 25, // km/h de vent moyen au moment d'une visite
    WINDY_GUST = 40, // km/h de rafales au plus fort de la journée, pour un « Y aller »
    T_MIN = 10,
    T_MAX = 32;
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const median = a => {
    const s = [...a].sort((x, y) => x - y),
      m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  /* Partie pure (testée sans navigateur). */
  // Un « Y aller » : { at, t, windy } d'après le bilan de l'option (température max, rafales max).
  function goSignal(stats, at) {
    if (!stats || !finite(stats.tMax)) return null;
    return { at, t: Math.round(stats.tMax), windy: finite(stats.gustMax) ? stats.gustMax >= WINDY_GUST : undefined };
  }
  // Les visites de tes spots, avec la météo gardée.
  function visitSignals(spots) {
    const out = [];
    for (const d of spots || [])
      for (const v of d?.visits || []) {
        if (!v?.wx || !finite(v.wx.t)) continue;
        const at = Date.parse(v.d + 'T12:00:00');
        if (Number.isFinite(at))
          out.push({ at, t: v.wx.t, windy: finite(v.wx.wind) ? v.wx.wind >= WINDY_WIND : undefined });
      }
    return out;
  }
  function recent(signals, now) {
    return signals.filter(s => s && finite(s.at) && now - s.at < KEEP && s.at <= now + DAY);
  }

  /* #232 : apprendre par saison, sur tout l'historique des visites (2017…), pas seulement six mois.
     Hiver = déc.–févr., printemps = mars–mai, été = juin–août, automne = sept.–nov. L'année écoulée compte double,
     pour suivre l'évolution des goûts. */
  const SEASONS = ['winter', 'spring', 'summer', 'autumn'],
    SEASON_MIN = 5;
  const seasonOf = at => SEASONS[Math.floor(((new Date(at).getMonth() + 1) % 12) / 3)];
  function weightedMedian(items) {
    const s = [...items].sort((a, b) => a.t - b.t),
      total = s.reduce((n, x) => n + x.w, 0);
    let acc = 0;
    for (const x of s) if ((acc += x.w) >= total / 2) return x.t;
    return s.length ? s[s.length - 1].t : null;
  }
  function seasons(signals, now) {
    const by = Object.fromEntries(SEASONS.map(k => [k, []]));
    for (const s of signals || [])
      if (s && finite(s.at) && finite(s.t) && s.at <= now + DAY)
        by[seasonOf(s.at)].push({ t: s.t, w: now - s.at < 365 * DAY ? 2 : 1 });
    const out = {};
    for (const k of SEASONS) out[k] = { n: by[k].length, t: by[k].length ? Math.round(weightedMedian(by[k])) : null };
    return out;
  }
  // La proposition de saison : au moins deux saisons avec assez de choix, et 3° d'écart ou plus entre elles.
  function seasonSuggest(signals, tastes, asked, now) {
    if (tastes.bySeason || blocked(asked?.season, now)) return null;
    const s = seasons(signals, now),
      known = SEASONS.filter(k => s[k].n >= SEASON_MIN);
    if (known.length < 2) return null;
    const temps = known.map(k => s[k].t),
      spread = Math.max(...temps) - Math.min(...temps);
    if (spread < GAP) return null;
    const value = {};
    for (const k of known) value[k] = Math.max(T_MIN, Math.min(T_MAX, s[k].t));
    return { kind: 'season', value, n: known.reduce((n, k) => n + s[k].n, 0), seasons: s };
  }
  // asked : { temp: { at, answer }, wind: { at, answer } } (answer 'yes' ou 'no').
  const blocked = (a, now) => a && now - a.at < (a.answer === 'yes' ? ACCEPTED : REFUSED);
  function suggest(signals, tastes, asked, now) {
    const season = seasonSuggest(signals, tastes, asked, now);
    if (season) return season;
    // Charly suit déjà les saisons : la température se compare à celle de la saison, sur les saisons passées aussi.
    const s = tastes.bySeason
        ? signals.filter(x => x && finite(x.at) && x.at <= now + DAY && seasonOf(x.at) === seasonOf(now))
        : recent(signals, now),
      temps = s.map(x => x.t).filter(finite);
    if (temps.length >= MIN && !blocked(asked?.temp, now)) {
      const t = Math.max(T_MIN, Math.min(T_MAX, Math.round(median(temps))));
      if (Math.abs(t - tastes.temp) >= GAP) return { kind: 'temp', value: t, n: temps.length };
    }
    const winds = s.map(x => x.windy).filter(v => typeof v === 'boolean');
    if (winds.length >= MIN && tastes.wind !== 'high' && !blocked(asked?.wind, now)) {
      const share = winds.filter(Boolean).length / winds.length;
      if (share >= WINDY_SHARE) return { kind: 'wind', value: 'high', n: winds.length };
    }
    return null;
  }

  /* Partie téléphone. */
  const hasStore = typeof store === 'object';
  const gone = () => (hasStore ? store.get(KEY, []) : []);
  const saved = () => (Array.isArray(gone()) ? gone() : []);
  function recordGo(stats) {
    const s = goSignal(stats, Date.now());
    if (!s || !hasStore) return;
    store.set(KEY, [s, ...recent(saved(), s.at)].slice(0, MAX));
  }
  const all = () => [...saved(), ...visitSignals(typeof SPOTS === 'object' ? SPOTS : [])];
  const current = () => suggest(all(), CharlyTastes.info(), store.get(ASKED, {}) || {}, Date.now());
  function answer(kind, yes) {
    store.set(ASKED, { ...(store.get(ASKED, {}) || {}), [kind]: { at: Date.now(), answer: yes ? 'yes' : 'no' } });
  }
  function clear() {
    store.set(KEY, []);
    store.set(ASKED, {});
  }
  // La proposition, dans `el` (Bouger). onChange : le réglage vient de changer (on recalcule).
  let justDone = false; // « C'est réglé » reste affiché après le recalcul de Bouger
  function offer(el, onChange) {
    if (justDone) {
      justDone = false;
      el.hidden = false;
      return el.replaceChildren(h('p', 'taste-offer-done', tr('learn.done')));
    }
    const s = current();
    el.hidden = !s;
    if (!s) return el.replaceChildren();
    const seasonList = v =>
      SEASONS.filter(k => v[k] != null)
        .map(k => tr('learn.seasonItem.' + k, { t: v[k] }))
        .join(', ');
    const text =
      s.kind === 'season'
        ? tr('learn.season', { n: s.n, list: seasonList(s.value) })
        : s.kind === 'temp'
          ? tr('learn.temp', { t: s.value, n: s.n, now: CharlyTastes.get().temp })
          : tr('learn.wind', { n: s.n });
    const yesLabel =
      s.kind === 'season'
        ? tr('learn.yesSeason')
        : s.kind === 'temp'
          ? tr('learn.yesTemp', { t: s.value })
          : tr('learn.yesWind');
    const yes = btn('primary', yesLabel, () => {
      answer(s.kind, true);
      CharlyTastes.set(
        s.kind === 'season'
          ? { bySeason: true, seasons: s.value }
          : s.kind === 'temp'
            ? { temp: s.value }
            : { wind: s.value }
      );
      el.replaceChildren(h('p', 'taste-offer-done', tr('learn.done')));
      justDone = !!onChange;
      onChange?.();
    });
    const no = btn('', tr('learn.no'), () => {
      answer(s.kind, false);
      el.hidden = true;
      el.replaceChildren();
    });
    const row = h('div', 'taste-offer-actions');
    row.append(yes, no);
    el.replaceChildren(h('strong', 'taste-offer-title', tr('learn.title')), h('p', 'taste-offer-text', text), row);
    el.dataset.kind = s.kind;
  }
  // Réglages › Mes goûts météo : ce que Charly a noté, et l'effacer.
  function summary(el) {
    const s = recent(all(), Date.now()),
      temps = s.map(x => x.t).filter(finite),
      by = seasons(all(), Date.now()); // #232 : ce que Charly sait de chaque saison, sur tout l'historique
    el.replaceChildren();
    if (!s.length && !Object.values(by).some(x => x.n)) return el.append(h('span', null, tr('learn.none')));
    if (s.length)
      el.append(
        h(
          'span',
          null,
          tr('learn.summary', { n: s.length }) +
            (temps.length ? ' · ' + tr('learn.around', { t: Math.round(median(temps)) }) : '')
        )
      );
    const parts = SEASONS.filter(k => by[k].n).map(k =>
      tr('learn.seasonCount', { season: tr('season.' + k), n: by[k].n, t: by[k].t })
    );
    if (parts.length) el.append(h('span', 'learn-seasons', tr('learn.seasons', { list: parts.join(' · ') })));
    if (saved().length)
      el.append(
        btn('learn-clear', tr('learn.clear'), () => {
          clear();
          summary(el);
        })
      );
  }
  if (typeof document === 'object' && typeof $ === 'function' && $('tasteLearned')) {
    const el = $('tasteLearned');
    $('settingsDialog').addEventListener('toggle', () => summary(el));
  }
  return {
    goSignal,
    visitSignals,
    suggest,
    seasons,
    seasonOf,
    recordGo,
    current,
    offer,
    answer,
    clear,
    summary,
    MIN,
    KEY,
    ASKED
  };
})();
if (typeof module === 'object') module.exports = CharlyLearn;
