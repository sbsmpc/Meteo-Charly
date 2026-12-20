# Confidentialité

_Dernière mise à jour : version 4.7.0._

Météo Charly ne demande aucun compte et n'intègre ni publicité, ni module d'analyse d'audience, ni traceur. Il n'existe aucun serveur Météo Charly : l'application parle directement aux services publics listés ci-dessous, uniquement pour afficher ce que tu demandes.

## Données locales
Les spots (noms, descriptions, coordonnées, catégories, listes, favoris, lieux à éviter), les préférences, la dernière vue de carte, le cache météo les prévisions et les points d'eau enregistrés pour une consultation hors connexion restent dans le stockage de l'application, sur le téléphone. La version publique démarre sans aucun spot intégré.

**Photos des spots.** Les photos que tu associes à un spot (6 au plus) restent **sur le téléphone uniquement**, dans le stockage de l'application. Chacune est réduite et réencodée à l'ajout : les métadonnées de l'appareil (dont la position GPS, le modèle, la date) disparaissent. Elles ne sont jamais envoyées, ni incluses dans l'export GPX ou dans le partage d'un spot. L'appareil photo et la galerie s'ouvrent par Android, sans autorisation « Appareil photo » ni accès à tes autres photos : l'app ne reçoit que les images que tu prends ou choisis. Supprimer un spot garde ses photos 30 jours (au cas où tu le réimportes), puis les efface.

L'import et l'export GPX passent par le sélecteur de fichiers Android : rien n'est envoyé ailleurs. Une désinstallation ou l'effacement des données de l'application efface ces informations ; un export GPX permet de les sauvegarder. La liste complète des spots n'est jamais synchronisée ni envoyée en bloc.

## Localisation
Au premier lancement, un écran explique à quoi sert la position avant qu'Android ne pose la question ; tu peux répondre « Plus tard ». Ensuite, la position GPS n'est demandée à Android que lorsque tu utilises une fonction qui en a besoin (« Me localiser », « Où dort-on ce soir ? », « Eau », « Bouger », ajout d'un spot à ta position). Elle n'est jamais lue en arrière-plan. Si tu l'as déjà autorisée, l'ouverture de l'app (pour centrer la carte sur toi) et celle de « Où dort-on ce soir ? » la relisent discrètement, sans rien enregistrer en ligne.

**Trajet récent (cap du voyage).** Pour proposer en priorité les lieux dans la direction où tu voyages, l'app garde **sur le téléphone uniquement** les positions obtenues par ces fonctions et les destinations « Y aller » : quelques points arrondis à une dizaine de mètres, 14 jours au plus. Cette trace n'est jamais envoyée. Tu peux couper le cap (puce « 🧭 Cap » dans Dormir) et effacer la trace (À propos › Effacer). Les coordonnées peuvent être envoyées aux services ci-dessous pour obtenir la météo ou les lieux proches.

## Services externes
| Service | Ce qu'il reçoit | Pourquoi |
|---|---|---|
| [OpenFreeMap](https://openfreemap.org/) | Zones de carte affichées | Fond de carte |
| [Open-Meteo](https://open-meteo.com/) (prévisions) | Coordonnées des lieux consultés, de tes spots comparés ou téléchargés pour le hors-ligne, de ta position quand tu l'utilises | Prévisions météo |
| [Open-Meteo](https://open-meteo.com/) (géocodage) | Texte des recherches de villes | Recherche de lieux |
| [Photon (komoot)](https://photon.komoot.io/) (données OpenStreetMap) | Texte des recherches, et le centre de la carte arrondi à environ 100 m pour classer d'abord les résultats proches | Recherche d'adresses et de lieux |
| [Postpass / Geofabrik](https://postpass.geofabrik.de/) (données OpenStreetMap) | Rectangle de la zone recherchée | Points d'eau (onglet Eau, et « Enregistrer l'eau » ou « Télécharger » du menu Alertes & hors connexion : cases d'environ 50 km autour de toi ou de tes spots), aires et campings de « Où dort-on ce soir ? », bouton « Mettre à jour cette zone » des aires (les aires d'Europe intégrées à l'app s'affichent sans aucune requête) |
| [Wikipédia](https://www.wikipedia.org/) | Coordonnées du centre de la zone explorée | Lieux à découvrir (univers Découvrir) |
| Application de navigation choisie, ou [Google Maps](https://maps.google.com/) dans le navigateur à défaut | Destination choisie | Bouton « Y aller » |

**Alertes météo (facultatives).** Si tu les actives, Android lance environ toutes les trois heures une vérification qui envoie à Open-Meteo les coordonnées des lieux surveillés (tes favoris et ceux que tu as choisis de surveiller), puis affiche une notification locale si un seuil est dépassé. Si l'option « Surveiller aussi là où je dors » est cochée (elle l'est par défaut), elle envoie aussi le dernier point déjà gardé sur le téléphone pour le cap du voyage — dernière position obtenue par l'app ou destination « Y aller » — s'il a moins de 36 h, **arrondi à environ 1 km**. Cette vérification ne lit jamais ta position GPS : sans nouvelle position, ce point cesse d'être envoyé au bout de 36 h. Décocher l'option ou effacer la trace (À propos › Effacer) l'arrête. Désactiver les alertes (Plus › Alertes) arrête tout.

Comme pour toute requête réseau, ces fournisseurs reçoivent l'adresse IP et les métadonnées techniques habituelles. Leurs conditions s'appliquent : [Open-Meteo](https://open-meteo.com/en/terms), [OpenFreeMap](https://openfreemap.org/), [Geofabrik](https://www.geofabrik.de/de/geofabrik/imprint.html), [Wikimédia](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy), [Google](https://policies.google.com/privacy).

## Autorisations Android
- **Internet** : cartes, prévisions, recherches.
- **Localisation (précise ou approximative)** : fonctions listées plus haut, à ta demande.
- **Notifications** : alertes météo, si tu les actives.
- **Démarrage du téléphone** : reprogrammer les alertes après un redémarrage, si elles sont actives.

## Contact
Questions ou demandes : ouvre une issue sur [le dépôt du projet](https://github.com/sbsmpc/Meteo-Charly/issues).
