# Développer League Accounts Panorama

Ce guide décrit la compilation, les tests et la préparation de League Accounts Panorama pour Windows x64 dans le dépôt [Haykes/League-Account-Manager](https://github.com/Haykes/League-Account-Manager). Pour lancer l’application à partir du ZIP, consulter le [guide utilisateur](docs/guide.md).

## Préparer Windows

Installer Node.js 24 avec npm, Rust stable pour la cible MSVC x64, les outils de compilation Visual Studio C++ avec le SDK Windows et Microsoft Edge WebView2. Les tests de l’interface utilisent Microsoft Edge ou Chrome. La création de l’archive demande Python 3.11 ou plus récent.

Le [fichier Rust](rust-toolchain.toml) sélectionne le canal stable sur chaque système pour que Dependabot puisse lire les dépendances sous Linux. Pour l’exécutable portable, la CI Windows utilise MSVC x64 afin d’intégrer le chargeur WebView2 au binaire.

Ouvrir PowerShell dans le dossier contenant `package.json` et `Cargo.toml`. Vérifier que `rustc -vV` indique `x86_64-pc-windows-msvc` comme hôte. Si nécessaire, sélectionner cette chaîne de compilation pour ce dossier avec `rustup override set stable-x86_64-pc-windows-msvc`. La première installation des dépendances peut nécessiter un accès réseau.

```powershell
npm.cmd ci --ignore-scripts
```

## Prévisualiser les changements

| Commande | Environnement |
| --- | --- |
| `npm.cmd run dev` | Démonstration Vite avec des comptes fictifs. Ouvrir `http://localhost:1420/` puis arrêter le serveur avec Ctrl + C. |
| `npm.cmd run tauri dev` | Application Windows native. Elle peut accéder aux données locales et aux services réels. Quitter la version installée avant de la lancer. |

Privilégier la démonstration pour les captures, la mise en page et les interactions. Garder les données personnelles hors des captures et des fichiers de test.

## Produire l’exécutable portable

```powershell
npm.cmd run build
cargo build --release --workspace --bins --features leagueaccounts-app/custom-protocol --locked
```

Le premier appel vérifie les ressources intégrées, contrôle les types TypeScript et génère `dist`. Le second intègre cette interface au binaire `target\release\LeagueAccountsV1.exe`. Rejouer les deux commandes après un changement de l’interface. Ces commandes produisent le programme seul. Elles ne publient rien.

## Tester

Après compilation de l’interface, exécuter les trois suites dans le même dossier.

```powershell
npm.cmd test
npm.cmd run test:csp
npm.cmd run test:ui
cargo test --release --workspace --all-targets --features leagueaccounts-app/custom-protocol --locked
```

Pour tester le chargement du binaire, quitter d’abord toute autre instance de Panorama. Une seconde instance peut se terminer sans exécuter ce contrôle.

```powershell
$exe = (Resolve-Path -LiteralPath '.\target\release\LeagueAccountsV1.exe').Path
$test = Start-Process -FilePath $exe -ArgumentList '--check-ui' -WindowStyle Hidden -Wait -PassThru
if ($test.ExitCode -ne 0) { throw "Échec du démarrage WebView2, code $($test.ExitCode)" }
```

Le mode `--check-ui` initialise les journaux et lit les réglages, sans charger la liste des comptes ni démarrer le planificateur. Il attend la confirmation de la WebView masquée. Le code 0 indique une interface prête. Le code 2 signale un délai de 30 secondes dépassé. La procédure complète et les limites figurent dans [tests/README.md](tests/README.md).

## Repères dans les sources

| Composant | Fichiers |
| --- | --- |
| Interface et actions | [main.ts](ui/src/main.ts), [edition.ts](ui/src/edition.ts), [window-frame.ts](ui/src/window-frame.ts) |
| Apparence, ordre et état de session | [appearance.ts](ui/src/appearance.ts), [reorder.ts](ui/src/reorder.ts), [session.ts](ui/src/session.ts) |
| Connexion et progression | [login.ts](ui/src/login.ts), [login_control.rs](src-tauri/src/login_control.rs), [riot_client.rs](src/riot_client.rs) |
| Profils publics et images | [portraits.ts](ui/src/portraits.ts), [profile.rs](src-tauri/src/profile.rs), [récupération des profils](src/rank_fetcher/profile.rs) |
| Comptes, import et export | [account_manager.rs](src/account_manager.rs), [commandes Tauri](src-tauri/src/main.rs) |

## Préparer l’archive Windows de Panorama 1.0.0

Vérifier que `Cargo.toml`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` et `package.json` indiquent tous `1.0.0`. Vérifier également les versions des paquets du projet dans `Cargo.lock` et `package-lock.json`.

Après la compilation et les tests ci-dessus, exécuter depuis la racine du dépôt la commande suivante.

```powershell
python scripts/package.py
```

Le script crée deux fichiers locaux sans rien publier sur GitHub.

- `release/League-Account-Manager-1.0.0-Windows-x64.zip`
- `release/League-Account-Manager-1.0.0-Windows-x64.zip.sha256`

Vérifier l’empreinte du ZIP, puis contrôler le guide, les captures de démonstration et les licences dans l’archive extraite. Exclure toute donnée personnelle, tout journal et tout export de comptes du dépôt et de l’archive.

```powershell
$zip = '.\release\League-Account-Manager-1.0.0-Windows-x64.zip'
$attendu = ((Get-Content -LiteralPath "$zip.sha256" -Raw).Trim() -split '\s+')[0]
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $attendu) {
    throw "L’empreinte SHA-256 du ZIP ne correspond pas."
}
```

## Publier sur GitHub

Attendre que la compilation, les quatre suites de tests, le démarrage de WebView2 et la création du ZIP réussissent sur `windows-latest` dans GitHub Actions. Pour la première version, poser le tag `v1.0.0` sur le commit validé et joindre à la publication le ZIP et le fichier `.zip.sha256` issus de cette même exécution.
