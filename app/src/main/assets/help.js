'use strict';
/* #80 : le mode d'emploi illustré, dans une fenêtre plein écran. La page (aide.html) est embarquée dans l'app :
   elle s'ouvre hors connexion, et c'est la même que celle publiée sur GitHub Pages. Ses liens externes s'ouvrent
   dans le navigateur (Android). Charly.openHelp('eau') ouvre directement une rubrique. La fenêtre passe au-dessus
   de celle qui l'a ouverte (Bouger, localisation) : la refermer y ramène. */
(() => {
  const dlg = $('helpDialog'),
    frame = $('helpFrame');
  function openHelp(anchor = 'haut') {
    // Un paramètre neuf à chaque ouverture : la page se recharge et arrive sur la bonne rubrique,
    // même si l'aide était déjà ouverte ailleurs.
    frame.src = './aide.html?' + Date.now() + '#' + anchor;
    if (!dlg.open) dlg.showModal();
    $('helpClose').focus();
  }
  $('helpClose').onclick = () => dlg.close();
  $('helpOpen').onclick = () => openHelp();
  for (const el of document.querySelectorAll('[data-help]'))
    el.addEventListener('click', e => {
      e.preventDefault();
      openHelp(el.dataset.help);
    });
  onBack(5, () => {
    if (!dlg.open) return false;
    dlg.close();
    return true;
  });
  Charly.openHelp = openHelp;
})();
