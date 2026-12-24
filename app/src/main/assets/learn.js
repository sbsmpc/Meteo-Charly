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
  // asked : { temp: { at, answer }, wind: { at, answer } } (answer 'yes' ou 'no').
  const blocked = (a, now) => a && now - a.at < (a.answer === 'yes' ? ACCEPTED : REFUSED);
  function suggest(signals, tastes, asked, now) {
    const s = recent(signals, now),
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
  const current = () => suggest(all(), CharlyTastes.get(), store.get(ASKED, {}) || {}, Date.now());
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
    const text =
      s.kind === 'temp'
        ? tr('learn.temp', { t: s.value, n: s.n, now: CharlyTastes.get().temp })
        : tr('learn.wind', { n: s.n });
    const yes = btn('primary', s.kind === 'temp' ? tr('learn.yesTemp', { t: s.value }) : tr('learn.yesWind'), () => {
      answer(s.kind, true);
      CharlyTastes.set(s.kind === 'temp' ? { temp: s.value } : { wind: s.value });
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
      temps = s.map(x => x.t).filter(finite);
    el.replaceChildren();
    if (!s.length) return el.append(h('span', null, tr('learn.none')));
    el.append(
      h(
        'span',
        null,
        tr('learn.summary', { n: s.length }) +
          (temps.length ? ' · ' + tr('learn.around', { t: Math.round(median(temps)) }) : '')
      )
    );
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
  return { goSignal, visitSignals, suggest, recordGo, current, offer, answer, clear, summary, MIN, KEY, ASKED };
})();
if (typeof module === 'object') module.exports = CharlyLearn;
