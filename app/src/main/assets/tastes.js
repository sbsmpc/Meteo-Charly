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
  function get() {
    const s = store.get(KEY, null) || {},
      t = +s.temp;
    return { temp: valid(t) ? Math.round(t) : legacy(), wind: WINDS.includes(s.wind) ? s.wind : 'normal' };
  }
  const set = patch => store.set(KEY, { ...get(), ...patch });

  // Réglages › Mes goûts météo
  const range = $('tasteTemp'),
    out = $('tasteTempValue');
  function sync() {
    const g = get();
    range.value = g.temp;
    out.textContent = g.temp + '°';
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
  return { get, set, WINDS, MIN, MAX };
})();
