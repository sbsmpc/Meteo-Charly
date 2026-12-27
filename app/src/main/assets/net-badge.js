'use strict';
/* #228 : sans réseau (ou météo injoignable), une pastille sous la barre de recherche le dit, tant que ça dure :
   « 📴 Hors ligne · prévisions du 26 déc. 14:05 ». La toucher explique ce qui marche sans réseau et ce qui ne marche
   pas. Elle ne bloque rien et ne cache ni la carte ni les boutons. Au retour du réseau : elle s'efface, et la météo
   se met à jour. */
(() => {
  let unreachable = false,
    dlg = null;
  const badge = h('button', 'net-badge');
  badge.type = 'button';
  badge.id = 'netBadge';
  badge.hidden = true;
  document.querySelector('header.top')?.append(badge);

  // L'heure de la plus récente prévision en mémoire (hors ligne comprise).
  function newest() {
    let at = 0;
    for (const r of cached.values()) if (r?.at > at) at = r.at;
    return at;
  }
  function when(at) {
    const d = new Date(at),
      today = new Date().toDateString() === d.toDateString(),
      hm = CharlyI18n.clock(d.getHours(), d.getMinutes());
    if (today) return hm;
    return d.toLocaleDateString(CharlyI18n.locale, { day: 'numeric', month: 'short' }) + ' ' + hm;
  }
  const offline = () => navigator.onLine === false;
  function render() {
    const off = offline(),
      on = off || unreachable;
    document.body.classList.toggle('net-off', on);
    badge.hidden = !on;
    if (!on) return;
    const at = newest(),
      k = off ? 'net.offline' : 'net.unreachable';
    badge.textContent = at ? tr(k, { when: when(at) }) : tr(k + '.none');
    badge.setAttribute('aria-label', badge.textContent + ' · ' + tr('net.more'));
  }
  const li = (icon, key) => {
    const item = h('li'),
      text = h('span');
    text.innerHTML = tr(key);
    item.append(h('span', null, icon), text);
    return item;
  };
  function info() {
    dlg?.remove();
    dlg = h('dialog', 'spot-dialog welcome-dialog net-info');
    dlg.id = 'netInfo';
    dlg.setAttribute('aria-labelledby', 'netInfoTitle');
    const title = h('h2', null, tr(offline() ? 'net.title.off' : 'net.title.unreachable'));
    title.id = 'netInfoTitle';
    const yes = h('ul', 'move-intro-steps');
    yes.append(
      li('📥', Charly.alertsPaused ? 'net.works.seen' : 'net.works.forecasts'),
      li('🚰', 'net.works.water'),
      li('🌙', 'net.works.night'),
      li('🗺️', 'net.works.map')
    );
    const no = h('ul', 'move-intro-steps net-no');
    no.append(li('🔎', 'net.not.search'), li('🌦️', 'net.not.new'));
    const actions = h('div', 'welcome-actions');
    if (!Charly.alertsPaused)
      actions.append(
        btn('', tr('net.download'), () => {
          dlg.close();
          $('travelOpen')?.click(); // Plus › Alertes, onglet Hors connexion
          setTimeout(() => Charly.alertsTab?.('offline'), 0);
        })
      );
    actions.append(btn('primary', tr('second.ok'), () => dlg.close()));
    dlg.append(
      h('small', 'move-intro-kicker', tr('net.kicker')),
      title,
      h('p', null, tr(offline() ? 'net.lead.off' : 'net.lead.unreachable')),
      h('p', 'net-head', tr('net.works')),
      yes,
      h('p', 'net-head', tr('net.not')),
      no,
      actions
    );
    document.body.append(dlg);
    dlg.showModal();
  }
  badge.onclick = info;
  onBack(78, () => {
    if (!dlg?.open) return false;
    dlg.close();
    return true;
  });
  window.addEventListener('offline', render);
  window.addEventListener('online', () => {
    unreachable = false;
    render();
    status(tr('net.back'), 3000);
    if (typeof schedule === 'function') schedule();
  });
  Charly.net = {
    // app.js : la météo n'a pas répondu alors que le téléphone se dit connecté, ou a répondu.
    fail() {
      unreachable = true;
      render();
    },
    ok() {
      if (!unreachable) return;
      unreachable = false;
      render();
    },
    render,
    get offline() {
      return offline() || unreachable;
    }
  };
  render();
  setInterval(render, 60e3); // « prévisions du … » à jour
})();
