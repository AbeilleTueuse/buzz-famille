# Architecture Technique — Buzz Famille

## 1. Vue d'ensemble du monorepo

Le dépôt est un monorepo TypeScript strict géré avec `npm workspaces` :

```text
buzz-famille/
├── packages/
│   └── shared/          # @buzz/shared — types, schémas Zod, constantes, contrats Socket.IO
├── apps/
│   ├── server/          # @buzz/server — Fastify + Socket.IO + SQLite (Drizzle) + RoundRegistry
│   └── web/             # @buzz/web — React + Vite + Tailwind + GSAP + Howler + Canvas Confetti
├── data/
│   └── seed_questions.json   # 15 questions françaises de démonstration
├── assets/
│   ├── characters/      # Sprites 2D cartoon & futures caricatures familiales
│   └── sfx/             # Effets sonores locaux (buzz, tarte, bombe, applaudissements)
├── storage/             # (hors Git) SQLite local + storage/tts/*.mp3
├── docs/
│   ├── GAME_DESIGN.md
│   └── ARCHITECTURE.md
└── AGENTS.md
```

## 2. Machine à états autoritaire du serveur

Le serveur pilote exclusivement les transitions d'état et diffuse un `GameStateSnapshot` immuable à tous les clients connectés (`/tv`, `/play`, `/admin`).

```mermaid
stateDiagram-v2
    [*] --> HOME_MENU
    HOME_MENU --> LOBBY : Menu JOUER
    LOBBY --> HOME_MENU : Retour
    LOBBY --> ROUND_INTRO : Démarrer la partie
    ROUND_INTRO --> THEME_SELECT : Fin intro manche
    THEME_SELECT --> QUESTION_READING : Thème choisi (ou chrono)
    QUESTION_READING --> ANSWERING : Fin lecture TTS / délai
    ANSWERING --> REVEAL : Tous ont répondu ou timer écoulé
    REVEAL --> ACTION_PHASE : Manche avec action (ex. tarte, bombe, vol)
    REVEAL --> SCOREBOARD : Fin question sans action (ou dernière question)
    ACTION_PHASE --> QUESTION_READING : Question suivante dans la manche
    ACTION_PHASE --> SCOREBOARD : Dernière question de la manche
    SCOREBOARD --> ROUND_INTRO : Manche suivante
    SCOREBOARD --> PODIUM_FINAL : Toutes les manches terminées
    PODIUM_FINAL --> LOBBY : Nouvelle partie
    PODIUM_FINAL --> HOME_MENU : Menu principal
```

### Contrôles hôte transversaux
- `pause` / `resume` : suspend et reprend les compteurs actifs côté serveur.
- `skip` : force la transition propre vers la phase suivante.
- `replay_audio` : rediffuse la lecture TTS sur le client `/tv`.

## 3. Système modulaire `RoundRegistry` / `RoundPlugin`

Pour accueillir une dizaine de manches sans complexifier la boucle principale, chaque manche implémente l'interface `RoundPlugin` (`apps/server/src/rounds/types.ts`) et s'enregistre dans `RoundRegistry` (`apps/server/src/rounds/registry.ts`).

### Métadonnées (`RoundDefinition` dans `@buzz/shared`)
- `id` (`RoundTypeId`), `name`, `shortDescription`
- `minPlayers`, `maxPlayers`
- `defaultQuestionCount`, `defaultTimeLimitSec`
- `hasActionPhase`, `supportsWager`

### Hooks de cycle de vie
- `onRoundStart(context)` : initialisation de l'état privé de la manche.
- `onQuestionStart(context)` : préparation d'une question (ex. attribution de la bombe).
- `onAnswer(context, input)` : validation et calcul du score / effets déclenchés.
- `onReveal(context)` : calcul des résultats de révélation.
- `onAction(context, input)` : résolution d'une action joueur (ex. lancer de tarte, vol de points).
- `onRoundEnd(context)` : nettoyage et résumé de fin de manche.

En phase de fondation, seule la manche `classic` est enregistrée en stub propre.

## 4. Contrats temps réel Socket.IO

Tous les événements transitent par les constantes `SOCKET_EVENTS` et les types `ClientToServerEvents` / `ServerToClientEvents` de `@buzz/shared` :

