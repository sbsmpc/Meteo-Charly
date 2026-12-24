'use strict';
/* #189 : « Bouge demain ! ». Le soir, Android (MoveHintJob) fait une seule requête météo groupée pour le dernier lieu
   connu et tes spots à portée, refait le calcul de Bouger pour demain et ne prévient que si Bouger dirait « Bouge ! ».
   Ici : le réglage (Plus › Réglages, désactivé par défaut), la config envoyée à Android, et le toucher de la
   notification, qui ouvre Bouger sur Demain. Aucun suivi GPS : le lieu est la dernière position que l'appli a eue. */
const CharlyMoveHint = (() => {
  const KEY = 'charly-move-hint',
    HOURS = [17, 18, 19, 20, 21],
    FRESH = 48 * 3600e3, // une position de plus de deux jours ne dit plus où tu dors
    MAX_SPOTS = 19, // + le lieu de départ : 20 lieux, une seule requête
    // #217 : comme Bouger, les aires intégrées s'ajoutent à tes spots. Tes spots les plus proches d'abord, mais au
    // moins 7 places pour les aires quand il y en a (et toutes s'il n'y a aucun spot).
    MIN_AIRES = 7;
  const prefs = () => ({ enabled: false, hour: 19, ...(store.get(KEY, {}) || {}) });

  /* Partie pure. trail : [{ lat, lon, t, kind }] (CharlyHeading) ; spots : SPOTS ; aires : [{ id, name, lat, lon }]. */
  function origin(trail, now) {
    const p = [...(trail || [])].reverse().find(x => x && x.kind !== 'goal' && Number.isFinite(x.lat));
    return p && now - p.t < FRESH ? { lat: p.lat, lon: p.lon, until: Math.round((p.t + FRESH) / 1000) } : null;
  }
  function config(p, from, spots, tastes, aires = []) {
    const near = list =>
      from
        ? (list || [])
            .filter(d => d && !d.avoid && Number.isFinite(d.lat) && Number.isFinite(d.lon))
            .map(d => ({ d, km: CharlyMove.distance(from, d) }))
            .filter(x => x.km >= 3 && x.km <= CharlyMove.MAX_KM)
            .sort((a, b) => a.km - b.km)
            .map(x => x.d)
        : [];
    const own = near(spots),
      pub = near(aires),
      nOwn = Math.min(own.length, Math.max(MAX_SPOTS - pub.length, MAX_SPOTS - MIN_AIRES)),
      place = (d, aire) => ({
        id: d.id,
        name: String(d.name || '').slice(0, 80),
        lat: d.lat,
        lon: d.lon,
        ...(aire ? { aire: true } : {})
      });
    const list = [
      ...own.slice(0, nOwn).map(d => place(d, false)),
      ...pub.slice(0, MAX_SPOTS - nOwn).map(d => place(d, true))
    ];
    return { enabled: !!p.enabled, hour: p.hour, temp: tastes.temp, wind: tastes.wind, origin: from, spots: list };
  }

  /* Partie téléphone. */
  const bridge = () => window.CharlyBridge;
  const available = () => typeof bridge()?.configureMoveHint === 'function';
  // Les aires intégrées, si Bouger les compare (puce « 🚐 + aires »), et une fois chargées.
  const aires = from => (from && Charly.move?.withAires && Charly.aires ? Charly.move.nearestAires(from) : []);
  const current = () => {
    const from = origin(CharlyHeading.trail(), Date.now());
    return config(prefs(), from, SPOTS, CharlyTastes.get(), aires(from));
  };
  // Envoyée tout de suite (l'autorisation des notifications ne fait pas attendre), puis de nouveau une fois les
  // aires chargées si elles manquaient.
  async function sync(request = false) {
    if (!available()) return;
    const send = ask => {
      try {
        bridge().configureMoveHint(JSON.stringify(current()), ask);
      } catch {}
    };
    send(request);
    const need =
      prefs().enabled &&
      Charly.move?.withAires &&
      Charly.aires &&
      !Charly.aires.places.length &&
      origin(CharlyHeading.trail(), Date.now());
    if (!need) return;
    try {
      await Charly.aires.load();
    } catch {
      return;
    }
    send(false);
    render();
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
      else if (!current().spots.length) text = tr('hint.noSpot');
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
  return { origin, config, sync, openFromNotification, HOURS, KEY, MIN_AIRES };
})();
