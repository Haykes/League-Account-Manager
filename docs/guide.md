# Guide de League Accounts Panorama

Version 1.0.0 pour Windows x64

## Démarrer

1. Extrais **League-Account-Manager-1.0.0-Windows-x64.zip** dans un dossier que tu souhaites conserver. L’application utilise Microsoft Edge WebView2 pour l’interface et le Riot Client pour la connexion.
2. Ouvre **LeagueAccountsV1.exe** depuis le dossier extrait. Le programme portable est non signé. Il ne nécessite ni Node.js ni Rust pour être utilisé.
3. Choisis la langue au premier lancement. Si tu viens de LeagueAccounts classique, passe à la section suivante. Sinon, appuie sur **Ctrl + N**, renseigne ton identifiant de connexion et ton mot de passe, vérifie la région puis clique sur **Ajouter le compte**. Le **Riot ID** public est facultatif.
4. Pour découvrir le déroulement sans te connecter, fais un clic droit sur un profil et choisis **Aperçu de la connexion**. **Échap** ferme l’aperçu. Il ne lance pas Riot et ne modifie pas les accès récents.

Si tu déplaces le dossier du programme, vérifie la cible de ton raccourci. Si le démarrage automatique était actif, décoche **Paramètres → Général → Lancer au démarrage de Windows**, enregistre, puis réactive cette option depuis le nouvel emplacement et enregistre à nouveau.

## Importer depuis LeagueAccounts classique

1. Dans l’application classique, crée un export JSON dans un dossier privé. Utilise un fichier distinct des fichiers de travail `league_accounts.json` et `settings.json`.
2. Dans Panorama, ouvre **Paramètres → Données → Importer**. Quand la bibliothèque est vide, le bouton **Importer** est aussi proposé à l’accueil.
3. Sélectionne le fichier JSON et consulte le bilan. Un compte déjà présent avec le même identifiant de connexion et la même région est ignoré. Ses données ne sont pas écrasées.
4. Pour compléter un profil, fais un clic droit puis **Modifier**. Vérifie le Riot ID public, complète le mot de passe si nécessaire et clique sur **Enregistrer**. Vérifie la région sur la fiche du compte.

> **Garde l’export privé.** Un ancien fichier peut contenir des mots de passe en clair. Ne le joins pas à un signalement de problème et ne le dépose pas sur GitHub.

**Région ou identifiant de connexion incorrect ?** Ces deux champs sont fixés à la création. Utilise **Ctrl + N** avec le bon serveur et le bon **ID de compte (identifiant)**. Vérifie que le nouveau profil fonctionne avant d’envisager de retirer l’ancien.

**Si l’import échoue**, vérifie que le fichier est un export JSON encodé en UTF-8. Une région ou une langue non reconnue peut faire refuser tout l’import. Une entrée sans identifiant de connexion ou dont le mot de passe ne peut pas être enregistré peut être ignorée.

## Reconnaître le bon compte

| Indication | Signification |
| --- | --- |
| Identifiant de connexion | Nom privé utilisé pour ouvrir la session Riot. |
| Riot ID | Nom public et tag, par exemple `Orée#AUBE`. Il sert avec la région à retrouver le profil et les statistiques. |
| Profil sélectionné | Compte affiché en grand. Le sélectionner ne change pas la session. |
| Coche verte | Le client local a confirmé la session de ce profil. Riot peut être connecté sans que le jeu soit ouvert. |
| Continuer | Reprend le parcours de connexion pour ce profil, selon les réglages actuels. |

En cas de doute, la coche est masquée. L’état est revérifié au retour dans la fenêtre et environ toutes les 25 secondes quand elle est visible.

## Se connecter