| Événement | Direction | Rôle |
| --- | --- | --- |
| `client:register` | Client → Serveur | Enregistre le rôle du socket (`tv`, `player`, `admin`) et met à jour les compteurs |
| `controller:register` | Téléphone → Serveur | Enregistre la manette (`deviceId`, `rememberedPlayerId?`) en statut `identifying` (ou `ready` si déjà assise en partie active) |
| `controller:identify` | Téléphone → Serveur | Associe un profil validé (`playerId` ou `name`, `avatarId?`) à la manette (`status: 'ready'`, doublons d'avatar autorisés, doublons de `playerId` bloqués) ; le 1ᵉʳ joueur `ready` devient **Hôte unique** |
| `menu:navigate` | Hôte / TV → Serveur | Navigation télécommande / clavier (`up`, `down`, `left`, `right`, `ok`, `back`, anti-spam 120 ms) : réservée strictement à l'hôte unique ou à `/tv` |
| `lobby:toggle_seat` | Téléphone `ready` → Serveur | Permet à tout joueur validé (hôte ou non-hôte) de monter/descendre de son pupitre dans le `LOBBY` sans contrôler les options ni le lancement |
| `menu:select_view` | Hôte / TV → Serveur | Accès direct à une vue (`HOME`, `FAMILY`, `TROPHIES`, `SETTINGS`), entrée en `LOBBY` ou retour `HOME_MENU` (filtré côté serveur pour l'hôte unique) |
| `qr:toggle` | Hôte / TV → Serveur | Ouvre ou ferme explicitement le modal QR Code (délai de grâce 3 s à la déconnexion du dernier appareil en menu) |
| `settings:update` | Hôte / TV → Serveur | Met à jour et persiste `app_settings` (`autoOpenQrOnLaunch`, volumes, `muted`) |
| `system:ping` | Client → Serveur | Mesure de latence et preuve de connectivité temps réel |
| `system:pong` | Serveur → Client | Réponse horodatée permettant le calcul du RTT côté client |
| `game:state` | Serveur → Tous | Diffusion du `GameStateSnapshot` autoritaire (`hostControllerId`, `hostPlayerName`, `menuState`, `settings`, `connectedControllers`, `reigningChampion`) |
| `host:control` | Hôte / Admin / TV → Serveur | Intention hôte (`pause`, `resume`, `skip`, `replay_audio`) |
| `player:select_theme` | Joueur désigné → Serveur | Sélectionne la catégorie de la manche pendant `THEME_SELECT` |
| `system:error` | Serveur → Client | Notification d'erreur validée (payload invalide, action refusée) |

### Hôte unique & transfert automatique (failover)
- Le serveur conserve `hostControllerId` (premier appareil passé en `status: 'ready'`) et expose `hostPlayerName` ainsi que `isHost` sur chaque `ControllerDevice`.
- En cas de déconnexion du téléphone hôte, un **délai de grâce de 3 secondes** absorbe les rafraîchissements de page ; si l'hôte ne revient pas, le rôle est automatiquement transféré au joueur `ready` connecté depuis le plus longtemps (ou remis à `null` s'il n'y a plus personne).

## 5. Schéma SQLite (Drizzle ORM)

La base locale (`storage/buzz-famille.db`) utilise `better-sqlite3` en mode `WAL` avec `foreign_keys = ON`.

| Table | Rôle | Index notables |
| --- | --- | --- |
| `players` | Profils familiaux sans mot de passe + stats à vie cumulées | `name_normalized` (unique) |
| `games` | Historique des parties, statut, config JSON, vainqueur | PK `id` |
| `game_players` | Participation d'un joueur à une partie (siège, avatar, score, stats partie) | unique `(game_id, player_id)` |
| `questions` | Banque de questions (cible 50 000 lignes) avec `text_screen`, `text_tts`, `choices_json`, `correct_index`, `tts_filename` | `category`, `difficulty`, `(category, difficulty)` |
| `played_questions` | Journal des questions déjà jouées pour empêcher les répétitions | `question_id`, `played_at` |
| `round_events` | Journal fin des événements (réponses, tartes, vols, temps de réponse) | `game_id`, `(game_id, round_index)` |
| `app_settings` | Paramètres globaux persistants (clé/valeur JSON : QR auto, volumes, mute) | PK `key` |

### Performance pour 50 000 questions
La sélection de questions non jouées repose sur un `NOT EXISTS` indexé sur `played_questions.question_id` combiné aux filtres indexés `(category, difficulty)`.

## 6. Réseau local (LAN), QR Code & proxy Vite

- `apps/server/src/network.ts` détecte automatiquement l'adresse IPv4 LAN principale en écartant les interfaces virtuelles (`vEthernet`, `WSL`, `Docker`, `Hyper-V`, `Loopback`) et link-local (`169.254.x.x`).
- `GET /api/network-info` retourne `lanIp`, les URLs (`joinUrl`, `tvUrl`, `adminUrl`) ainsi que le QR Code au format DataURL PNG et SVG.
- En développement, Vite (`apps/web/vite.config.ts`) écoute sur `0.0.0.0:5173` et proxifie `/api`, `/audio` et `/socket.io` (WebSocket) vers le serveur local `127.0.0.1:3001` : les téléphones n'accèdent qu'à un seul port sur le Wi-Fi familial.

## 7. Architecture Audio (Howler.js + TTS local)

- Les fichiers MP3 TTS sont stockés hors Git dans `storage/tts/` (créé automatiquement au démarrage du serveur).
- Fastify expose ce dossier en lecture statique via `@fastify/static` sur `/audio/tts/`.
- Le client `/tv` pilote la lecture via un wrapper `AudioEngine` basé sur **Howler.js** (`apps/web/src/lib/audio.ts`), permettant d'enchaîner musique de fond, bruitages cartoon (`assets/sfx/`) et voix TTS. Si un fichier MP3 n'est pas encore généré, le moteur échouera proprement sans bloquer la boucle de jeu (fallback futur vers timer visuel ou synthèse navigateur).
