# League Accounts Panorama 1.0.0

Première version de Panorama pour Windows x64. Elle réunit les comptes League of Legends et Teamfight Tactics dans une bibliothèque et permet de se connecter au profil choisi avec le Riot Client.

[Télécharger pour Windows](https://github.com/Haykes/League-Account-Manager/releases/latest) · [Guide utilisateur](docs/guide.md) · [Guide de développement](CONTRIBUTING.md)

## Choisir un compte

- La vue **Panorama** présente le profil sélectionné, son rang et les commandes de connexion. La **Bibliothèque** propose une liste et des cartes. La touche **P** permet de passer d’une vue à l’autre.
- Chaque compte peut avoir un paysage, une couleur, un libellé et un rôle. En mode LoL, la recherche accepte plusieurs critères, comme `mid duo`.
- Les favoris et les accès récents facilitent la sélection. Pour définir ton propre ordre, fais glisser un portrait ou utilise **Alt + ↑** et **Alt + ↓**.
- Les rangs, icônes et statistiques dépendent des données publiques disponibles sur OP.GG. Les portraits de champions sont chargés pour la fiche LoL active.

## Se connecter

- La coche verte indique la session confirmée par le client local. Tu peux examiner un autre profil sans changer de session.
- L’écran de connexion reprend le portrait et le décor du profil. Les lecteurs d’écran annoncent le résultat. Un clic droit sur le compte puis **Aperçu de la connexion** permet de découvrir les étapes sans lancer Riot.
- Dans **Paramètres → Affichage**, tu peux agrandir le texte, renforcer le contraste, masquer le paysage ou réduire les animations.
- Le bouton **Réduire** garde l’application ouverte. La croix propose **Réduire** ou **Quitter**. Lorsque la fenêtre est réduite, Panorama demande à WebView2 de limiter son utilisation de mémoire.

## Installer et importer

Extrais `League-Account-Manager-1.0.0-Windows-x64.zip` et lance `LeagueAccountsV1.exe`. Le programme portable est non signé et utilise Microsoft Edge WebView2.

Pour reprendre tes comptes de LeagueAccounts classique, crée un export JSON dans cette application, puis ouvre **Paramètres → Données → Importer** dans Panorama. Garde le fichier confidentiel. Les anciens exports peuvent contenir des mots de passe en clair. Les exports de Panorama excluent les mots de passe.

Les [tests automatisés](tests/README.md) utilisent des profils fictifs et ne couvrent pas la connexion à un vrai compte Riot ni le lancement d’une partie.

Panorama dérive de [Tariolle/LeagueAccounts 3.6.2](https://github.com/Tariolle/LeagueAccounts/tree/2fc394752a9ce5a61c658f4eb517ea19cfd13d4a). Voir la [licence du code](LICENSE) et les [crédits des ressources](THIRD_PARTY_ASSETS.md).