1. Dans **Paramètres → Connexion**, conserve **Ouvrir le Riot Client et se connecter** pour le fonctionnement habituel. Pour essayer hors partie sans démarrer le jeu, décoche **Lancer le jeu après la connexion** et enregistre.
2. Choisis **LoL** ou **TFT**, sélectionne le bon compte et vérifie la région. Clique sur **Se connecter** ou **Continuer**. Si TFT n’est pas installé, l’option de lancement du jeu ouvre League of Legends.
3. Si une autre session League est ouverte, lis la demande de confirmation avant de la fermer. En pleine partie, annule le changement de compte.
4. Termine les éventuelles vérifications dans le Riot Client. **Annuler** ou **Échap** demande l’arrêt de la connexion en cours. **Fermer** quitte l’écran de résultat.

Pour utiliser **Saisir dans la fenêtre précédente**, affiche d’abord l’écran de connexion du Riot Client, puis reviens directement dans Panorama. Cette méthode tente de saisir les identifiants dans la fenêtre Riot précédente. Elle ne confirme pas la réussite de la connexion et ne lance pas le jeu. Une saisie peut apparaître dans **Récents**. **Dernier accès** nécessite une connexion confirmée.

## Organiser et personnaliser

- Appuie sur **P** pour alterner entre **Panorama** et **Bibliothèque**. La bibliothèque propose la liste et les cartes. Si Panorama disparaît, agrandis la fenêtre ou choisis une valeur plus basse dans **Paramètres → Général → Taille de l’interface**.
- Fais un clic droit sur le compte puis choisis **Personnaliser**. Dans la bibliothèque, le grand portrait de la fiche ouvre aussi l’éditeur. Dans Panorama, utilise le crayon près du nom du paysage.
- Choisis un des dix paysages, une couleur et son symbole, puis un libellé de 20 caractères maximum si tu le souhaites. Sans libellé, le nom de la couleur reste dans l’éditeur et la recherche. Le rôle choisi est visible en mode LoL. Ces choix ne changent rien dans League.
- Avec **Ctrl + F** ou **Ctrl + K**, cherche un profil par pseudo, région ou libellé. En mode LoL, tu peux combiner les critères. La recherche `mid duo` retrouve par exemple un profil avec le rôle **Mid** et le libellé **Duo**.
- Dans **Mon image…**, choisis un PNG, JPEG ou WebP de 12 Mio et 36 mégapixels maximum. Clique sur **Enregistrer** pour conserver le décor sur ce PC.
- Glisse un portrait ou utilise **Alt + ↑** et **Alt + ↓**. Dans **Filtres**, le tri devient **Ordre personnalisé**. Décoche **Favoris en tête** pour mélanger les groupes. **Récents** conserve son ordre chronologique.
- Le bouton **Réduire** garde l’application ouverte. La croix propose **Réduire** ou **Quitter**. **Échap** ferme ce choix. **Alt + F4** demande directement la fermeture. Le carré agrandit ou restaure la fenêtre.

## Rangs, icônes et animations

Dans **Paramètres → Mise à jour des rangs**, choisis la fréquence de l’actualisation automatique. Par défaut, elle est de 30 minutes. **Ctrl + R** demande une actualisation manuelle. **Ctrl + Maj + R** force une nouvelle demande de mise à jour des rangs, dans les limites imposées par OP.GG.

Pour les profils visibles, l’application vérifie chaque minute si les données des **portraits** ont au moins cinq minutes. Désactiver l’actualisation automatique des rangs n’arrête pas les demandes de portraits. Une nouvelle icône peut apparaître avec un décalage sur OP.GG.

Les options **Agrandir le texte**, **Renforcer le contraste** et **Masquer le paysage** se trouvent dans **Paramètres → Affichage**.

Dans **Paramètres → Affichage**, le réglage **Réduire les animations** est prioritaire. Pour garder le mouvement sur l’écran de connexion lorsque Windows limite les effets, décoche ce réglage, active **Animer la connexion même si Windows réduit les animations** puis enregistre.

## Raccourcis

