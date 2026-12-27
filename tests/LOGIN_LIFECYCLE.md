# Vérifier la connexion dans League Accounts Panorama 1.0.0

## Tests automatisés sous Windows

Suivre le [guide de développement](../CONTRIBUTING.md) pour installer les dépendances. Dans PowerShell, exécuter les commandes depuis la racine du dépôt. La compilation de l’interface doit précéder les tests Rust afin que Tauri puisse intégrer les ressources.

```powershell
npm.cmd run build
npm.cmd test
npm.cmd run test:ui
cargo test --release --workspace --all-targets --features leagueaccounts-app/custom-protocol --locked
```

Les tests de connexion utilisent des comptes fictifs, des réponses simulées, des services locaux de test et des processus factices. Ils ne nécessitent aucune connexion à Riot.

### Interface et état de session

- Les [scénarios Panorama](V1.md) couvrent l’aperçu, les accès récents, la confirmation du compte actif et les commandes de fenêtre. Ils vérifient le mouvement pendant une attente, son arrêt après la réussite et les préférences de réduction des animations.
- Les [tests du formulaire](riot_renderer.test.mjs) simulent une demande de vérification, un refus après double authentification, une erreur en présence d’un CAPTCHA et une réussite.
- Les [tests du contrôleur natif](../src-tauri/src/login_control.rs) vérifient qu’une seule connexion peut être admise à la fois. Une demande de sortie annule le travail en attente ou en cours et bloque les nouveaux départs. Une seconde demande de sortie doit attendre la fin du nettoyage. Hors fermeture, une nouvelle tentative peut repartir après une annulation.

### Client et lancement du jeu

- Les [tests de la fenêtre Riot](../src/riot_renderer.rs) couvrent le démarrage après un arrêt anormal, la présence d’un service sans fenêtre et le retour à une fenêtre normale en cas d’annulation ou d’échec. Si le jeu démarre, la fenêtre temporaire doit disparaître sans qu’une nouvelle fenêtre Riot s’ouvre.
- Les [tests des processus Windows](../src/riot_process.rs) vérifient que les processus de test temporaires prennent fin quand le processus parent se termine, y compris lors d’une sortie brutale.
- Les [tests de sélection de la région](../src/riot_client.rs) vérifient que le lancement attend la région associée au compte. La région actuelle est conservée si elle convient déjà. Une région demandée qui ne s’applique jamais doit produire `riot_region_failed`.
- Les [tests des mises à jour et réparations](../src/riot_client.rs) couvrent un téléchargement supplémentaire pendant la confirmation de connexion, une progression exprimée uniquement en pourcentage, l’annulation et un changement de compte. Les attentes de mise à jour disposent de leur propre délai. Quatre minutes sans progression ou trente minutes d’attente cumulée entraînent `game_launch_failed`.

## Contrôles manuels facultatifs

Pour examiner uniquement l’écran de progression, ouvrir le menu d’un profil et choisir **Aperçu de la connexion**. Vérifier la mention **Aucune connexion réelle**. Fermer avec **Échap** et contrôler que les accès récents sont inchangés.

Les vérifications suivantes nécessitent un client Riot installé et un compte de test autorisé. Les effectuer hors partie, depuis **Paramètres → Connexion → Ouvrir le Riot Client et se connecter**. Ne joindre aucun identifiant, mot de passe, code de vérification, jeton ou journal brut à un rapport public.

| Situation | Résultat attendu |
| --- | --- |
| Décocher **Lancer le jeu après la connexion** et tester avec le client fermé puis ouvert. | Une seule fenêtre Riot reste disponible, y compris lorsque le compte est déjà connecté. Le jeu reste fermé. |
| Riot demande une vérification supplémentaire. | La fenêtre Riot est disponible pour la vérification. La progression ne signale aucune réussite tant que Riot attend une réponse. |
| Demander **Annuler** ou appuyer sur **Échap** pendant l’attente. | Le bouton est désactivé pendant le traitement. Après confirmation de l’arrêt, une nouvelle tentative est possible. |
| Cliquer sur la croix pendant la progression. | **Réduire** conserve la session. **Échap** ferme d’abord le choix de fermeture. **Quitter** demande l’annulation et attend le nettoyage avant la sortie. |
| Un autre compte utilise déjà le jeu. | L’avertissement apparaît avant toute fermeture du jeu. Annuler l’avertissement et vérifier que la session existante reste disponible. |
| Activer le lancement et essayer deux comptes de test de régions différentes. | Chaque lancement correspond à la région du compte choisi. La langue demandée est appliquée si elle est disponible. |
| Une mise à jour ou une réparation intervient avant l’ouverture du jeu. | L’étape de lancement reste active pendant la mise à jour. Un nouveau téléchargement remplace les valeurs précédentes. La progression de téléchargement disparaît à la reprise du lancement. |
| La connexion échoue ou une vérification expire. | L’écran indique l’échec. **Fermer** permet de revenir à la liste sans attribuer une session confirmée au mauvais profil. |

Le [contrôle de démarrage](README.md) avec `--check-ui` vérifie la WebView masquée. Pour documenter une authentification, un changement de compte ou un lancement réel, indiquer séparément les contrôles effectivement réalisés et la version du client Riot.
