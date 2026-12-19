# Compilation et publication GitHub

## Vérification automatique
Chaque envoi sur `main`, chaque tag `v*` et chaque pull request lancent `.github/workflows/build.yml` :
1. **Garde-fou** (`tools/check-private.js --public`) : `destinations.js` doit être la liste vide, et aucun fichier ne doit contenir un nom, une description ou une position des spots personnels de l'auteur. Le dépôt ne contient que leurs empreintes HMAC (`tools/private-fingerprints.json`), illisibles sans la clé ; la clé est le secret GitHub `CHARLY_PRIVATE_KEY` (Settings → Secrets and variables → Actions). Sans ce secret, la vérification échoue. Exception : une pull request venue d'un fork ne reçoit pas les secrets ; seule la liste vide y est vérifiée (`--fork`), et la vérification complète se refait sur `main` après la fusion.
2. **Tests** : `npm test` dans Chromium.
3. **Compilation** : `bash build.sh` avec une clé de développement éphémère, le bundle Google Play non signé (validé par bundletool), puis la variante d'essai.

## Essayer sans toucher à l'app installée
`METEO_VARIANT=test bash build.sh` produit « Charly test » (identifiant `fr.meteoch.charly.test`) : il s'installe **à côté** de Météo Charly, avec ses propres données, et démarre donc vide. La CI le fournit dans les artefacts de chaque exécution (`charly-test-apk`, 14 jours).

Un APK normal signé avec une autre clé que l'app installée est refusé par Android (« conflit avec un paquet existant ») : rien n'est effacé, mais il ne s'installe pas. Ne jamais désinstaller l'app pour contourner ce refus : ses spots seraient perdus.

## Mise à jour d'une installation existante
Les spots vivent dans le stockage de l'application, pas dans l'APK : `destinations.js` ne sert qu'au tout premier lancement. Une version publique signée avec la **même clé** que l'app installée la met à jour en conservant spots, favoris, listes et catégories (test `mise-a-jour-3.8.2`). Exporter quand même ses spots en GPX avant (Mes spots → Exporter).

## Sources
Décompresser l'archive dans un dossier séparé. Dans un dépôt GitHub vide, initialiser Git, ajouter les fichiers de ce dossier seulement, puis pousser vers le dépôt. Si le dépôt a déjà un README ou une licence, le cloner d'abord, copier les fichiers du projet dans ce clone, vérifier le diff et pousser sans forcer.

Ne jamais publier une clé de signature, des fichiers GPX personnels, des secrets ni les anciennes archives privées.

## Signature de release
Conserver la clé officielle dans un emplacement privé hors du dépôt. Pour signer avec une clé existante :

```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export METEO_KEYSTORE="/chemin/prive/cle.jks"
export METEO_KEY_ALIAS=meteo
read -rsp "Mot de passe : " METEO_KEYSTORE_PASSWORD; echo
export METEO_KEYSTORE_PASSWORD
# Si le mot de passe de la clé diffère, définir METEO_KEY_PASSWORD également.
bash build.sh
unset METEO_KEYSTORE_PASSWORD METEO_KEY_PASSWORD
```

Google Play (signature d'apps, clé d'envoi) : voir [PLAY-CONSOLE.md](PLAY-CONSOLE.md).

Utiliser la même clé pour toutes les mises à jour officielles. Sauvegarder la clé en lieu sûr. Sans la clé, il n'est pas possible de produire une mise à jour signée de la même manière.

## Release automatique (recommandé)
`.github/workflows/release.yml` se lance quand un tag `vX.Y.Z` est créé sur `main` :
garde-fou, contrôle que le tag correspond à `versionName`, compilation signée avec la clé officielle, contrôle de l'identifiant et du certificat, puis **brouillon** de release avec l'APK, son fichier SHA-256 et les notes tirées du CHANGELOG. La release ne devient publique qu'au clic sur « Publish release ».

Secrets à créer une fois (Settings → Secrets and variables → Actions → New repository secret) :

| Secret | Contenu |
| --- | --- |
| `METEO_KEYSTORE_BASE64` | le fichier de clé (`.jks` ou `.keystore`) encodé en base64 |
| `METEO_KEYSTORE_PASSWORD` | mot de passe du fichier de clé |
| `METEO_KEY_PASSWORD` | mot de passe de la clé, seulement s'il diffère |
| `METEO_KEY_ALIAS` | alias de la clé, seulement s'il n'est pas `meteo` |

Encoder la clé : `base64 -w0 cle.jks > cle.txt` (Linux), `base64 -i cle.jks -o cle.txt` (macOS), `certutil -encodehex -f cle.jks cle.txt 0x40000001` (Windows) ; coller le contenu de `cle.txt` dans le secret, puis supprimer `cle.txt`.

Variable facultative mais conseillée (onglet Variables, pas Secrets) : `METEO_CERT_SHA256`, l'empreinte SHA-256 du certificat officiel. Une release signée avec une autre clé est alors refusée. L'empreinte s'affiche dans le résumé de chaque release.

