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
    Charly.dock?.render();
    blob();
  }
  /* #233 : la goutte suit l'onglet actif ; en route, elle s'étire comme une gelée (jelly), puis rebondit. */
  let blobX = null;
  function blob() {
    const el = bar.querySelector('.nav-blob'),
      b = bar.querySelector('[data-tab][aria-current="page"]');
    if (!el || !b) return;
    const r = b.getBoundingClientRect(),
      o = bar.getBoundingClientRect();
    if (!r.width) return;
    const x = r.left - o.left + r.width / 2;
    bar.style.setProperty('--blob-x', x.toFixed(1) + 'px');
    bar.style.setProperty('--blob-w', Math.min(r.width - 6, 64).toFixed(1) + 'px');
    bar.dataset.active = tab;
    const f = $('compareOpen').getBoundingClientRect();
    if (f.width) bar.style.setProperty('--fab-x', (f.left - o.left + f.width / 2).toFixed(1) + 'px');
    if (blobX != null && Math.abs(x - blobX) > 4) {
      el.classList.remove('jelly');
      void el.offsetWidth;
      el.classList.add('jelly');
    }
    blobX = x;
  }
  addEventListener('resize', () => requestAnimationFrame(blob));
  // Un toucher : le bouton tremble comme une gelée.
  bar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    b.classList.remove('wobble');
    void b.offsetWidth;
    b.classList.add('wobble');
  });
  bar.addEventListener('animationend', e => e.target.classList.remove('wobble', 'jelly'));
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

  /* #233 : glisser le doigt sur la barre change d'onglet (vers la gauche : l'onglet de droite). Le premier
     changement fait exactement ce que fait le premier toucher (mêmes écrans d'accueil) : on « touche » l'onglet. */
  const ORDER = [...bar.querySelectorAll('[data-tab]')];
  let start = null,
    swallow = 0;
  bar.addEventListener(
    'pointerdown',
    e => {
      start = e.isPrimary ? { x: e.clientX, y: e.clientY, t: Date.now() } : null;
    },
    { passive: true }
  );
  bar.addEventListener('pointercancel', () => (start = null));
  function swipe(dx) {
    const i = ORDER.findIndex(b => b.dataset.tab === tab),
      next = ORDER[Math.max(0, Math.min(ORDER.length - 1, (i < 0 ? 0 : i) + (dx < 0 ? 1 : -1)))];
    if (!next || next.dataset.tab === tab) return false;
    next.click();
    bar.classList.remove('swiped-left', 'swiped-right');
    void bar.offsetWidth;
    bar.classList.add(dx < 0 ? 'swiped-left' : 'swiped-right');
    return true;
  }
  bar.addEventListener('pointerup', e => {
    const s = start;
    start = null;
    if (!s) return;
    const dx = e.clientX - s.x,
      dy = e.clientY - s.y;
    if (Math.abs(dx) < 45 || Math.abs(dx) < 1.5 * Math.abs(dy) || Date.now() - s.t > 800) return;
    if (swipe(dx)) swallow = Date.now(); // le « clic » qui suit le glissé n'ouvre pas l'onglet de départ
  });
  window.addEventListener(
    'click',
    e => {
      if (swallow && Date.now() - swallow < 450 && bar.contains(e.target) && e.isTrusted) {
        swallow = 0;
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  );
  Charly.swipeTab = swipe;

  /* #233 : le dock contextuel. Quelques raccourcis propres à l'onglet, posés sur un îlot au-dessus de la barre :
     Météo : Mes spots, Ajouter un spot ici. Partout : la destination (🎯 J'y vais). */
  const dock = $('contextDock'),
    dockActions = $('contextDockActions');
  const chip = (label, fn) => btn('dock-chip', label, fn);
  function renderDock() {
    if (!dock) return;
    const list = [];
    if (tab === 'weather') {
      list.push(chip(tr('dock.spots'), () => $('manageSpots').click()));
      if (Charly.addSpotAt)
        list.push(
          chip(tr('dock.addHere'), () => {
            const c = map?.getCenter?.();
            if (c) Charly.addSpotAt(+c.lat.toFixed(5), +c.lng.toFixed(5));
          })
        );
    }
    dockActions.replaceChildren(...list);
    const pill = $('goalPill'),
      on = list.length > 0 || (pill && !pill.hidden);
    dock.hidden = !on;
    document.body.classList.toggle('has-dock', on);
    dock.dataset.tab = tab;
  }
  Charly.dock = { render: renderDock };

  // 4.6 : la nuit, Bouger devient « Partir » (van phares allumés) ; vérifié chaque minute.
  const nightHours = (d = new Date()) => d.getHours() >= 21 || d.getHours() < 6;
  function syncHours() {
    const on = nightHours();
    document.body.classList.toggle('night-hours', on);
    $('compareOpen').setAttribute('aria-label', on ? tr('tabs.leave.aria') : tr('tabs.move.aria'));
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
