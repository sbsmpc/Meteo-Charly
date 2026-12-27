'use strict';
/* #233 : plus de barre en bas. La goutte « Bouger » est seule, en bas à droite (à gauche avec l'option « Bouton à
   gauche », pour les gauchers). Un toucher fait jaillir Météo, Dormir, Eau et Plus en bulles liquides (metaball) ;
   retoucher la goutte, ou la maintenir sans bouger, c'est Bouger. Chaque bulle « touche » le bouton d'onglet
   d'origine (gardé, invisible) : mêmes écrans d'accueil qu'au premier toucher. Une pastille dit l'onglet actif. */
(() => {
  const bar = document.querySelector('.bottom-nav.tabs');
  if (!bar) return;
  const HOLD = 450, // ms : maintien sans bouger = Bouger
    RADIUS = 136,
    LEFT = 'charly-fab-left';
  const ITEMS = [
    { tab: 'weather', id: 'exploreNav', label: 'nav.weather', color: '#f2a516', badge: '☀️' },
    { tab: 'night', id: 'nightOpen', label: 'nav.night', color: '#3f3a8c', badge: '🌙' },
    { tab: 'water', id: 'waterTab', label: 'nav.water', color: '#2386d1', badge: '💧' },
    { tab: 'more', id: 'menuOpen', label: 'nav.more', color: '#5b6b80' }
  ];
  document.body.classList.add('fab-nav'); // déjà dans la page (index.html) : rien ne clignote au lancement
  // La goutte est déjà dans la page ; on la crée seulement si elle manque.
  let root = $('jellyFab'),
    main = $('jellyFabMain');
  if (!root) {
    root = h('div', 'jfab');
    root.id = 'jellyFab';
    document.body.append(root);
  }
  if (!main) {
    main = h('button', 'jfab-main');
    main.type = 'button';
    main.id = 'jellyFabMain';
    main.setAttribute('aria-expanded', 'false');
    // La boussole de Bouger, reprise du bouton d'origine (jour et nuit).
    main.innerHTML = $('compareOpen').querySelector('.nav-move-bubble').innerHTML;
    root.append(main);
  }
  const goo = h('span', 'jfab-goo');
  goo.setAttribute('aria-hidden', 'true');
  let badge = main.querySelector('.jfab-badge');
  if (!badge) {
    badge = h('span', 'jfab-badge');
    badge.setAttribute('aria-hidden', 'true');
    main.append(badge);
  }
  // En éventail, de la gauche (180°) jusqu'au-dessus (270°) ; en miroir pour les gauchers.
  const place = (el, i) => {
    const a = ((180 + i * 30) * Math.PI) / 180;
    el.style.setProperty('--dx', (Math.cos(a) * RADIUS).toFixed(1) + 'px');
    el.style.setProperty('--dy', (Math.sin(a) * RADIUS).toFixed(1) + 'px');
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
  const scrim = h('div', 'jfab-scrim');
  scrim.setAttribute('aria-hidden', 'true');
  root.prepend(goo, ...bubbles); // sous la goutte
  root.before(scrim);

  let open = false;
  function jelly() {
    root.classList.remove('jelly');
    void root.offsetWidth;
    root.classList.add('jelly');
  }
  function setOpen(on) {
    open = on;
    root.classList.toggle('open', on);
    document.body.classList.toggle('fab-open', on);
    main.setAttribute('aria-expanded', String(on));
    main.setAttribute('aria-label', on ? tr('tabs.move.aria') : tr('fab.open'));
    for (const b of bubbles) b.tabIndex = on ? 0 : -1;
    jelly();
  }
  const go = () => {
    setOpen(false);
    $('compareOpen').click(); // le rond reste Bouger (ou « Partir » la nuit)
  };
  // Toucher : ouvre les bulles ; retoucher : Bouger. Maintenir sans bouger : Bouger directement.
  let hold = 0,
    held = false,
    start = null;
  main.addEventListener('pointerdown', e => {
    held = false;
    start = { x: e.clientX, y: e.clientY };
    clearTimeout(hold);
    root.classList.add('holding');
    hold = setTimeout(() => {
      held = true;
      root.classList.remove('holding');
      navigator.vibrate?.(15);
      go();
    }, HOLD);
  });
  const cancelHold = () => {
    clearTimeout(hold);
    root.classList.remove('holding');
  };
  main.addEventListener('pointermove', e => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancelHold();
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) main.addEventListener(t, cancelHold);
  main.addEventListener('contextmenu', e => e.preventDefault());
  main.onclick = () => {
    if (held) return void (held = false); // le maintien a déjà lancé Bouger
    if (!open) setOpen(true);
    else go();
  };
  root.addEventListener('animationend', e => e.target === main && root.classList.remove('jelly'));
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

  // Retour du test : sur Météo, la pastille suit le critère du calque (Temp., Pluie, Vent, Rafales, Nuages).
  // (💧 reste à Eau : la pluie prend 🌧️.)
  const LAYER_BADGE = { weather: '☀️', temperature: '🌡️', rain: '🌧️', wind: '🍃', gust: '💨', cloud: '☁️' };
  // La pastille de l'onglet actif, et la bulle de l'onglet marquée.
  function mark() {
    const tab = document.body.dataset.tab || 'weather',
      it = ITEMS.find(x => x.tab === tab),
      layer = $('exploreNav').dataset.layer || 'weather';
    // La bulle Météo reprend l'icône du calque, comme le bouton d'origine.
    const wxIcon = bubbles[0].querySelector('svg'),
      navIcon = $('exploreNav').querySelector('svg');
    if (wxIcon && navIcon && wxIcon.innerHTML !== navIcon.innerHTML) wxIcon.innerHTML = navIcon.innerHTML;
    badge.textContent = tab === 'weather' ? LAYER_BADGE[layer] || '☀️' : it?.badge || '';
    badge.hidden = !it?.badge;
    root.dataset.tab = tab;
    for (const b of bubbles)
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
  }
  new MutationObserver(mark).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
  new MutationObserver(mark).observe($('exploreNav'), { attributes: true, attributeFilter: ['data-layer'] });
  mark();

  // Option « Bouton à gauche » (Réglages) : la goutte et la card échangent leur place.
  const box = $('fabLeft');
  function side() {
    const left = store.get(LEFT, false) === true;
    document.body.classList.toggle('fab-left', left);
    if (box) box.checked = left;
  }
  if (box)
    box.onchange = () => {
      store.set(LEFT, box.checked);
      side();
    };
  side();
  main.setAttribute('aria-label', tr('fab.open'));
  Charly.jellyFab = {
    setOpen,
    side,
    get open() {
      return open;
    }
  };
})();
