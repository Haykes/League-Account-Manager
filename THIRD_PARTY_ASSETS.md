# Ressources et crédits · League Accounts Panorama 1.0.0

Panorama dérive de [Tariolle/LeagueAccounts 3.6.2](https://github.com/Tariolle/LeagueAccounts/tree/2fc394752a9ce5a61c658f4eb517ea19cfd13d4a). La [licence MIT](LICENSE) s’applique au code du projet. Les illustrations, animations et polices conservent leurs conditions d’utilisation respectives.

## Créations pour Panorama

Les deux planches **Paysages** (`ui/public/scenes/paysages.png`, quatre décors) et **Horizons** (`ui/public/scenes/horizons.png`, six décors) ont été générées pour Panorama. Le monogramme **Prisme** est une création originale pour l’application. La version vectorielle de la barre de titre figure dans `ui/public/mark.svg`. Ses déclinaisons pour Windows et l’interface figurent dans `src-tauri/icons/` et `ui/public/icon.png`. Ces fichiers sont intégrés au programme.

L’animation de connexion utilise du SVG et du CSS locaux. Le décor choisi et le portrait de profil, ou les initiales, accompagnent la progression. Les images personnelles ajoutées via **Mon image…** restent sur le PC et ne font pas partie de la livraison.

## Ressources des profils en ligne

Les icônes d’invocateur et les portraits de champions sont des illustrations de Riot Games. Ils sont chargés à la demande à partir des profils LoL publics sur `op.gg` et de leur serveur d’images `opgg-static.akamaized.net`. Ces fichiers distants ne figurent pas dans le manifeste des ressources locales. Leur mise à jour dépend d’OP.GG.

Les emblèmes de classement intégrés, y compris les miniatures et les visuels des rangs LoL et TFT, restent la propriété de Riot Games. Les illustrations et les polices de Riot Games ne relèvent pas de la licence MIT du code.

## Ressources du projet d’origine

Les indications suivantes reprennent en français les [mentions de Tariolle/LeagueAccounts](https://github.com/Tariolle/LeagueAccounts/blob/2fc394752a9ce5a61c658f4eb517ea19cfd13d4a/THIRD_PARTY_ASSETS.md). Les descriptions des cartes, menus et animations concernent l’interface d’origine.

### Éléments du client League

Les illustrations, polices et animations de Riot Games sous `ui/public/league/` proviennent des archives du client diffusées par CommunityDragon pour le patch **16.20**. Riot Games, Inc. conserve tous les droits sur ces ressources, exclues de la licence MIT du dépôt.

Le manifeste `ui/public/league/manifest.json` enregistre l’URL d’origine, la taille en octets et l’empreinte SHA-256 de chaque ressource intégrée qu’il répertorie. L’interface charge ces fichiers localement, sans contacter CommunityDragon à l’exécution. Cet ensemble ne contient aucun fichier audio ou vidéo.

| Ressources | Origine |
| --- | --- |
| Emblèmes de classement League et miniatures LoL/TFT | `rcp-fe-lol-static-assets` |
| Illustration grand format du rang non classé | `rcp-fe-lol-shared-components/unranked.png`, référencée par `lol-regalia-emblem-element` via `--regalia-emblem-unranked` |
| Polices Beaufort for LoL et Spiegel | `rcp-fe-lol-typekit` |
| Arrière-plans du client, éléments de navigation et Poro affiché en cas de recherche vide | `rcp-fe-lol-static-assets` |
| Sélecteur de jeu TFT | `rcp-fe-lol-parties` |
| Ornement des boîtes de dialogue, support et icône du bouton de fermeture, séparateur du titre | `rcp-fe-lol-uikit` |
| Cases à cocher, flèches et coches des menus déroulants, surbrillances de navigation, icônes d’action et pointe des infobulles | `rcp-fe-lol-uikit` |
| Boutons radio | `rcp-fe-lol-parties` |
| Indicateur de chargement et icônes utilitaires | `rcp-fe-lol-static-assets` |
| Commandes de fenêtre | `rcp-fe-lol-navigation` |

Dans le projet d’origine, les cartes et l’écran de connexion utilisent le grand emblème non classé. Le filtre de rang de l’en-tête conserve les miniatures du client. Le CSS compense les marges transparentes de l’illustration. Les emblèmes restent fixes au survol. Le cadre des boîtes de dialogue suit la structure `lol-uikit-dialog-frame` observée dans l’écran de personnalisation de l’identité du client.

L’auteur du projet d’origine a comparé les commandes aux écrans Collection, Profil, Paramètres, TFT et Runes du client. Les composants de référence sont `lol-uikit-flat-button`, `lol-uikit-framed-dropdown`, `lol-uikit-flat-checkbox`, `lol-uikit-navigation-item`, `lol-uikit-scrollable` et `lol-uikit-tooltip`. Les polices suivent la correspondance définie par le client. Les boutons, sélecteurs, cases à cocher et boutons radio HTML natifs préservent la navigation au clavier. Les animations respectent les préférences de réduction des mouvements. L’affichage fonctionne sans le client League ni Pengu Loader.

Les cadres de comptes reprennent les structures `.tft-player-card`, `.inner-border-1` et `.inner-border-2` du composant `lol-parties`, observées dans le client le 12 octobre 2026. Le CSS dessine trois filets carrés de 1 px, un fond intérieur translucide `#010a13` et un dégradé de survol de `#c89b3c` à `#f0e6d2`. Les pseudo-éléments imbriquent les filets sans déplacer le contenu. Les cartes des vues grille et liste partagent ce cadre. Le focus au clavier et la sélection reprennent l’apparence au survol. Les dimensions des icônes latérales compensent leurs marges transparentes sans modifier les images d’origine.

### Animation de chargement

L’écran de démarrage utilise l’animation vectorielle `hextech-loading-animation` du client, au format Lottie (`loader_large_v2`, 300 × 300, 70 images à 30 images par seconde). Le client l’intègre directement à `rcp-fe-lol-shared-components.js`. Le projet la conserve donc hors du manifeste dans `ui/src/assets/hextech-loader.json`, un fichier de 8 219 octets dont l’empreinte SHA-256 est `04cd03caf513e877dd688aa5573ddf373b5ce40b7d06c58d7710327e965717af`. Le moteur SVG de `lottie-web`, sous licence MIT, assure le rendu comme dans le client.

Les menus déroulants encadrés, le menu contextuel, le compte à rebours du classement et les paramètres suivent les composants `lol-uikit-framed-dropdown` et `lol-uikit-context-menu`, l’en-tête du classement et la boîte de dialogue des paramètres du client observés le 12 octobre 2026.

### Vérification des ressources du client

- Vérifier les fichiers du manifeste avec `npm run assets:verify`.
- Pour restaurer des fichiers manquants, utiliser `node scripts/league-assets.mjs --fetch`. Les fichiers valides existants sont conservés.
- Examiner toute différence d’empreinte avant de changer le manifeste. Le réseau de diffusion peut réencoder un PNG sans modifier son apparence.
- Pour changer de patch, mettre à jour la version source du script, contrôler le rendu des illustrations et des animations, puis régénérer le manifeste et les aperçus.

### Polices pour le chinois

Deux familles de polices libres fournissent les glyphes chinois absents des polices League. Elles utilisent la [SIL Open Font License 1.1](https://openfontlicense.org), qui permet leur intégration et la création de sous-ensembles.

- **Noto Sans SC** (`noto-sans-sc-{regular,medium,bold}.otf`) sert à l’interface. Sa forme sans empattement correspond à la graisse du texte latin de 12 à 13 px. © 2014-2020 Adobe (http://www.adobe.com/). Dessin des caractères par Ryoko NISHIZUKA 西塚涼子 pour les kana, le bopomofo et les idéogrammes, Paul D. Hunt pour le latin, le grec et le cyrillique, et Sandoll Communications 산돌커뮤니케이션, Soo-young JANG 장수영 et Joo-yeon KANG 강주연 pour les éléments, lettres et syllabes du hangeul.
- **LXGW WenKai** (霞鹜文楷, `lxgw-wenkai-{regular,medium}.ttf`) accompagne Beaufort pour les titres, où ses traits manuscrits restent lisibles. En l’absence de variante Bold, les graisses 400 à 500 et 600 à 900 sont déclarées séparément. Création de LXGW / Fontworks Inc. Copyright 2021-2026 [LXGW](https://github.com/lxgw/LxgwWenKai). Copyright 2020 [The Klee Project Authors](https://github.com/fontworks-fonts/Klee).

Ces deux familles intégrées évitent les variations de rendu entre machines et la redistribution de polices du système Windows.

La commande `node scripts/cjk-font.mjs` génère les sous-ensembles des deux familles à partir des caractères utilisés par l’interface. Dans le projet d’origine, cela représente 764 caractères sur environ 20 000 par police et un total voisin de 1,2 Mo pour les cinq fichiers, contre 70 Mo pour les polices complètes. Relancer le script après toute modification des textes de l’interface. Il lit les fichiers sources dans les répertoires de polices Windows, signale les polices absentes et les ignore. Le dépôt ne contient pas les polices sources complètes.

La commande `npm run assets:verify` exclut ces polices. Le manifeste `ui/public/league/manifest.json` recense les ressources de Riot Games et leurs URL d’origine.

## Marques

League Accounts Panorama est un projet communautaire indépendant, sans affiliation avec Riot Games ni approbation de sa part. Riot Games, League of Legends et Teamfight Tactics sont des marques commerciales ou des marques déposées de Riot Games, Inc.

<details>
<summary>Mentions originales du projet d’origine relatives aux droits et licences</summary>

The artwork, fonts and animations under `ui/public/league/` are Riot Games assets, distributed through CommunityDragon's patch **16.20** client archive. They are not covered by this repository's MIT license. Riot Games, Inc. retains all rights to these materials.

The loading screen plays the client's own `hextech-loading-animation` (Lottie `loader_large_v2`, 300×300, 70 frames at 30 fps). The client embeds it as data in `rcp-fe-lol-shared-components.js` rather than shipping a file, so it lives outside the manifest, in `ui/src/assets/hextech-loader.json` (8,219 bytes, SHA-256 `04cd03caf513e877dd688aa5573ddf373b5ce40b7d06c58d7710327e965717af`). It is vector-only and plays through `lottie-web`'s SVG renderer (MIT), as in the client.

Chinese text needs glyphs the League typekit does not ship. Two open-source families cover it, both under the [SIL Open Font License 1.1](https://openfontlicense.org), which permits bundling and subsetting:

- **Noto Sans SC** (`noto-sans-sc-{regular,medium,bold}.otf`) — the interface face. A sans-serif matches the weight of the Latin text at 12–13px.
- **LXGW WenKai** (霞鹜文楷, `lxgw-wenkai-{regular,medium}.ttf`) — the display face, for the Beaufort-stacked headings where its handwritten strokes are legible and distinctive. It ships no Bold, so it is declared for 400–500 and 600–900 separately.

League Accounts is an independent community project, not endorsed by Riot Games. Riot Games, League of Legends and Teamfight Tactics are trademarks or registered trademarks of Riot Games, Inc.

</details>
