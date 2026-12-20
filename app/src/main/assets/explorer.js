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
  // #134 : les réglages (apparence, langue, carte et animations, taille du texte) ont leur propre écran.
  const settings = $('settingsDialog'),
    label = el => (el?.textContent || '').replace(/^[^\p{L}]+|^A\s+/u, '').trim();
  $('settingsOpen').onclick = () => {
    menu.close();
    settings.showModal();
  };
  $('settingsClose').onclick = () => settings.close();
  function settingsSummary() {
    const lang = $('langSelect'),
      parts = [label(document.querySelector('[data-theme-choice][aria-pressed=true]'))];
    if (!$('langSetting').hidden && lang.value) parts.push(label(lang.selectedOptions[0]).split(' · ')[0]);
    const size = label(document.querySelector('[data-text-zoom][aria-pressed=true]'));
    if (!$('textSizeSetting').hidden && size)
      parts.push(tr('settings.textSummary', { size: size.toLocaleLowerCase() }));
    $('settingsSummary').textContent = parts.filter(Boolean).join(' · ');
  }
  $('menuOpen').onclick = () => {
    settingsSummary();
    menu.showModal();
  };
  $('menuClose').onclick = () => menu.close();
  $('menuAbout').onclick = () => {
    menu.close();
    openAbout();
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
    action('🌤️', tr('ctx.weather'), () => selectSpot(SPOTS.findIndex(x => x.id === id)));
    action(d.favorite ? '★' : '☆', d.favorite ? tr('ctx.unfavorite') : tr('ctx.favorite'), () => {
      Charly.toggleFavorite(id);
      status(d.favorite ? tr('ctx.unfavorited') : tr('ctx.favorited'), 2000);
    });
    if (!d.avoid) action('↗', tr('ctx.navigate'), () => navigateTo(d));
    action('▣', tr('ctx.copy'), () => copyCoordsWithStatus(d.lat, d.lon));
    action('📤', tr('ctx.share'), () => sharePlace(d)); // #35
    const watched = store.get('charly-watched-spots', []).includes(id);
    action('🔔', watched ? tr('ctx.unwatch') : tr('ctx.watch'), () => {
      const enabled = Charly.watchSpot(id);
      status(enabled ? tr('ctx.watched') : tr('ctx.unwatched'), 2500);
      if (enabled) $('travelOpen').click();
    });
    action('✎', tr('ctx.edit'), () => Charly.editSpot(id));
    if (!context.open) context.showModal();
  };
  $('contextClose').onclick = () => context.close();
  onBack(30, () => {
    if (context.open) {
      context.close();
      return true;
    }
    if (settings.open) {
      settings.close();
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
