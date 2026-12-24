'use strict';
/* #176 : au premier toucher sur le bouton Météo, un accueil explique qu'il suit le calque choisi
   (icône du bouton, critère en grand dans la fiche, frise des heures). Il ne revient plus ensuite.
   #219 : ce premier toucher ouvre maintenant les calques eux-mêmes (avec un mot d'accueil) ; cet écran reste
   disponible (Charly.wxIntro.open). */
(() => {
  const dlg = $('wxIntro'),
    SEEN = 'charly-wx-intro-seen';
  function cards() {
    // Exemples dans la langue de l'app : vent, pluie, solaire (les couleurs des pastilles de Calques).
    const card = (cls, value, note) => {
      const c = h('div', cls);
      c.append(h('strong', null, value), note);
      return c;
    };
    $('wxIntroCards').replaceChildren(
      card('wind', '31 km/h', tr('app.windFrom', { dir: WeatherLayers.cardinal(315) })),
      card('rain', '70 %', hhmm(14) + '–' + hhmm(17)),
      card('solar', CharlyI18n.num(1.5, { minimumFractionDigits: 1 }) + ' kWh', tr('wxIntro.today'))
    );
  }
  function open() {
    if (dlg.open) return;
    cards();
    dlg.showModal();
    dlg.scrollTop = 0;
  }
  function done() {
    store.set(SEEN, true);
    if (dlg.open) dlg.close();
  }
  $('wxIntroGo').onclick = done;
  dlg.querySelector('[data-help]').addEventListener('click', () => store.set(SEEN, true));
  dlg.addEventListener('cancel', e => {
    e.preventDefault();
    done();
  });
  onBack(82, () => {
    if (!dlg.open) return false;
    done();
    return true;
  });
  // Premier toucher volontaire sur Météo (pas au lancement). Déjà sur Météo, ce toucher ne replie pas la carte :
  // il ouvre seulement l'accueil. Depuis un autre onglet, on revient d'abord sur Météo.
  document.querySelector('.bottom-nav').addEventListener(
    'click',
    e => {
      if (!e.target.closest('#exploreNav') || store.get(SEEN, false)) return;
      if ((document.body.dataset.tab || 'weather') === 'weather') {
        e.preventDefault();
        e.stopPropagation();
      }
      // #219 : plutôt qu'un écran qui en parle, les calques eux-mêmes, avec un mot d'accueil.
      store.set(SEEN, true);
      setTimeout(() => (Charly.openLayers ? Charly.openLayers({ welcome: true }) : open()), 0);
    },
    true
  );
  Charly.wxIntro = { open };
})();
