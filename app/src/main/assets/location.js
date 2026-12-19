'use strict';
/* 4.2 (#51) : au premier lancement, un écran explique pourquoi Charly a besoin de la position avant la question
   d'Android. « Plus tard » ou un refus mènent à un écran qui dit comment l'activer ensuite ; deux refus (Android ne
   redemande plus) mènent à un écran qui ouvre les réglages de l'app.
   4.2 (#52) : si la position est autorisée, la carte s'ouvre sur toi à chaque démarrage. */
(() => {
  const dlg = $('locIntro'),
    DONE = 'charly-loc-intro-done',
    bridge = () => window.CharlyBridge;
  let pending = false,
    userMoved = false;

  /** État de l'autorisation : granted, prompt (jamais demandée), denied (refusée, Android peut redemander),
   *  blocked (Android ne redemande plus) ou unknown. */
  async function permission() {
    const b = bridge();
    if (b?.locationState)
      try {
        return String(b.locationState());
      } catch {
        /* pont absent ou ancien : on se rabat sur le navigateur */
      }
    try {
      const s = (await navigator.permissions.query({ name: 'geolocation' })).state;
      // Un navigateur ne redemande pas une position refusée : c'est l'équivalent du « bloqué » d'Android.
      return s === 'denied' ? 'blocked' : s;
    } catch {
      return store.get('charly-geo-ok', false) ? 'granted' : 'unknown';
    }
  }

  /** Position trouvée : le camping-car sur la carte, un point pour le cap, et la météo du lieu. */
  function found(pos, opt = {}) {
    const lat = pos.coords.latitude,
      lon = pos.coords.longitude;
    showUser(lat, lon);
    CharlyHeading.record(lat, lon);
    store.set('charly-geo-ok', true);
    selectPlace({ name: 'Ma position', sub: 'Ici et maintenant', lat, lon, kind: 'me' }, opt);
  }

  function show(step) {
    for (const id of ['locAsk', 'locDenied', 'locBlocked']) $(id).hidden = id !== step;
    for (const b of dlg.querySelectorAll('button')) b.disabled = false;
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
    (step === 'locAsk' ? $('locAllow') : dlg.querySelector('#' + step + ' .primary')).focus();
  }

  function finish() {
    store.set(DONE, true);
    if (dlg.open) dlg.close();
    if (!pending) return;
    pending = false;
    Charly.showWelcome?.();
  }

  $('locAllow').onclick = () => {
    for (const b of dlg.querySelectorAll('button')) b.disabled = true;
    $('locAllow').textContent = '📍 Je cherche où tu es…';
    navigator.geolocation.getCurrentPosition(
      pos => {
        $('locAllow').textContent = '📍 Autoriser la localisation';
        finish();
        found(pos);
      },
      async err => {
        $('locAllow').textContent = '📍 Autoriser la localisation';
        if (err.code !== 1) {
          // Autorisée, mais pas de signal pour l'instant : la carte se recentrera au prochain démarrage.
          finish();
          status('Position introuvable pour l’instant · le bouton ◎ réessaiera', 5000);
          return;
        }
        show((await permission()) === 'blocked' ? 'locBlocked' : 'locDenied');
      },
      { enableHighAccuracy: false, timeout: 20000, maximumAge: 300000 }
    );
  };
  $('locLater').onclick = () => show('locDenied');
  $('locOk').onclick = finish;
  $('locWithout').onclick = finish;
  $('locSettings').onclick = () => {
    bridge()?.openAppSettings?.();
    finish();
  };
  dlg.addEventListener('cancel', e => {
    e.preventDefault();
    finish();
  });
  onBack(78, () => {
    if (!dlg.open) return false;
    finish();
    return true;
  });

  /** Le bouton ◎ a essuyé un refus : si Android ne redemandera plus, l'écran « bloquée » mène aux réglages. */
  async function refused() {
    if ((await permission()) === 'blocked') show('locBlocked');
    else status('Position refusée · touche ◎ pour qu’Android te la redemande', 5000);
  }

  /** Retours 4.3 : le bouton ◎ sans autorisation (jamais donnée, refusée, ou retirée dans les réglages d'Android)
   *  remontre l'écran d'explication avant la question d'Android. Une autorisation retirée à la main ressemble à un
   *  refus définitif pour l'app : on passe donc toujours par « Autoriser », qui mène aux réglages si Android se tait.
   *  Renvoie true si l'écran a pris la main. */
  async function askAgain() {
    const state = await permission();
    if (state === 'granted' || state === 'unknown') return false;
    show(state === 'blocked' && !bridge()?.locationState ? 'locBlocked' : 'locAsk');
    return true;
  }

  /** #52 : au démarrage, la carte va sur toi si la position est déjà autorisée (sans jamais poser de question),
   *  sauf si tu as déjà bougé la carte ou ouvert autre chose entre-temps. */
  let centered = false;
  async function centerAtStart() {
    if (centered) return;
    centered = true;
    if (!navigator.geolocation || dlg.open || (await permission()) !== 'granted') return;
    navigator.geolocation.getCurrentPosition(
      pos => {
        if (userMoved || dlg.open || activeUniverse() || selected?.kind === 'me') return;
        found(pos);
      },
      () => {},
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 10 * 60e3 }
    );
  }
  map?.on('movestart', e => {
    if (e.originalEvent) userMoved = true;
  });

  Charly.location = { permission, refused, askAgain, centerAtStart, found, show };
  if (Charly.mapIsReady) centerAtStart();

  // Premier lancement : l'accueil des spots (welcome.js) attend la fin de cet écran.
  if (!store.get(DONE, false) && !store.get('charly-geo-ok', false) && navigator.geolocation) {
    pending = true;
    Charly.locIntroPending = true;
    permission().then(state => {
      if (state === 'granted') {
        store.set(DONE, true);
        pending = false;
        Charly.locIntroPending = false;
        Charly.showWelcome?.();
      } else show('locAsk');
    });
  }
})();
