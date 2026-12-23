# Game Design Document — Buzz Famille

## Vision

**Buzz Famille** est un jeu de quiz familial local (usage strictement personnel et non commercial), fortement inspiré de la série *Buzz!* avec une direction artistique **2D Cartoon** chaleureuse et expressive (façon *Jackbox*).

- **Écran principal (TV)** : navigateur plein écran sur la route `/tv`.
- **Manettes / buzzers** : smartphones des joueurs sur la route `/play`, accessibles instantanément via un **QR Code** sur le Wi-Fi local (zéro application mobile à installer, zéro compte en ligne).
- **Panneau hôte / admin** : route `/admin` pour la configuration, la santé du serveur et les contrôles discrets de partie.

## Joueurs & profils persistants sans mot de passe

- **2 à 8 joueurs** simultanés.
  - Affichage TV optimisé pour **2 à 6 joueurs sur une seule ligne**.
  - Disposition responsive automatique jusqu'à **8 joueurs**.
- **Profils sans mot de passe & hôte unique** :
  - À l'ouverture de `/play`, un nouveau téléphone choisit un profil familial existant ou saisit simplement son prénom (+ avatar cartoon, doublons autorisés — distingués sur la TV par la couleur du pupitre et le prénom).
  - Un téléphone déjà reconnu affiche un accueil rapide en 1 tap (*« Rebonjour [Prénom] ! »* → **Valider** ou **Changer de profil / Modifier mon avatar**).
  - **Hôte unique pour les menus** : le premier joueur qui valide son profil devient l'hôte (avec la télécommande et le badge **Hôte** sur la TV/QR/pupitre). Si son téléphone se déconnecte plus de 3 secondes, le rôle est transféré automatiquement au joueur suivant.
  - Les joueurs **non-hôtes** voient un écran d'attente clair (*« En attente de l'hôte [Prénom] »*) dans les menus, un gros bouton **« Monter sur le plateau (Rejoindre) »** (puis **« Descendre du pupitre »**) dans le `LOBBY`, et les buzzers A/B/C/D normaux pendant la partie.
  - Les prénoms sont normalisés (insensible à la casse et aux espaces en début/fin) pour éviter les doublons accidentels (`Léa` / `léa`).
  - Une icône discrète **Profil** en haut à gauche de la barre joueur permet à tout moment de changer de profil ou d'avatar localement sans perturber la TV ni les autres joueurs.
- **Statistiques à vie persistées en SQLite** :
  - Parties jouées (`gamesPlayed`) et victoires (`wins`).
  - Bonnes réponses (`correctAnswers`) et total de réponses (`totalAnswers`).
  - Temps de réponse moyen (`avgResponseTimeMs`).
  - Attaques/tartes envoyées (`attacksSent`) et reçues (`attacksReceived`).
  - Précision par catégorie (`categoryStats`).

## Rythme & contrôles hôte

- Le jeu est **100 % automatique** : lecture de la question, décompte, révélation de la réponse, phase d'action éventuelle, tableau des scores et manche suivante s'enchaînent sans animateur dédié.
- Un **panneau de contrôle hôte discret** reste disponible (accessible depuis `/admin` ou discret sur `/tv`) avec trois actions clés :
  1. **Pause / Reprendre** (gèle les timers côté serveur).
  2. **Passer** (passe proprement à l'étape suivante).
  3. **Relire l'audio** (relance le TTS local de la question en cours).

## Création de partie personnalisable

À la création d'une partie, l'hôte peut :
- Sélectionner le nombre et l'ordre des manches depuis le catalogue de manches disponibles.
- Ajuster le nombre de questions par manche et filtrer les catégories souhaitées.
- Garantir l'absence de répétition : les questions déjà jouées sont tracées dans `played_questions`.

## Catalogue cible de 10 manches (façon Buzz!)

| ID (`RoundTypeId`) | Nom | Concept | Phase d'action |
| --- | --- | --- | --- |
| `classic` | Classique | QCM 4 réponses, points fixes + bonus rapidité léger | Non |
| `speed-buzzer` | Doigt le plus rapide | Le premier joueur à répondre juste rafle le maximum de points | Non |
| `pie-fight` | Bataille de tartes | Une bonne réponse permet de lancer une tarte sur un adversaire (malus + effet cartoon) | Oui |
| `pass-the-bomb` | Passe la bombe | Une bombe tourne entre les joueurs ; une bonne réponse la passe au joueur ciblé avant l'explosion | Oui |
| `point-stealer` | Voleur de points | Les vainqueurs de la question volent des points au joueur de leur choix | Oui |
| `high-stakes` | Mise de points | Chaque joueur mise une partie de ses points avant de voir les réponses | Non (mise) |
| `stop-the-clock` | Chrono dégressif | Les points fondent au fil des secondes : il faut répondre vite sans se tromper | Non |
| `true-or-false` | Vrai ou Faux express | Enchaînement rapide binaire pour faire monter la pression | Non |
| `mystery-box` | Boîte mystère | Bonus/malus aléatoires cachés (x2, bouclier, inversion, tarte) | Oui |
| `final-countdown` | Finale ascenseur | Manche finale où chaque bonne réponse fait monter son podium jusqu'au sommet | Non |

## Personnages 2D Cartoon & calques d'effets

- **8 personnages cartoon 2D** prévus dès le départ (`char-1` à `char-8`).
- **4 poses par personnage** :
  - `idle` (attente / neutral)
  - `happy` (bonne réponse / victoire)
  - `shocked` (mauvaise réponse / tarte / bombe)
  - `thinking` (question en cours)
- **Calques d'effets universels** applicables par-dessus n'importe quel personnage :
  - `pie_splat` (tarte à la crème écrasée)
  - `smoke` (explosion / bombe)
  - `confetti` (victoire / série)
  - `crown` (leader du classement)
- **Extensibilité** : ajouter une caricature familiale personnalisée consistera simplement à déposer les 4 images dans `assets/characters/<id>/` avec un fichier de métadonnées.

## Banque de questions & audio local

- Capacité cible : **50 000 questions** en base **SQLite** locale.
- Chaque question possède :
  - `text_screen` : version concise et lisible pour la TV.
  - `text_tts` : version naturelle pour la synthèse vocale (sans abréviations ni symboles piégeux).
  - `tts_filename` : nom du fichier MP3 stocké localement dans `storage/tts/` (hors Git).
- Historique complet dans `played_questions` afin de **ne jamais rejouer deux fois la même question en famille** (tant que le stock non joué n'est pas épuisé).

## Feuille de route

1. **Étape 1 (actuelle)** : Fondations monorepo, documentation, schémas partagés, SQLite + Drizzle, `RoundRegistry` stub (`classic`), serveur Socket.IO + QR Code LAN, 3 routes squelettes, tests et CI locale `npm run check`.
2. **V1 jouable** : Profils joueurs en lobby, boucle de jeu complète sur `classic` + `pie-fight` + `final-countdown`, animations GSAP de base, sons Howler et gestion de partie depuis `/tv`.
3. **V2 complète** : Catalogue complet des 10 manches, 8 personnages cartoon + caricatures custom, import massif des 50 000 questions et génération/lecture des MP3 TTS locaux.
