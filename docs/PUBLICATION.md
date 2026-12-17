# Compilation et publication GitHub

## Vérification automatique
Chaque envoi sur `main`, chaque tag `v*` et chaque pull request lancent `.github/workflows/build.yml` :
1. **Garde-fou** (`tools/check-private.js --public`) : `destinations.js` doit être la liste vide, et aucun fichier ne doit contenir un nom, une description ou une position des spots personnels de l'auteur. Le dépôt ne contient que leurs empreintes HMAC (`tools/private-fingerprints.json`), illisibles sans la clé ; la clé est le secret GitHub `CHARLY_PRIVATE_KEY` (Settings → Secrets and variables → Actions). Sans ce secret, la vérification échoue. Exception : une pull request venue d'un fork ne reçoit pas les secrets ; seule la liste vide y est vérifiée (`--fork`), et la vérification complète se refait sur `main` après la fusion.
2. **Tests** : `npm test` dans Chromium.
3. **Compilation** : `bash build.sh` avec une clé de développement éphémère, puis la variante d'essai.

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

Utiliser la même clé pour toutes les mises à jour officielles. Sauvegarder la clé en lieu sûr. Sans la clé, il n'est pas possible de produire une mise à jour signée de la même manière.

## Release
Dans GitHub : Releases → Draft a new release. Créer le tag de la version (par exemple `v3.8.2`) sur la branche principale, ajouter le titre et les notes de version, puis joindre l'APK signé et le fichier SHA-256. Publier la release. Ne pas placer l'APK dans le code source du dépôt.

Vérification locale : `sha256sum -c Meteo-Charly-3.8.2.apk.sha256`.
