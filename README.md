# ☀️ Météo Charly

**La météo qui suit tes aventures.**

Application Android libre, légère et sans publicité, pensée pour les voyageurs, les camping-caristes et les nomades. Compare la météo des villes sur une carte interactive et choisis ton prochain spot en fonction des prévisions.

![Icône Météo Charly](app/src/main/assets/icon-192.png)

![Version](https://img.shields.io/badge/version-1.5-0f4c4f)
![Android](https://img.shields.io/badge/Android-8%2B-3ddc84)
![Licence](https://img.shields.io/badge/licence-MIT-blue)

## Fonctionnalités

- Carte interactive avec pictogrammes météo et températures sur les villes visibles, selon le zoom.
- Prévisions horaires et journalières sur 7 jours : température, ressenti, pluie, vent, rafales et soleil.
- Recherche de villes et de spots, panneau météo masquable, position GPS représentée par un camping-car.
- Gestion de tes propres spots : ajout par GPS, appui long ou coordonnées, édition, suppression, recherche et filtre par pays.
- Import/export de points GPX (waypoints), détection des doublons, copie des coordonnées et ouverture d'une application de navigation.
- Aucun compte, abonnement ni publicité. Aucun serveur applicatif à installer.

**La version publique démarre avec une liste de spots vide.** Les points que tu crées ou importes sont conservés localement.

## Installation

1. Ouvre l'onglet **Releases** de ce dépôt sur GitHub.
2. Télécharge le fichier APK de la dernière version.
3. Ouvre-le sur Android (8.0 ou supérieur) et autorise si nécessaire l'installation depuis cette source.

En cas de mise à jour, conserve l'installation existante si les deux APK portent la même signature. Sauvegarde tes spots par export GPX avant toute désinstallation.

## Connexion et confidentialité

Internet est nécessaire pour charger les cartes, rechercher des villes et actualiser les prévisions. Les derniers résultats météo consultés peuvent rester en cache ; ce n'est pas une carte hors ligne complète. Les points, leurs descriptions et préférences sont stockés sur le téléphone.
Voir [Confidentialité](PRIVACY.md).

## Architecture

- Application Android Java, WebView embarquée ; interface HTML, CSS et JavaScript.
- [MapLibre GL JS](https://maplibre.org/) 5.6.1, inclus localement.
- [OpenFreeMap](https://openfreemap.org/) et données [OpenStreetMap](https://www.openstreetmap.org/copyright).
- [Open-Meteo](https://open-meteo.com/) : prévisions et géocodage ; API publique gratuite sous conditions, notamment usage non commercial et limites de requêtes. Données sous CC BY 4.0.

Les services tiers sont indépendants du projet et peuvent évoluer. Les prévisions ne remplacent pas les alertes officielles ni le jugement du conducteur.

## Installer la dernière version APK (android)

[Télécharger](https://github.com/sbsmpc/Meteo-Charly/releases/latest/download/Meteo-Charly-1.5.apk)

## Compiler depuis les sources

Pré-requis : JDK 17, Android SDK (plateforme 35 et build-tools 35.0.0), Bash et zip. WebView Android récente recommandée.

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
bash build.sh
```

Résultat : `build/meteo-charly.apk`, signé avec une clé locale de développement. Pour une publication officielle, utiliser une clé privée conservée hors du dépôt. Voir [Compilation et publication](docs/PUBLICATION.md).

## Contribuer

Les signalements de bugs et propositions sont bienvenus. Voir [CONTRIBUTING.md](CONTRIBUTING.md). Ne publie jamais de coordonnées personnelles, de fichiers GPX privés ou de clés de signature.

## Licence

Code applicatif sous [licence MIT](LICENSE). Les dépendances conservent leurs propres licences et mentions : [MapLibre](app/src/main/assets/vendor/LICENSE.txt). Les données cartographiques et météo sont soumises aux licences et conditions de leurs fournisseurs.
