'use strict';
/* #189 : « Bouge demain ! ». Le soir, Android (MoveHintJob) fait une seule requête météo groupée pour le dernier lieu
   connu et tes spots à portée, refait le calcul de Bouger pour demain et ne prévient que si Bouger dirait « Bouge ! ».
   Ici : le réglage (Plus › Réglages, désactivé par défaut), la config envoyée à Android, et le toucher de la
   notification, qui ouvre Bouger sur Demain. Aucun suivi GPS : le lieu est la dernière position que l'appli a eue. */
const CharlyMoveHint = (() => {
  const KEY = 'charly-move-hint',
    HOURS = [17, 18, 19, 20, 21],
    FRESH = 48 * 3600e3, // une position de plus de deux jours ne dit plus où tu dors
    MAX_SPOTS = 19; // + le lieu de départ : 20 lieux, une seule requête
  const prefs = () => ({ enabled: false, hour: 19, ...(store.get(KEY, {}) || {}) });

  /* Partie pure. trail : [{ lat, lon, t, kind }] (CharlyHeading) ; spots : SPOTS. */
  function origin(trail, now) {
    const p = [...(trail || [])].reverse().find(x => x && x.kind !== 'goal' && Number.isFinite(x.lat));
    return p && now - p.t < FRESH ? { lat: p.lat, lon: p.lon, until: Math.round((p.t + FRESH) / 1000) } : null;
  }
  function config(p, from, spots, tastes) {
    const near = from
      ? (spots || [])
          .filter(d => d && !d.avoid && Number.isFinite(d.lat) && Number.isFinite(d.lon))
          .map(d => ({ d, km: CharlyMove.distance(from, d) }))
          .filter(x => x.km >= 3 && x.km <= CharlyMove.MAX_KM)
          .sort((a, b) => a.km - b.km)
          .slice(0, MAX_SPOTS)
          .map(({ d }) => ({ id: d.id, name: String(d.name || '').slice(0, 80), lat: d.lat, lon: d.lon }))
      : [];
    return { enabled: !!p.enabled, hour: p.hour, temp: tastes.temp, wind: tastes.wind, origin: from, spots: near };
  }

  /* Partie téléphone. */
  const bridge = () => window.CharlyBridge;
  const available = () => typeof bridge()?.configureMoveHint === 'function';
  function sync(request = false) {
    if (!available()) return;
    try {
      const c = config(prefs(), origin(CharlyHeading.trail(), Date.now()), SPOTS, CharlyTastes.get());
      bridge().configureMoveHint(JSON.stringify(c), request);
    } catch {}
  }
  const section = $('moveHintSetting'),
    box = $('moveHintEnabled'),
    hour = $('moveHintHour'),
    state = $('moveHintState');
  section.hidden = !available();
  for (const h of HOURS) hour.append(new Option(CharlyI18n.clock(h), String(h)));
  function render() {
    const p = prefs();
    box.checked = p.enabled;
    hour.value = String(p.hour);
    hour.disabled = !p.enabled;
    let text = '';
    if (p.enabled) {
      const blocked = bridge()?.notificationsAllowed && !bridge().notificationsAllowed();
      if (blocked) text = tr('hint.blocked');
      else if (!origin(CharlyHeading.trail(), Date.now())) text = tr('hint.noPlace');
      else if (!config(p, origin(CharlyHeading.trail(), Date.now()), SPOTS, CharlyTastes.get()).spots.length)
        text = tr('hint.noSpot');
    }
    state.textContent = text;
    state.hidden = !text;
  }
  box.onchange = () => {
    store.set(KEY, { ...prefs(), enabled: box.checked });
    sync(box.checked); // allumer demande l'autorisation des notifications (Android 13+)
    render();
  };
  hour.onchange = () => {
    store.set(KEY, { ...prefs(), hour: +hour.value });
    sync();
  };
  $('settingsDialog').addEventListener('toggle', render);
  // Mettre à jour en quittant l'appli : derniers spots, dernière position, goûts.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) sync();
    else openFromNotification();
  });
  // La notification touchée : Bouger sur Demain (ou Aujourd'hui si on la touche le lendemain).
  function openFromNotification() {
    let p = null;
    try {
      p = JSON.parse(bridge()?.takeMoveHint?.() || 'null');
    } catch {}
    if (!p || typeof p.date !== 'string') return false;
    const when = p.date === isoDay(1) ? 1 : p.date === isoDay(0) ? 0 : null;
    if (when == null) return false; // trop ancienne
    for (const d of document.querySelectorAll('dialog[open]')) if (d.id !== 'compareDialog') d.close();
    Charly.move.open('sun', false, { when });
    return true;
  }
  render();
  sync();
  openFromNotification();
  return { origin, config, sync, openFromNotification, HOURS, KEY };
})();
