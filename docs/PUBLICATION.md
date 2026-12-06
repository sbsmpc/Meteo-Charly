# Compilation et publication GitHub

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
Dans GitHub : Releases → Draft a new release. Créer le tag `v1.5` sur la branche principale, ajouter le titre et les notes de version, puis joindre l'APK signé et le fichier SHA-256. Publier la release. Ne pas placer l'APK dans le code source du dépôt.

Vérification locale : `sha256sum -c Meteo-Charly-1.5.apk.sha256`.
