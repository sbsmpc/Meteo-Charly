# Confidentialité

Météo Charly ne demande aucun compte et n'intègre ni publicité ni module d'analyse d'audience.

## Données locales
Les spots, descriptions, coordonnées, préférences, dernière vue de carte et cache météo sont conservés dans le stockage local de l'application. L'import et l'export GPX utilisent le sélecteur de fichiers Android. Une désinstallation ou l'effacement des données efface ces informations ; un export GPX permet de sauvegarder les spots.

## Services externes
- OpenFreeMap reçoit les requêtes de carte (zones visualisées et informations de connexion).
- Open-Meteo reçoit les coordonnées des lieux pour lesquels une prévision est demandée, ainsi que les recherches de villes envoyées au géocodage.
- La localisation GPS est demandée à Android lorsque l'utilisateur active une fonction de localisation. Les coordonnées peuvent être envoyées à Open-Meteo pour obtenir une prévision.
- La fonction « Y aller » transmet la destination à l'application de navigation choisie ; en l'absence d'application compatible, elle ouvre Google Maps dans le navigateur. Google Maps n'est pas nécessaire à la météo ni à la carte principale.

Les fournisseurs externes peuvent recevoir l'adresse IP et les métadonnées techniques habituelles des requêtes réseau. Consulter leurs conditions : [Open-Meteo](https://open-meteo.com/en/terms), [OpenFreeMap](https://openfreemap.org/). Aucune synchronisation de la liste complète des spots n'est effectuée.