**Sans ces secrets** (clé gardée hors de GitHub), le brouillon reçoit `Meteo-Charly-X.Y.Z-NON-SIGNE.apk`, aligné mais non signé. Le signer avec la clé officielle, vérifier, puis remplacer le fichier dans le brouillon :

```bash
apksigner sign --ks cle.jks --ks-key-alias meteo --out Meteo-Charly-X.Y.Z.apk Meteo-Charly-X.Y.Z-NON-SIGNE.apk
apksigner verify --print-certs Meteo-Charly-X.Y.Z.apk
sha256sum Meteo-Charly-X.Y.Z.apk > Meteo-Charly-X.Y.Z.apk.sha256
```

Supprimer l'APK non signé du brouillon, joindre l'APK signé et son `.sha256`, retirer l'avertissement des notes, puis publier.

Les secrets ne sont jamais transmis aux pull requests venues d'un fork ; la release ne tourne que sur un tag créé par un mainteneur.

## Brouillon automatique (clé gardée hors de GitHub)
`.github/workflows/brouillon-release.yml` se lance quand une nouvelle version (`android:versionName`) arrive sur `main`, après la fusion de sa pull request. Il prépare un **brouillon** de release `vX.Y.Z` : titre, notes tirées de la section `## X.Y.Z` du CHANGELOG et ligne de vérification SHA-256. Il ne crée ni tag ni APK, et ne fait rien si la release, un brouillon ou le tag existent déjà. On peut aussi le lancer à la main (Actions → Brouillon de release → Run workflow).

Ensuite, dans le brouillon : joindre `Meteo-Charly-X.Y.Z.apk` (signé avec la clé officielle) et `Meteo-Charly-X.Y.Z.apk.sha256`, puis « Publish release ». La publication crée le tag sur le commit de `main` choisi par le brouillon ; `release.yml` voit alors que la release existe et ne refait rien.

Les notes des deux workflows viennent de `tools/release-notes.js` (`node tools/release-notes.js X.Y.Z` pour les voir).

## Signer sur sa machine : `tools/sign.sh` (#69)
Depuis que la clé a un vrai mot de passe (#67), c'est le propriétaire qui signe. Les fichiers non signés viennent de `METEO_UNSIGNED=1 bash build.sh` (APK) et de `METEO_BUNDLE=1 bash build.sh` sans clé (bundle), ou de Claude, avec `SHA256SUMS-non-signes.txt`.

À installer une seule fois :

```bash
# apksigner (outils de compilation Android officiels, 64 Mo) ; jarsigner vient de Java (paquet java-latest-openjdk-devel sous Fedora)
mkdir -p ~/Android && cd ~/Android && curl -LO https://dl.google.com/android/repository/build-tools_r36_linux.zip
echo "5d9ac77fb6ff43d9da518a337b4fcf8f9097113df531d99ccefe80ef7ce8250b  build-tools_r36_linux.zip" | sha256sum -c
unzip -q build-tools_r36_linux.zip
# le script lui-même
curl -o ~/Android/sign.sh https://raw.githubusercontent.com/sbsmpc/Meteo-Charly/main/tools/sign.sh
```

Ensuite, dans le dossier des fichiers reçus :

```bash
bash ~/Android/sign.sh Meteo-Charly-X.Y.Z-non-signe.apk   # clé de l'app → Meteo-Charly-X.Y.Z.apk + .sha256 (release GitHub)
bash ~/Android/sign.sh Meteo-Charly-X.Y.Z-non-signe.aab   # clé d'envoi → Meteo-Charly-X.Y.Z.aab + .sha256 (Play Console)
```

Le script vérifie la somme du fichier reçu (si `SHA256SUMS-non-signes.txt` est à côté), demande le mot de passe sans l'afficher (jamais en argument, donc absent de l'historique), signe, puis **contrôle l'empreinte du certificat** : `31e45305…0803d5` pour la clé de l'app, `ecbb925c…51e741` pour la clé d'envoi. Avec une autre clé, il supprime le fichier signé et s'arrête. Il ne remplace pas un fichier signé existant sans `-f`.

Par défaut, les clés sont `~/Cles/Meteo-Charly-signature-1.2.jks` (alias `meteo`) et `~/Cles/meteo-charly-envoi.jks` (alias `envoi`) ; ailleurs : `METEO_APP_KEYSTORE`, `METEO_UPLOAD_KEYSTORE`. `apksigner` est cherché dans `~/Android/android-16`, puis `ANDROID_HOME`, puis le `PATH` (ou `APKSIGNER=`). La CI l'essaie à chaque PR avec deux clés jetables.

