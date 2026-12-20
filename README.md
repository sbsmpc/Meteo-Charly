<p align="center"><img src="app/src/main/assets/icon-192.png" alt="Icône Météo Charly : une girouette dont le coq est un van, devant un soleil couchant" width="128" /></p>

<h1 align="center">Météo Charly</h1>

<p align="center"><strong>La météo qui suit ton van.</strong><br />Où dormir ce soir, faut-il bouger demain, et quel ciel t'attend au réveil.</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-4.8.2-26286b" alt="Version 4.8.2" />
  <img src="https://img.shields.io/badge/Android-8%2B-3ddc84" alt="Android 8 et plus" />
  <img src="https://img.shields.io/badge/licence-MIT-blue" alt="Licence MIT" />
  <img src="https://img.shields.io/badge/pub-z%C3%A9ro-f2a541" alt="Zéro publicité" />
</p>

Application Android libre, sans compte ni publicité, pensée pour les vanlifers, camping-caristes et nomades. Une carte météo vivante, tes spots à toi, et deux questions auxquelles elle répond pour de vrai : **où dort-on ce soir ?** et **je bouge ou je reste ?**

## Fonctionnalités

**Sur la carte**
- **Ciel vivant** : la carte prend la lumière de l'heure choisie (aube, heure dorée, nuit), le vent souffle en particules animées, la pluie tombe là où elle est prévue.
- Prévisions heure par heure et sur 7 jours : température, ressenti, pluie, vent et rafales, nuages, soleil.
- **Une seule barre, quatre questions** : ☀️ **Météo** (températures, pluie, vent, rafales, nuages, et en calque l'ensoleillement et le potentiel solaire de tes panneaux), 🌙 **Dormir** (« Où dort-on ce soir ? »), 💧 **Eau** (le point d'eau ou la vidange les plus proches, parmi **les aires de camping-car, parkings autorisés et vidanges de toute l'Europe** intégrés à l'app et consultables sans réseau) et 🧭 **Bouger** (où trouver du meilleur temps). Chaque onglet répond dès qu'on le touche ; le reste vit dans le menu ☰.
- Thème clair ou sombre, taille de texte réglable, animations réductibles.

**Les deux questions du soir**
- 🌙 **Où dort-on ce soir ?** Charly cherche les aires, campings et parkings autorisés autour de toi, lit la météo de la nuit (rafales, pluie, froid, soleil au réveil) et propose un podium de trois. Prix affiché quand OpenStreetMap le connaît (« € 12 €/nuit », « Gratuit »).
- 🧭 **Bouger** : un verdict plutôt qu'un classement : la météo d'ici sert de référence, chaque spot doit « payer » sa route. « Bouge ! À 35 min, +6 h de soleil » ou « Reste. Rien ne vaut la route. »

**Tes spots**
- Ajout par appui long sur la carte, à ta position ou par coordonnées ; catégories, listes, favoris et **lieux à éviter**.
- Import et export GPX (avec catégories, listes et favoris), rappel de sauvegarde.
- **Alertes météo** facultatives sur tes favoris (rafales, pluie, froid, chaleur, orages) et prévisions enregistrées pour consulter **hors connexion**.

**La version publique démarre avec une liste de spots vide** : un accueil propose d'ajouter ton premier spot ou d'importer un GPX. Tout reste sur ton téléphone.

## Mode d'emploi

Site : https://sbsmpc.github.io/Meteo-Charly/ · un guide illustré, fonction par fonction, pour bien démarrer : [en français](https://sbsmpc.github.io/Meteo-Charly/aide.html) et [in English](https://sbsmpc.github.io/Meteo-Charly/aide-en.html). Il est aussi dans l'app, hors connexion : menu ☰ › **❓ Aide**. Source : [HELP.md](HELP.md) et [HELP.en.md](HELP.en.md).

## Installation

1. Ouvre l'onglet **Releases** de ce dépôt sur GitHub.
2. Télécharge le fichier APK de la dernière version.
3. Ouvre-le sur Android (8.0 ou supérieur) et autorise si nécessaire l'installation depuis cette source.

En cas de mise à jour, conserve l'installation existante si les deux APK portent la même signature. Sauvegarde tes spots par export GPX avant toute désinstallation.

## Connexion et confidentialité

Internet est nécessaire pour charger les cartes, rechercher des villes, actualiser les prévisions et chercher les lieux proches. Les prévisions de tes spots peuvent être enregistrées pour une consultation hors connexion ; le fond de carte, lui, n'est pas disponible hors ligne. Tes spots, leurs descriptions et tes préférences restent sur le téléphone.
Voir [Confidentialité](PRIVACY.md), aussi en ligne : [en français](https://sbsmpc.github.io/Meteo-Charly/privacy.html) et [in English](https://sbsmpc.github.io/Meteo-Charly/privacy-en.html).

## Architecture

- Application Android Java, WebView embarquée ; interface HTML, CSS et JavaScript, sans framework ni étape de compilation web.
- Tests : `npm install` puis `npm test` (logique et interface dans Chromium, réseau simulé, spots fictifs).
- [MapLibre GL JS](https://maplibre.org/) 5.6.1, inclus localement.
- [OpenFreeMap](https://openfreemap.org/) et données [OpenStreetMap](https://www.openstreetmap.org/copyright).
- [Open-Meteo](https://open-meteo.com/) : prévisions et géocodage ; API publique gratuite sous conditions, notamment usage non commercial et limites de requêtes. Données sous CC BY 4.0.
- [Postpass](https://postpass.geofabrik.de/) (Geofabrik) : requêtes OpenStreetMap pour les points d'eau, aires et campings. Données © contributeurs OpenStreetMap, licence ODbL.
- Aires d'Europe intégrées à l'app (`app/src/main/assets/public-spots.json`), extraites d'OpenStreetMap par `tools/build-public-spots.js` : © contributeurs OpenStreetMap, base de données sous licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), distincte de la licence du code.
- [Wikipédia](https://www.wikipedia.org/) : lieux à découvrir (textes sous CC BY-SA).

Les services tiers sont indépendants du projet et peuvent évoluer. Les prévisions ne remplacent pas les alertes officielles ni le jugement du conducteur.

## Installer la dernière version APK (android)

Télécharge l'APK de la [dernière version publiée](https://github.com/sbsmpc/Meteo-Charly/releases/latest).

## Compiler depuis les sources

Pré-requis : JDK 17, Android SDK (plateforme 36 et build-tools 36.0.0), Bash et zip. WebView Android récente recommandée.

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
bash build.sh
```

Résultat : `build/meteo-charly.apk`, signé avec une clé locale de développement. Pour une publication officielle, utiliser une clé privée conservée hors du dépôt. Voir [Compilation et publication](docs/PUBLICATION.md).

## Contribuer

Les signalements de bugs et propositions sont bienvenus. Voir [CONTRIBUTING.md](CONTRIBUTING.md). Ne publie jamais de coordonnées personnelles, de fichiers GPX privés ou de clés de signature : une vérification automatique bloque d'ailleurs tout envoi qui contiendrait des spots personnels de l'auteur.

Historique des versions : [CHANGELOG.md](CHANGELOG.md).

## Licence

Code applicatif sous [licence MIT](LICENSE). Les dépendances conservent leurs propres licences et mentions : [MapLibre](app/src/main/assets/vendor/LICENSE.txt). Les données cartographiques et météo sont soumises aux licences et conditions de leurs fournisseurs.