| Action | Touches |
| --- | --- |
| Rechercher un profil | Ctrl + F ou Ctrl + K |
| Ajouter un compte | Ctrl + N |
| Sélectionner un profil | Flèches |
| Voir les statistiques du profil | Entrée |
| Changer de vue | P |
| Déplacer un profil | Alt + ↑ ou Alt + ↓ |
| Choisir LoL ou TFT | Ctrl + 1 ou Ctrl + 2 |
| Actualiser les données | Ctrl + R ou F5 |
| Forcer une demande d’actualisation des rangs | Ctrl + Maj + R ou Maj + F5 |
| Lancer la connexion au profil sélectionné | Ctrl + Maj + V |
| Ouvrir les paramètres | Ctrl + virgule |

Utilise les raccourcis de profil hors des champs de saisie. Dans le menu contextuel, les flèches déplacent la sélection, **Entrée** valide et **Échap** ferme le menu. Retrouve la liste dans **Paramètres → Données → Raccourcis clavier**.

## Sauvegarde et confidentialité

Dans **Paramètres → Données → Exporter**, crée un fichier JSON contenant les identifiants de connexion, les Riot ID, les descriptions et les classements. **Les mots de passe sont exclus.** Les favoris, les accès récents, les images personnelles et la personnalisation restent sur le PC. Si tu importes ce fichier dans une nouvelle bibliothèque, tu devras saisir chaque mot de passe dans **Modifier**.

Dans le champ **Riot ID**, indique uniquement le nom public et le tag. Panorama peut transmettre le contenu du champ au service de classement, même sans tag. Ne saisis jamais ton identifiant privé ou un mot de passe à cet endroit.

Les fichiers des comptes, les réglages et les journaux sont dans `%APPDATA%\LeagueAccounts-Haykes`. Les mots de passe enregistrés utilisent le Gestionnaire d’identification Windows. Les préférences visuelles et les images personnelles restent dans le stockage local de WebView2. L’effacement de ce stockage peut les supprimer.

La commande **Copier le mot de passe** place temporairement le mot de passe dans le presse-papiers. Après 30 secondes, Panorama tente de l’effacer si l’application est toujours ouverte et que le contenu n’a pas changé.

Les données de profil dépendent d’OP.GG et de son service d’images. Les demandes utilisent le Riot ID, la région et parfois l’identifiant public du profil. Les liens **DPM** et **OP.GG** ouvrent le navigateur. Les mises à jour du programme se font manuellement.

## Résoudre un problème

| Problème | À vérifier |
| --- | --- |
| Le compte a été ignoré à l’import | Recherche le profil par identifiant et région, puis utilise **Modifier** pour le compléter. |
| Le bouton propose de modifier le compte | Complète le mot de passe manquant dans **Modifier**. |
| Icône absente ou rang indisponible | Vérifie le Riot ID complet et la région. Essaie **Ctrl + R** et attends si OP.GG limite les requêtes. En attendant, le portrait précédent ou les initiales peuvent apparaître. |
| Le Riot Client est introuvable | Vérifie son installation, ouvre-le pour terminer ses mises à jour, puis réessaie. |
| Panorama est indisponible | Vérifie qu’au moins un compte est enregistré. Il faut une zone d’affichage de 910 × 570 pixels CSS. |
| Le raccourci ouvre une autre installation | Attends la fin de la connexion puis quitte Panorama. Vérifie le chemin de **LeagueAccountsV1.exe** dans les propriétés du raccourci. |

Pour diagnostiquer un incident, ouvre **Paramètres → Données → Dossier des logs**. Note la version, les étapes et le message observé. Masque les informations personnelles avant de partager une capture ou un extrait de journal.

Projet indépendant dérivé de **Tariolle/LeagueAccounts 3.6.2**, sans affiliation avec Riot Games ou OP.GG. Les fichiers **LICENSE** et **THIRD_PARTY_ASSETS.md** accompagnent l’application.
