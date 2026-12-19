'use strict';
/* 3.8.2 : premier lancement sans aucun spot (version publique). Une carte d'accueil propose d'ajouter un premier
   spot, d'importer un fichier GPX ou d'explorer d'abord ; elle ne revient plus une fois un choix fait. */
(() => {
  const dlg = $('welcome');
  if (SPOTS.length || store.get('charly-welcome-done')) return;
  function done() {
    store.set('charly-welcome-done', true);
    dlg.close();
  }
  $('welcomeAdd').onclick = () => {
    done();
    Charly.newSpot?.();
  };
  $('welcomeImport').onclick = () => {
    done();
    if (window.CharlyBridge?.importGPX) window.CharlyBridge.importGPX();
    else $('manageSpots').click(); // navigateur : « Mes spots » explique où se trouve l'import
  };
  $('welcomeExplore').onclick = done;
  dlg.addEventListener('cancel', e => {
    e.preventDefault();
    done();
  });
  onBack(80, () => {
    if (!dlg.open) return false;
    done();
    return true;
  });
  // 4.2 (#51) : au premier lancement, l'écran de localisation passe d'abord ; il rappelle l'accueil une fois fermé.
  Charly.showWelcome = () => {
    if (!dlg.open && !store.get('charly-welcome-done')) dlg.showModal();
  };
  if (!Charly.locIntroPending) Charly.showWelcome();
})();
