# Game Design Document — Buzz Famille (`buzz-famille-lab`)

## Vision

**Buzz Famille** est un jeu de quiz familial local (usage strictement personnel et non commercial), inspiré de la série *Buzz! PS3* : un plateau TV survolté, des transitions fluides, des effets visuels nets lisibles depuis un canapé 65" et des buzzers smartphones instantanés.

- **Écran principal (TV)** : `/tv` en kiosque plein écran 1080p @ 60 Hz sur **PS4 Fat Linux** (zéro souris requise en soirée).
- **Manettes / buzzers** : `/play` sur smartphones via le QR Code Wi-Fi local (zéro app à installer, zéro compte en ligne, viewport verrouillé `100dvh`).
- **Admin / diagnostic** : `/admin` pour l'état serveur, le RTT et les stats famille.

## Joueurs, profils & hôte unique

- **2 à 8 joueurs** simultanés (disposition TV optimisée 2–6 joueurs en ligne, responsive jusqu'à 8).
- **Identification 1 tap** : sélection d'un profil existant ou création par prénom + avatar (`char-1` à `char-8`, doublons d'avatar autorisés, distingués par couleur de pupitre).
- **Hôte unique** : le 1ᵉʳ téléphone validé (`ready`) contrôle les menus via une télécommande dédiée (failover automatique après `3 s` de déconnexion).
- **Extinction PS4 propre** : depuis le téléphone hôte (double confirmation), visible uniquement si l'agent `buzz-power-agent.py` est détecté sur la PS4 (masqué sur PC).
- **Stats à vie SQLite** : parties jouées, victoires, bonnes/total réponses, temps moyen, attaques envoyées/reçues, précision par catégorie.

## Types de parties (menu épuré)

| Mode | Contenu |
| --- | --- |
| **Partie courte (`short`)** | 2 manches + Sprint Final : *Accumul' points* → *L'Entartage* → *Sprint Final* |
| **Partie longue (`long`)** | 4 manches + Sprint Final : *Accumul' points* → *L'Entartage* → *Rapid-O-Buzzer* → *Voleur de points* → *Sprint Final* |
| **Partie personnalisée (`custom`)** | Sélection libre des manches à la carte (`CUSTOM_ROUNDS`) ; *Sprint Final* se place automatiquement à la fin si coché |

## Manches actives (implémentées)

