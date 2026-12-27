# League Accounts Panorama

Retrouve tes comptes **League of Legends** et **Teamfight Tactics** sur Windows, compare leurs rangs et choisis le profil à ouvrir dans le Riot Client.

**Version 1.0.0** · Windows x64 · Application portable · Microsoft Edge WebView2 requis

[Télécharger pour Windows](https://github.com/Haykes/League-Account-Manager/releases/latest) · [Guide utilisateur](docs/guide.md) · [Notes de version](README-V1.md) · [Compilation](CONTRIBUTING.md)

![Vue Panorama avec huit comptes fictifs et le profil Orée sélectionné, son rang et les commandes de connexion](docs/screenshots/panorama-1.0.0.png)

*Démonstration avec des comptes fictifs. La coche verte indique la session reconnue par le client local. Tu peux consulter les autres profils sans changer de session.*

## Démarrer sur Windows

1. Sur la [page de téléchargement](https://github.com/Haykes/League-Account-Manager/releases/latest), choisis `League-Account-Manager-1.0.0-Windows-x64.zip`. Les archives **Source code** servent à compiler le projet.
2. Extrais le ZIP dans un dossier que tu souhaites conserver. Ouvre `LeagueAccountsV1.exe`. Le programme est non signé.
3. Appuie sur **Ctrl + N** pour ajouter un compte. L’**ID de compte (identifiant)** sert à la connexion. Le **Riot ID** public, par exemple `Orée#AUBE`, et la région servent à retrouver les statistiques.
4. Pour découvrir l’animation sans lancer Riot, fais un clic droit sur le profil et choisis **Aperçu de la connexion**. **Échap** ferme la simulation.
5. Pour te connecter, sélectionne **LoL** ou **TFT**, vérifie le profil et clique sur **Se connecter**. Pour un premier essai hors partie, tu peux décocher **Paramètres → Connexion → Lancer le jeu après la connexion**.

## Importer depuis LeagueAccounts classique

Crée un export JSON dans LeagueAccounts classique. Dans Panorama, ouvre **Paramètres → Données → Importer** et sélectionne cet export. Un compte déjà présent avec le même identifiant et la même région est ignoré. Si un mot de passe manque, ouvre **… → Modifier** sur le profil concerné, renseigne-le et enregistre.

> **Garde les exports confidentiels.** Un ancien fichier peut contenir des mots de passe en clair. Panorama les exclut de ses exports, qui contiennent toujours des identifiants de connexion et des descriptions. Ne les joins jamais à un rapport de bug.

## Retrouver le bon profil

La vue **Panorama** met en avant le compte sélectionné. Dans la **Bibliothèque**, la liste et les cartes permettent de comparer plusieurs comptes. Un repère de couleur, un paysage, un libellé et un rôle facultatif aident à les distinguer.

![Bibliothèque en liste avec huit profils fictifs, les classements Solo/Duo et Flex et les matchs récents du profil sélectionné](docs/screenshots/liste-1.0.0.png)

| Besoin | Commande |
| --- | --- |
| Rechercher un profil | **Ctrl + F** ou **Ctrl + K**, puis un pseudo, un libellé ou un rôle en mode LoL |
| Passer de Panorama à la bibliothèque | **P** |
| Personnaliser un compte | Clic droit → **Personnaliser** |
| Déplacer un profil | Glisser son portrait ou utiliser **Alt + ↑** et **Alt + ↓** |
| Ouvrir les statistiques | **Entrée** sur le profil sélectionné |
| Actualiser les données | **Ctrl + R** ou **F5** |

Dans **Paramètres → Affichage**, tu peux agrandir le texte, renforcer le contraste, masquer le paysage ou réduire les animations. Le [guide utilisateur](docs/guide.md) détaille les raccourcis, la personnalisation et les solutions aux problèmes courants.

## Données et confidentialité

- Windows conserve les mots de passe dans le Gestionnaire d’identification. Les fichiers de comptes, les réglages et les journaux se trouvent dans `%APPDATA%\LeagueAccounts-Haykes`. Les images personnelles et les préférences visuelles restent dans le stockage local de WebView2.
- Les rangs et portraits dépendent d’OP.GG. Les requêtes utilisent le Riot ID public, la région et parfois un identifiant public de profil. Renseigne uniquement ton pseudo public et son tag dans le champ **Riot ID**.
- Le Riot Client gère l’authentification et les éventuelles vérifications. Les mises à jour de Panorama sont manuelles.

## Développement et licences

Panorama utilise Tauri, Rust, TypeScript et Vite. Le [guide de développement](CONTRIBUTING.md) présente la démonstration sur comptes fictifs et la compilation Windows. Les [tests automatisés](tests/README.md) ne couvrent pas la connexion à un vrai compte Riot.

Panorama est une adaptation indépendante de [Tariolle/LeagueAccounts 3.6.2](https://github.com/Tariolle/LeagueAccounts/tree/2fc394752a9ce5a61c658f4eb517ea19cfd13d4a). Le code est distribué sous [licence MIT](LICENSE). Les illustrations, polices et animations ont leurs propres [conditions et crédits](THIRD_PARTY_ASSETS.md).

Projet indépendant, sans affiliation avec Riot Games ou OP.GG. League of Legends et Teamfight Tactics sont des marques de Riot Games.
