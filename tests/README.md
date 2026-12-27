# Vérifier League Accounts Panorama

Les tests s’exécutent sous Windows depuis la racine du projet. Installer les dépendances et construire l’interface selon le [guide de développement](../CONTRIBUTING.md) avant de démarrer.

| Suite | Commande PowerShell | Vérifications |
| --- | --- | --- |
| JavaScript | `npm.cmd test` | Comportement simulé du module de rendu du client |
| Interface compilée | `npm.cmd run test:csp` | Chargement des styles et des icônes sous la politique de sécurité de Tauri |
| Interface Panorama | `npm.cmd run test:ui` | Navigation, import simulé, personnalisation, progression et accessibilité |
| Rust | `cargo test --release --workspace --all-targets --features leagueaccounts-app/custom-protocol --locked` | Logique native, profils, stockage de test, import et export, coordination des tâches |
| Démarrage natif | `.\target\release\LeagueAccountsV1.exe --check-ui` | Contrôle local distinct après compilation du binaire. Quitter toute instance ouverte et vérifier le code de sortie avec la commande du [guide de développement](../CONTRIBUTING.md). |

Pour la version 1.0.0, vérifier les résultats des quatre suites et du démarrage natif sur le commit destiné à la publication. Le [guide de développement](../CONTRIBUTING.md) décrit ensuite la création du ZIP et la vérification de son empreinte SHA-256.

## Limites

Les tests d’interface utilisent des profils fictifs et une simulation du client. Certaines vérifications Rust recourent à des services locaux de test et à des fonctions Windows. Les contrôles automatisés ne garantissent pas la disponibilité d’OP.GG, une authentification réelle, une bascule de compte sur Riot ou le lancement du jeu.

## Références

- [Scénarios et vérifications manuelles de Panorama](V1.md)
- [Cycle de vie de la connexion](LOGIN_LIFECYCLE.md)
