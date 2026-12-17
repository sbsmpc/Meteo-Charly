# Contribuer

Merci pour ton intérêt pour Météo Charly !

- Ouvre une issue pour un bug ou une idée : version, version Android, procédure de reproduction et résultat attendu.
- Pour proposer du code, crée un fork puis une branche dédiée et ouvre une pull request.
- Vérifie les modifications avec `npm install` puis `npm test` (tests de logique et d'interface dans Chromium, réseau simulé), `npm run format` pour la mise en forme, puis `bash build.sh` et, si possible, un essai sur Android.
- Les tests utilisent des spots fictifs (`tests/fixtures/demo-spots.js`) : n'y mets jamais de vrais lieux personnels.
- `app/src/main/assets/destinations.js` doit rester la liste vide ; une vérification automatique (`tools/check-private.js`) bloque les envois qui contiendraient des spots personnels de l'auteur.
- Respecte la licence MIT et les mentions de tiers.
- Ne joins aucune localisation privée, aucun GPX personnel, aucune clé de signature, aucun secret ni journal contenant des données personnelles.
