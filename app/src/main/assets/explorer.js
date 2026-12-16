'use strict';
(() => {
  const menu = $('menuDialog'),
    context = $('contextDialog'),
    media = matchMedia('(prefers-color-scheme: dark)'),
    motion = matchMedia('(prefers-reduced-motion: reduce)');
  let theme = store.get('charly-theme', 'auto'),
    reduce = store.get('charly-reduce-motion', false);
  if (!['light', 'dark', 'auto'].includes(theme)) theme = 'auto';
  function applyTheme() {
    const dark = theme === 'dark' || (theme === 'auto' && media.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try {
      window.CharlyBridge?.appearance(dark);
    } catch {}
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]').content = dark ? '#102239' : '#1678bb';
    for (const b of document.querySelectorAll('[data-theme-choice]'))
      b.setAttribute('aria-pressed', String(b.dataset.themeChoice === theme));
  }
  function applyMotion() {
    document.body.classList.toggle('reduce-motion', reduce || motion.matches);
    $('reduceMotion').checked = reduce;
  }
  for (const b of document.querySelectorAll('[data-theme-choice]'))
    b.onclick = () => {
      theme = b.dataset.themeChoice;
      store.set('charly-theme', theme);
      applyTheme();
    };
  $('reduceMotion').onchange = () => {
    reduce = $('reduceMotion').checked;
    store.set('charly-reduce-motion', reduce);
    applyMotion();
  };
  media.addEventListener('change', applyTheme);
  motion.addEventListener('change', applyMotion);
  applyTheme();
  applyMotion();
  // 3.5 : taille du texte (zoom de texte de la WebView Android). La 3.4 forçait 100 % quelle que soit la
  // taille de police système ; le choix est désormais proposé, borné à 130 % pour préserver la mise en page.
  if (window.CharlyBridge?.textZoom) {
    let zoom = [100, 115, 130].includes(store.get('charly-text-zoom', 100)) ? store.get('charly-text-zoom', 100) : 100;
    const applyZoom = () => {
      try {
        window.CharlyBridge.textZoom(zoom);
      } catch {}
      for (const b of document.querySelectorAll('[data-text-zoom]'))
        b.setAttribute('aria-pressed', String(+b.dataset.textZoom === zoom));
    };
    for (const b of document.querySelectorAll('[data-text-zoom]'))
      b.onclick = () => {
        zoom = +b.dataset.textZoom;
        store.set('charly-text-zoom', zoom);
        applyZoom();
      };
    $('textSizeSetting').hidden = false;
    applyZoom();
  }
  $('menuOpen').onclick = () => menu.showModal();
  $('menuClose').onclick = () => menu.close();
  $('menuAbout').onclick = () => {
    menu.close();
    $('about').showModal();
  };
  $('exploreNav').onclick = () => {
    if (selected) closePlace();
    else if (sheetMode === 'immersive') setSheetMode('compact');
    else setSheetMode('immersive');
  };
  // 3.3 : toute la barre de saisie du panneau est glissable (et plus seulement la poignée de 84 px) ;
  // un grand geste saute directement de immersif à détaillé et inversement.
  const handle = $('handle'),
    grip = document.querySelector('.sheet-grip');
  let start = null,
    suppress = false;
  grip.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('.sheet-levels')) return;
    start = e.clientY;
    grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener('pointerup', e => {
    if (start === null) return;
    const dy = e.clientY - start;
    start = null;
    if (Math.abs(dy) < 24) return;
    suppress = true;
    const modes = ['immersive', 'compact', 'detail'],
      steps = Math.abs(dy) > 180 ? 2 : 1;
    setSheetMode(modes[Math.max(0, Math.min(2, modes.indexOf(sheetMode) + (dy < 0 ? steps : -steps)))]);
    setTimeout(() => (suppress = false), 300);
  });
  grip.addEventListener('pointercancel', () => (start = null));
  handle.addEventListener(
    'click',
    e => {
      if (suppress) {
        e.preventDefault();
        e.stopImmediatePropagation();
        suppress = false;
      }
    },
    true
  );
  function navState() {
    const id =
      $('spotManager').open || $('spotEditor').open
        ? 'manageSpots'
        : $('compareDialog').open
          ? 'compareOpen'
          : menu.open || $('travelDialog').open || $('layerDialog').open || $('about').open
            ? 'menuOpen'
            : 'exploreNav';
    for (const b of document.querySelectorAll('.bottom-nav button')) {
      if (b.id === id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
  }
  const observer = new MutationObserver(navState);
  for (const d of document.querySelectorAll('dialog'))
    observer.observe(d, { attributes: true, attributeFilter: ['open'] });
  Charly.spotContext = id => {
    const d = SPOTS.find(x => x.id === id);
    if (!d) return;
    $('contextName').textContent = d.name;
    const box = $('contextActions');
    box.replaceChildren();
    const action = (icon, label, fn) => {
      const b = btn('context-action', null, () => {
        context.close();
        fn();
      });
      b.append(h('span', null, icon), h('strong', null, label));
      box.append(b);
    };
    action('🌤️', 'Consulter la météo', () => selectSpot(SPOTS.findIndex(x => x.id === id)));
    action(d.favorite ? '★' : '☆', d.favorite ? 'Retirer des favoris' : 'Ajouter aux favoris', () => {
      Charly.toggleFavorite(id);
      status(d.favorite ? 'Favori retiré' : 'Favori ajouté', 2000);
    });
    if (!d.avoid) action('↗', 'Naviguer vers ce spot', () => navigateTo(d));
    action('▣', 'Copier les coordonnées GPS', () => copyCoordsWithStatus(d.lat, d.lon));
    const watched = store.get('charly-watched-spots', []).includes(id);
    action('🔔', watched ? 'Retirer de la surveillance dédiée' : 'Surveiller la météo', () => {
      const enabled = Charly.watchSpot(id);
      status(enabled ? 'Spot ajouté à la surveillance' : 'Surveillance dédiée retirée', 2500);
      if (enabled) $('travelOpen').click();
    });
    action('✎', 'Modifier le spot', () => Charly.editSpot(id));
    if (!context.open) context.showModal();
  };
  $('contextClose').onclick = () => context.close();
  onBack(30, () => {
    if (context.open) {
      context.close();
      return true;
    }
    if (menu.open) {
      menu.close();
      return true;
    }
    return false;
  });
  draw();
})();
