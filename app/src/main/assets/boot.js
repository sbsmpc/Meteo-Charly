'use strict';
/* #233 : lu avant tout le reste, pour que la page s'affiche tout de suite comme il faut (pas d'ancienne
   présentation qui clignote) : l'option « Bouton à gauche » (Réglages), pour les gauchers. */
try {
  if (localStorage.getItem('charly-fab-left') === 'true') document.body.classList.add('fab-left');
} catch (e) {
  /* stockage indisponible : bouton à droite */
}
