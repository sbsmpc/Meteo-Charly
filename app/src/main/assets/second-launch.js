'use strict';
/* #222 : au deuxième lancement, une seule fois, un écran qui accompagne le nouvel utilisateur.
   - Il a déjà des spots : « Ton carnet de route » (📍 J'y suis, Mes visites, tri par visite, goûts appris).
   - Il n'en a aucun : à quoi servent les spots, et comment en ajouter.
   Les utilisateurs déjà installés avant ce compteur ne le voient pas. Il attend que rien d'autre ne soit ouvert
   (notification touchée, lien partagé, accueil…) et n'insiste pas au-delà de 30 secondes. */
(() => {
  const COUNT = 'charly-launches',
    SEEN = 'charly-second-intro-seen';
  const n = (Number(store.get(COUNT, 0)) || 0) + 1;
  store.set(COUNT, n);
  // Premier passage du compteur sur une appli déjà utilisée (accueil fait ou spots présents) : pas pour eux.
  if (n === 1 && (store.get('charly-welcome-done') || SPOTS.length)) store.set(SEEN, true);
  if (n < 2 || store.get(SEEN, false)) return;

  let dlg = null;
  function done() {
    store.set(SEEN, true);
    dlg?.close();
  }
  const li = (icon, key) => {
    const item = h('li'),
      text = h('span');
    text.innerHTML = tr(key);
    item.append(h('span', null, icon), text);
    return item;
  };
  function build(withSpots) {
    dlg = h('dialog', 'spot-dialog welcome-dialog second-intro');
    dlg.id = 'secondIntro';
    dlg.dataset.variant = withSpots ? 'spots' : 'none';
    dlg.setAttribute('aria-labelledby', 'secondIntroTitle');
    const v = withSpots ? 'second.spots' : 'second.none',
      title = h('h2', null, tr(v + '.title'));
    title.id = 'secondIntroTitle';
    const list = h('ul', 'move-intro-steps');
    if (withSpots)
      list.append(
        li('🗂️', 'second.spots.1'),
        li('🗓️', 'second.spots.2'),
        li('🧠', 'second.spots.3'),
        li('📡', 'second.spots.4')
      );
    else
      list.append(
        li('🧭', 'second.none.1'),
        li('🚐', 'second.none.2'),
        li('📶', 'second.none.3'),
        li('📍', 'second.none.4')
      );
    const actions = h('div', 'welcome-actions');
    if (withSpots)
      actions.append(
        btn('primary', tr('second.spots.go'), () => {
          done();
          $('manageSpots')?.click();
          setTimeout(() => $('spotSortVisits')?.click(), 50);
        }),
        btn('welcome-later', tr('second.ok'), done)
      );
    else
      actions.append(
        btn('primary', tr('ui.welcomeAdd'), () => {
          done();
          Charly.newSpot?.();
        }),
        btn('', tr('ui.welcomeImport'), () => {
          done();
          if (window.CharlyBridge?.importGPX) window.CharlyBridge.importGPX();
          else $('manageSpots')?.click();
        }),
        btn('welcome-later', tr('ui.locLater'), done)
      );
    dlg.append(
      h('small', 'move-intro-kicker', tr(v + '.kicker')),
      title,
      h('p', null, tr(v + '.lead')),
      list,
      ...(withSpots ? [] : [h('p', 'second-intro-how', tr('second.none.how'))]),
      actions
    );
    dlg.addEventListener('cancel', e => {
      e.preventDefault();
      done();
    });
    document.body.append(dlg);
  }
  onBack(79, () => {
    if (!dlg?.open) return false;
    done();
    return true;
  });
  let tries = 0;
  function show() {
    if (store.get(SEEN, false)) return;
    // Quelque chose d'autre est ouvert (notification, lien, accueil, Bouger…) : on attend un peu, sans insister.
    if (document.querySelector('dialog[open]') || document.hidden) {
      if (++tries < 15) setTimeout(show, 2000);
      return;
    }
    build(SPOTS.some(d => !d.avoid));
    dlg.showModal();
    dlg.scrollTop = 0;
  }
  setTimeout(show, 1500);
  Charly.secondIntro = { show: () => (store.set(SEEN, false), (tries = 0), show()) };
})();
