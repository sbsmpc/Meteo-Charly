'use strict';
/* #193 : « Mes goûts météo », gardés sur le téléphone. Température idéale (10 à 32°, 22° par défaut) et tolérance
   au vent. Bouger s'en sert pour noter les heures (critère douceur, part « calme » de chaque heure). L'ancienne
   préférence 3.4 (charly-compare-prefs.temp), qui n'était plus réglable, sert de valeur de départ. */
const CharlyTastes = (() => {
  const KEY = 'charly-tastes',
    WINDS = ['low', 'normal', 'high'],
    MIN = 10,
    MAX = 32;
  const valid = t => Number.isFinite(t) && t >= MIN && t <= MAX;
  const legacy = () => {
    const t = +store.get('charly-compare-prefs', {})?.temp;
    return valid(t) ? Math.round(t) : 22;
  };
  // #232 : hiver (déc.–févr.), printemps, été, automne.
  const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
  const seasonOf = (d = new Date()) => SEASONS[Math.floor(((d.getMonth() + 1) % 12) / 3)];
  function raw() {
    const s = store.get(KEY, null) || {},
      t = +s.temp,
      seasons = {};
    for (const k of SEASONS) if (valid(+s.seasons?.[k])) seasons[k] = Math.round(+s.seasons[k]);
    return {
      base: valid(t) ? Math.round(t) : legacy(),
      wind: WINDS.includes(s.wind) ? s.wind : 'normal',
      bySeason: s.bySeason === true && Object.keys(seasons).length > 0,
      seasons
    };
  }
  // Le détail : la température idéale d'aujourd'hui (celle de la saison si Charly suit les saisons), et les saisons.
  function info(d = new Date()) {
    const r = raw(),
      season = seasonOf(d),
      temp = r.bySeason && r.seasons[season] != null ? r.seasons[season] : r.base;
    return { temp, wind: r.wind, bySeason: r.bySeason, seasons: r.seasons, base: r.base, season };
  }
  // Ce que Bouger utilise : { temp, wind }, comme avant.
  function get(d = new Date()) {
    const { temp, wind } = info(d);
    return { temp, wind };
  }
  function set(patch) {
    const r = raw(),
      next = { temp: r.base, wind: r.wind, bySeason: r.bySeason, seasons: r.seasons };
    if ('bySeason' in patch) next.bySeason = !!patch.bySeason;
    if ('temp' in patch) {
      // Le curseur règle la saison en cours quand Charly suit les saisons.
      if (next.bySeason) next.seasons = { ...r.seasons, [seasonOf()]: patch.temp };
      else next.temp = patch.temp;
    }
    if ('wind' in patch) next.wind = patch.wind;
    if ('seasons' in patch) next.seasons = { ...patch.seasons };
    // Sans saisons, on garde la forme d'avant ({ temp, wind }).
    if (!next.bySeason && !Object.keys(next.seasons).length) {
      delete next.bySeason;
      delete next.seasons;
    }
    store.set(KEY, next);
  }

  // Réglages › Mes goûts météo
  const range = $('tasteTemp'),
    out = $('tasteTempValue');
  const seasonsEl = $('tasteSeasons');
  function sync() {
    const g = info();
    range.value = g.temp;
    out.textContent = g.temp + '°';
    // #232 : selon la saison, les quatre valeurs et le retour à une seule température.
    if (seasonsEl) {
      seasonsEl.hidden = !g.bySeason;
      seasonsEl.replaceChildren();
      if (g.bySeason) {
        seasonsEl.append(
          h(
            'span',
            null,
            tr('tastes.bySeason', { season: tr('season.' + g.season) }) +
              ' · ' +
              SEASONS.map(k => tr('season.' + k) + ' ' + (g.seasons[k] ?? g.base) + '°').join(' · ')
          ),
          btn('learn-clear', tr('tastes.oneTemp'), () => {
            set({ bySeason: false, temp: get().temp });
            sync();
          })
        );
      }
    }
    document
      .querySelectorAll('[data-wind-choice]')
      .forEach(b => b.setAttribute('aria-pressed', String(b.dataset.windChoice === g.wind)));
  }
  range.oninput = () => (out.textContent = range.value + '°');
  range.onchange = () => {
    set({ temp: +range.value });
    sync();
  };
  document.querySelectorAll('[data-wind-choice]').forEach(
    b =>
      (b.onclick = () => {
        set({ wind: b.dataset.windChoice });
        sync();
      })
  );
  $('settingsDialog').addEventListener('toggle', sync);
  sync();
  return { get, info, set, seasonOf, SEASONS, WINDS, MIN, MAX };
})();