| ID (`RoundTypeId`) | Nom | Règles exactes | Phase d'action |
| --- | --- | --- | --- |
| `point-builder` | *Accumul' points* | `+250 pts` par bonne réponse | Non |
| `pie-fight` | *L'Entartage* | **2 vies**, `0 pt`/question, jusqu’à 60 questions. Le premier bon répondant arrête la roulette des joueurs vivants, lui compris (−1 vie). Bonus fin de manche (`1000 / 500 / 250 / 0` à 4j, adapté 2–8j) | Oui (`pie-throw`) |
| `speed-buzzer` | *Rapid-O-Buzzer* | Barème vitesse décroissant : `500 / 350 / 250 / 175 / 125 / 100 / 75 / 50 pts` | Non |
| `point-stealer` | *Voleur de points* | `0 pt`/question pour tout le monde. Le `#1` le plus rapide vole **`300 pts`** (victime perd jusqu'à `-300 pts` plancher `0`, voleur gagne toujours `+300 pts` avec complément banque) | Oui (`point-steal`) |
| `stop-the-clock` | Stop Chrono | 100 à 500 points selon le temps restant | Non |
| `pass-the-bomb` | Chaud devant | 3 bombes de 22 s par défaut, −300 au porteur à zéro | Non |
| `high-stakes` | Faites vos jeux | Mise de 100, 250 ou 500 points | Non |
| `final-countdown` | *Sprint Final · Or* | Tours élévatrices **proportionnelles au score cumulé** (`leader = 24 s`, plancher `3 s`), plateformes vertes (juste) / rouges (faux), dernier debout remporte la soirée | Non |

### Variantes de la soirée

Sur `/play`, choisir un son dans le profil, toucher **Écouter**, puis **Valider**. Les huit signatures (klaxon, meuh, train, boïng, laser, cloche, pouet, sirène) sont synthétisées en Web Audio. La TV joue la signature au verrouillage, sans indiquer le verdict. Le volume des effets et le mode muet s’appliquent. La migration `0003_buzzer_sound` ajoute une préférence facultative. En mode Auto, le siège détermine le son.

**Entartage.** Le premier à répondre juste obtient un seul bouton. La cible tourne par siège vivant toutes les 450 ms, lanceur compris. La TV et le téléphone affichent une prévision synchronisée sur l’heure du serveur. L’instant de réception du buzz fait foi, sinon le serveur retient la cible à l’échéance. La latence Wi-Fi peut donc changer le résultat près d’une frontière. La pause suspend la roulette. Un retour de tarte coûte aussi une vie et peut éliminer le lanceur. Le vol reste un choix direct sans auto-vol.

Les trois nouveautés sont accessibles en partie personnalisée et dans `/admin`. Les parties courte et longue conservent leur sélection.

- **Stop Chrono** crédite une réponse juste de `100 + arrondi(400 × temps restant / durée)` points. Le calcul utilise les millisecondes actives. Une erreur ou un silence vaut zéro.
- **Chaud devant** réserve les quatre boutons au porteur. Les autres manettes affichent son prénom et la mèche. Le premier siège commence, puis le siège de départ tourne à chaque bombe. Une bonne réponse passe immédiatement la bombe au siège suivant, avec retour au premier après le dernier. Une erreur laisse la bombe au même joueur. Dans les deux cas, le serveur enchaîne une question sans relancer la mèche et rejette les réponses des tours précédents. À zéro, le porteur perd 300 points dans la limite de son solde. Une pause suspend la mèche et un saut anticipé désamorce la bombe. Le réglage `questionCount` compte les bombes et `timeLimitSec` fixe la durée de chacune (3 × 22 s par défaut). Le simulateur répond uniquement pour le bot porteur.
- **Faites vos jeux** propose 100, 250 ou 500 points sur le téléphone. La mise revient à 100 à chaque question et reste modifiable pendant la lecture et jusqu’à la réponse. Le classement TV affiche les mises. Une bonne réponse rapporte la mise, une erreur ou un silence la fait perdre dans la limite du solde.

### Lecture depuis le canapé

Le statut réseau et le nombre de manettes connectées figurent sur `/play`. Sur la TV, la touche **Q** ouvre le QR code depuis le menu ou le salon. Les réponses se centrent dans quatre barres de couleur avec des repères géométriques. La taille du texte s’ajuste à la place disponible.

En 3D, le Sprint utilise des colonnes graduées, dorées en jeu, vertes après un bonus ou un sauvetage et rouges en chute ou à trois secondes du sol. Les traces de crème sur un avatar Mixamo suivent séparément les os de la tête et du buste.

## Catalogue futur (idées prêtes à brancher via `RoundPlugin`)

| ID (`RoundTypeId`) | Nom | Concept |
| --- | --- | --- |
| `true-or-false` | Vrai ou Faux express | Enchaînement binaire à haute tension |
| `mystery-box` | Boîte mystère | Bonus/malus aléatoires cachés (x2, bouclier, inversion, tarte) |

## Direction artistique, audio & ton des commentaires

- **Menus & accueil TV** : rideaux de théâtre en velours cramoisi (parallaxe 2 couches, galon brocart or, lambrequin supérieur), **désactivés sur le modal QR Code** (clic hors modal = retour).
- **Questions & buzzers** : couleurs et design **100 % identiques** entre les 4 barres TV et les 4 boutons tactiles `/play` (`#FF5A5F`, `#00C2FF`, `#FFD166`, `#06D6A0`, `rounded-3xl`, `ring-white/30`, zéro assombrissement).
- **Ambiance & réactions présentateur** : vannes **universelles** (drôles, taquines, cash ou subtiles — **zéro jargon Rick & Morty**). Le stinger *« FAAAAHHHHH ! »* est rare (cooldown de 5 questions + aléatoire, et occasionnel seulement sur élimination en *Entartage*).
- **Plateau optionnel** — éclairage chaud et contre-jours cyan et magenta, gradins animés par instances et écran panoramique. Les modèles Mixamo locaux se chargent en medium et high avec personnages procéduraux de secours.
- **Musique Sprint Final (à terme)** — la piste Web Audio actuelle est temporaire ; l’objectif pour la version finale est d’intégrer un thème musical plus proche de l’original de référence.
- **Voix off d’introduction des manches (Rick)** — les répliques piquantes affichées pendant `ROUND_INTRO` sont centralisées dans `apps/web/src/stages/registry.ts` (`introHostLines`) afin de pouvoir être doublées ultérieurement avec la voix déjà retenue (aucune génération audio automatique).