## Bundle Google Play (.aab)
Google Play n'accepte pas d'APK pour une nouvelle app : il veut un **Android App Bundle**. Le build étant fait sans Gradle, `build.sh` le fabrique avec [bundletool](https://github.com/google/bundletool) (version 1.18.3, `bundletool-all-1.18.3.jar`, SHA-256 `a099cfa1543f55593bc2ed16a70a7c67fe54b1747bb7301f37fdfd6d91028e29`) :

```bash
export METEO_BUNDLETOOL="/chemin/bundletool-all-1.18.3.jar"
METEO_BUNDLE=1 bash build.sh          # avec METEO_KEYSTORE… : build/meteo-charly.aab, signé par jarsigner
                                      # sans clé : build/meteo-charly-non-signe.aab (c'est ce que fait la CI)
```

Le bundle reprend exactement le manifeste, les ressources, les assets et le `classes.dex` de l'APK (ressources liées au format protobuf par `aapt2 link --proto-format`). Le bundle non signé est reproductible : deux compilations du même commit donnent le même fichier.

Vérifier un bundle avant envoi :

```bash
java -jar "$METEO_BUNDLETOOL" validate --bundle=build/meteo-charly.aab
java -jar "$METEO_BUNDLETOOL" build-apks --bundle=build/meteo-charly.aab --mode=universal --output=/tmp/charly.apks \
  --ks="$METEO_KEYSTORE" --ks-key-alias="$METEO_KEY_ALIAS" --ks-pass=pass:"$METEO_KEYSTORE_PASSWORD"
keytool -printcert -jarfile build/meteo-charly.aab   # empreinte du certificat de la clé d'envoi
```

L'APK universel tiré du bundle a les mêmes assets, le même `classes.dex` et les mêmes ressources que l'APK de la release. bundletool y ajoute seulement deux métadonnées de découpage (`com.android.vending.splits`, `com.android.dynamic.apk.fused.modules`) et le fichier `res/xml/splits0.xml`.

La clé qui signe le bundle est la **clé d'envoi** Google Play. Avec la signature d'apps par Google Play, Google re-signe les APK livrés aux téléphones avec la clé de l'app : voir #42 pour le choix de ces clés, qui conditionne les mises à jour par-dessus les APK GitHub.

## Release à la main
Dans GitHub : Releases → Draft a new release. Créer le tag de la version (par exemple `v3.8.2`) sur la branche principale, ajouter le titre et les notes de version, puis joindre l'APK signé et le fichier SHA-256. Publier la release. Ne pas placer l'APK dans le code source du dépôt.

Vérification locale : `sha256sum -c Meteo-Charly-3.8.2.apk.sha256`.

## Stores alternatifs : IzzyOnDroid et F-Droid
Les métadonnées vivent dans `fastlane/metadata/android/<langue>/` (`fr-FR` et `en-US`) : `title.txt`, `short_description.txt` (80 caractères au plus), `full_description.txt` (HTML simple), `changelogs/<versionCode>.txt` (500 caractères au plus), `images/icon.png` (512 × 512), `images/featureGraphic.png` (1 024 × 500) et `images/phoneScreenshots/`. IzzyOnDroid et F-Droid les lisent directement dans le dépôt ; Google Play peut les reprendre.

À chaque version : ajouter `changelogs/<versionCode>.txt` dans les deux langues.

Captures : `node tools/store-screenshots.js` les régénère en 1 080 × 1 920 avec de vraies données réseau (OpenFreeMap, Open-Meteo, Postpass) et des **spots d'exemple fictifs**. Ne jamais faire de captures avec ses vrais spots.

**IzzyOnDroid** reprend tel quel l'APK signé des GitHub Releases : les installations GitHub et IzzyOnDroid restent interchangeables. Inclusion : une demande sur https://codeberg.org/IzzyOnDroid/repodata/issues (le dépôt GitLab historique est archivé), avec le lien du dépôt.

## Politique de confidentialité en ligne (Google Play)
Google Play demande une URL publique (GitHub Pages est activé). `docs/privacy.html` (français) et `docs/privacy-en.html` (anglais) sont générées depuis `PRIVACY.md` et `PRIVACY.en.md` par `node tools/privacy-pages.js` ; le test `privacy-pages` échoue si on modifie l'un sans régénérer. Une fois GitHub Pages activé (Settings › Pages › Deploy from a branch › `main`, dossier `/docs`), les adresses sont :

- https://sbsmpc.github.io/Meteo-Charly/privacy.html
- https://sbsmpc.github.io/Meteo-Charly/privacy-en.html

`docs/.nojekyll` fait servir les fichiers tels quels.

## Mode d'emploi (#80)
- Source : `HELP.md` (fr) et `HELP.en.md` (en). Une rubrique par `## Titre {#ancre}`, une capture par `![texte](aide/nom.jpg)`, un encadré par `> 💡 …`.
- `node tools/help-screenshots.js` refait les captures (spots fictifs, vraies données réseau) dans `app/src/main/assets/aide/` et `docs/aide/` ; `node tools/help-screenshots.js eau` n'en refait qu'une.
- `node tools/help-pages.js` écrit `aide.html` et `aide-en.html`, identiques dans l'app (hors connexion, menu ☰ › Aide) et dans `docs/` (GitHub Pages : https://sbsmpc.github.io/Meteo-Charly/aide.html).
- Après un changement visible de l'interface, refaire les captures concernées ; `tests/aide.test.js` vérifie que les pages suivent le Markdown et que chaque capture existe aux deux endroits.
- Version privée : y copier `app/src/main/assets/aide.html`, `aide-en.html`, `aide/` et `help.js` (pas `HELP*.md`, ni `docs/`, ni les outils).
