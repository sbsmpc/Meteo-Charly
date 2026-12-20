'use strict';
/* 4.0 : une seule barre, quatre questions.
   Météo · Dormir (« Où dort-on ce soir ? ») · Eau (le plus proche d'abord) · Bouger (meilleur temps).
   Chaque onglet répond sans bouton « Rechercher » ; la barre reste visible et l'app rouvre sur le dernier onglet. */
(() => {
  const TABS = ['weather', 'night', 'water', 'move'];
  const bar = document.querySelector('.bottom-nav'),
    menu = $('menuDialog');
  let tab = 'weather',
    switching = false;

  function current() {
    if (Charly.night?.isOpen) return 'night';
    if (Charly.move?.isOpen) return Charly.move.want === 'water' ? 'water' : 'move';
    return 'weather';
  }
  function mark() {
    tab = current();
    document.body.dataset.tab = tab;
    for (const b of bar.querySelectorAll('[data-tab]'))
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    if (!switching) store.set('charly-tab', tab);
  }
  function show(next) {
    switching = true;
    try {
      if (next !== 'night' && Charly.night?.isOpen) Charly.night.close();
      if ((next === 'weather' || next === 'night') && Charly.move?.isOpen) Charly.move.close();
      if (next === 'weather') {
        // Un nouveau toucher sur Météo, déjà actif : agrandit la carte ou rouvre les prévisions.
        if (tab === 'weather') {
          if (selected) closePlace();
          else setSheetMode(sheetMode === 'immersive' ? 'compact' : 'immersive');
        } else if (activeUniverse()) Charly.chooseLayer?.('weather');
      } else if (next === 'night') {
        // #27 : toucher de nouveau Dormir réduit ou agrandit le panneau.
        if (!Charly.night.isOpen) Charly.night.open();
        else Charly.night.toggleSize();
      } else if (next === 'water' || next === 'move') {
        const want = next === 'water' ? 'water' : 'sun';
        // Toucher de nouveau l'onglet relance le calcul (la météo a pu changer) et, #55, déplie le panneau réduit.
        if (tab === next && Charly.move.isOpen && Charly.move.reduced) Charly.move.setReduced(false, false);
        // 4.6 : de 21 h à 6 h, le bouton central « Partir » ouvre directement le départ de nuit (#93).
        Charly.move.open(want, next === 'move' && nightHours());
      }
    } finally {
      switching = false;
      mark();
    }
  }
  for (const b of bar.querySelectorAll('[data-tab]'))
    b.onclick = e => {
      e.preventDefault();
      show(b.dataset.tab);
    };
  Charly.showTab = show;

  // 4.6 : la nuit, Bouger devient « Partir » (van phares allumés) ; vérifié chaque minute.
  const nightHours = (d = new Date()) => d.getHours() >= 21 || d.getHours() < 6;
  function syncHours() {
    const on = nightHours();
    document.body.classList.toggle('night-hours', on);
    $('compareOpen').setAttribute(
      'aria-label',
      on ? 'Partir : le lieu de nuit le plus proche' : 'Bouger : je bouge ou je reste ?'
    );
  }
  syncHours();
  setInterval(syncHours, 60e3);
  // « Plus » s'allume tant que le menu est ouvert.
  new MutationObserver(() => $('menuOpen').setAttribute('aria-expanded', String(menu.open))).observe(menu, {
    attributes: true,
    attributeFilter: ['open']
  });

  // Fermer un panneau (✕, retour Android) ramène sur Météo : on suit l'état réel plutôt que les clics.
  new MutationObserver(mark).observe($('nightPanel'), { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(mark).observe($('compareDialog'), { attributes: true, attributeFilter: ['open', 'data-want'] });
  // Panneau non modal : Échap le ferme comme avant.
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && Charly.move?.isOpen && !document.querySelector('dialog[open]:modal')) Charly.move.close();
  });

  // ☰ : « Mes spots » vit maintenant dans le menu ; le menu se referme avant d'ouvrir le gestionnaire.
  $('manageSpots').addEventListener('click', () => menu.open && menu.close(), true);

  // Dernier onglet utilisé, rouvert une fois la carte prête.
  const saved = store.get('charly-tab', 'weather');
  mark();
  if (saved !== 'weather' && TABS.includes(saved)) {
    let tries = 0;
    const later = setInterval(() => {
      if ((typeof map !== 'undefined' && map?.loaded?.()) || ++tries > 40) {
        clearInterval(later);
        if (typeof map !== 'undefined' && map && current() === 'weather') show(saved);
      }
    }, 250);
  }
})();
