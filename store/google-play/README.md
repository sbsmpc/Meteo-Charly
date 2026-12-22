# Google Play : visuels prêts à déposer

Ce que la Play Console demande en plus de la fiche Fastlane (`fastlane/metadata/android/`, partagée avec F-Droid et IzzyOnDroid). Rien ici n'est lu par F-Droid.

## Captures « Pliable » (#78)

Obligatoires pour les nouvelles fiches et les mises à jour à partir d'**avril 2027** : au moins 3 captures, dont une au moins au format 1:1 (écran intérieur). Formats acceptés : 1:1, 4:3, 10:16 et 16:10.

Où les déposer : Play Console, **Fiche principale du Play Store** (rubrique Présence sur le Play Store), section des captures **Pliable**.

| Fichier | Format | Taille | Écran |
|---|---|---|---|
| `foldable/1-interieur-1x1-meteo.png` | 1:1 | 2106 × 2106 | intérieur déplié : la fiche d'un spot |
| `foldable/2-interieur-1x1-bouger.png` | 1:1 | 2106 × 2106 | intérieur déplié : le verdict de Bouger |
| `foldable/3-interieur-4x3-dormir.png` | 4:3 | 2400 × 1800 | intérieur à plat : le podium de Dormir |
| `foldable/4-exterieur-10x16-eau.png` | 10:16 | 1080 × 1728 | extérieur replié : Eau |

La fiche anglaise a ses propres captures, app en anglais, dans `foldable-en/` (mêmes noms de fichiers) : `node tools/store-screenshots.js --foldable --en`. Si Open-Meteo refuse (429), `--meteo-simulee` génère des prévisions vraisemblables ; la carte et les lieux restent réels (c'est le cas des captures anglaises de décembre 2026).

Pour les refaire (vraie carte, spots d'exemple fictifs) :

```bash
node tools/store-screenshots.js --foldable
```

Pour la capture Bouger, la météo est mise en scène (pluie au point de départ, soleil sur « Spot exemple · Vignes ») afin de montrer une invitation « Bouge ! » ; les trois autres montrent la vraie météo du jour.

Sources : [captures pour Google Play](https://developer.android.com/google/play/requirements/screenshots-android-cli), [normes de qualité pliables et grands écrans](https://developer.android.com/blog/posts/google-play-adaptive-quality-standards).
