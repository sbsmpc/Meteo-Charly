'use strict';
/* #233 : en carte plein écran (Météo touché une 2e fois), la barre fond en une seule goutte « Bouger » en bas à
   droite. Un toucher fait jaillir Météo, Dormir, Eau et Plus en bulles liquides (metaball) ; retoucher la goutte,
   c'est Bouger. Chaque bulle « touche » l'onglet de la barre : mêmes écrans d'accueil qu'au premier toucher. */
(() => {
  const bar = document.querySelector('.bottom-nav.tabs');
  if (!bar) return;
  const ITEMS = [
    { tab: 'weather', id: 'exploreNav', label: 'nav.weather', color: '#f2a516' },
    { tab: 'night', id: 'nightOpen', label: 'nav.night', color: '#3f3a8c' },
    { tab: 'water', id: 'waterTab', label: 'nav.water', color: '#2386d1' },
    { tab: 'more', id: 'menuOpen', label: 'nav.more', color: '#5b6b80' }
  ];
  const root = h('div', 'jfab');
  root.id = 'jellyFab';
  root.hidden = true;
  const goo = h('span', 'jfab-goo');
  goo.setAttribute('aria-hidden', 'true');
  const main = h('button', 'jfab-main');
  main.type = 'button';
  main.id = 'jellyFabMain';
  main.setAttribute('aria-expanded', 'false');
  // La boussole de Bouger, reprise de la barre (jour et nuit).
  main.innerHTML = $('compareOpen').querySelector('.nav-move-bubble').innerHTML;
  // En éventail, de la gauche (180°) jusqu'au-dessus (270°), à 118 px du centre de la goutte.
  const place = (el, i) => {
    const a = ((180 + i * 30) * Math.PI) / 180;
    el.style.setProperty('--dx', (Math.cos(a) * 118).toFixed(1) + 'px');
    el.style.setProperty('--dy', (Math.sin(a) * 118).toFixed(1) + 'px');
  };
  const bubbles = ITEMS.map((it, i) => {
    const blob = h('i', 'jfab-blob');
    blob.style.setProperty('--i', i);
    blob.style.background = it.color;
    place(blob, i);
    goo.append(blob);
    const b = h('button', 'jfab-item');
    b.type = 'button';
    b.dataset.tab = it.tab;
    b.style.setProperty('--i', i);
    place(b, i);
    b.innerHTML = $(it.id).querySelector('svg').outerHTML;
    b.append(h('span', null, tr(it.label)));
    b.setAttribute('aria-label', tr(it.label));
    b.tabIndex = -1;
    b.onclick = () => {
      setOpen(false);
      $(it.id).click();
    };
    return b;
  });
  const mainBlob = h('i', 'jfab-blob jfab-blob-main');
  goo.append(mainBlob);
  root.append(goo, ...bubbles, main);
  document.body.append(root);

  let open = false;
  function setOpen(on) {
    open = on;
    root.classList.toggle('open', on);
    document.body.classList.toggle('fab-open', on);
    main.setAttribute('aria-expanded', String(on));
    main.setAttribute('aria-label', on ? tr('tabs.move.aria') : tr('fab.open'));
    for (const b of bubbles) b.tabIndex = on ? 0 : -1;
    root.classList.remove('jelly');
    void root.offsetWidth;
    root.classList.add('jelly');
  }
  main.onclick = () => {
    if (!open) return setOpen(true);
    setOpen(false);
    $('compareOpen').click(); // le rond reste Bouger
  };
  root.addEventListener('animationend', e => e.target === root && root.classList.remove('jelly'));
  // Toucher ailleurs ou Retour : les bulles rentrent.
  document.addEventListener(
    'pointerdown',
    e => {
      if (open && !root.contains(e.target)) setOpen(false);
    },
    true
  );
  onBack(76, () => {
    if (!open) return false;
    setOpen(false);
    return true;
  });

  // La goutte n'existe qu'en carte plein écran, sur Météo, sans fiche ouverte.
  function sync() {
    const b = document.body,
      on =
        b.dataset.sheet === 'immersive' &&
        (b.dataset.tab || 'weather') === 'weather' &&
        !b.classList.contains('has-place') &&
        !b.classList.contains('spot-picking');
    if (root.hidden === !on) return;
    root.hidden = !on;
    b.classList.toggle('fab-mode', on);
    if (!on && open) setOpen(false);
    if (on) main.setAttribute('aria-label', tr('fab.open'));
  }
  new MutationObserver(sync).observe(document.body, {
    attributes: true,
    attributeFilter: ['data-sheet', 'data-tab', 'class']
  });
  sync();
  Charly.jellyFab = {
    setOpen,
    sync,
    get open() {
      return open;
    }
  };
})();
