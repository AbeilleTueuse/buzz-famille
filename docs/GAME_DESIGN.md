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
| `pie-fight` | *L'Entartage* | **2 vies**, `0 pt`/question, questions illimitées jusqu'au dernier survivant. Le `#1` le plus rapide entarte un rival vivant (`-1 vie`). Bonus fin de manche (`1000 / 500 / 250 / 0` à 4j, adapté 2–8j) | Oui (`pie-throw`) |
| `speed-buzzer` | *Rapid-O-Buzzer* | Barème vitesse décroissant : `500 / 350 / 250 / 175 / 125 / 100 / 75 / 50 pts` | Non |
| `point-stealer` | *Voleur de points* | `0 pt`/question pour tout le monde. Le `#1` le plus rapide vole **`300 pts`** (victime perd jusqu'à `-300 pts` plancher `0`, voleur gagne toujours `+300 pts` avec complément banque) | Oui (`point-steal`) |
| `final-countdown` | *Sprint Final · Or* | Tours élévatrices **proportionnelles au score cumulé** (`leader = 24 s`, plancher `3 s`), plateformes vertes (juste) / rouges (faux), dernier debout remporte la soirée | Non |

## Catalogue futur (idées prêtes à brancher via `RoundPlugin`)

| ID (`RoundTypeId`) | Nom | Concept |
| --- | --- | --- |
| `pass-the-bomb` | Passe la bombe | Une bombe tourne entre joueurs ; répondre juste la passe au rival ciblé avant l'explosion |
| `high-stakes` | Mise de points | Mise secrète avant de voir les 4 réponses |
| `stop-the-clock` | Chrono dégressif | Les points fondent au fil des secondes |
| `true-or-false` | Vrai ou Faux express | Enchaînement binaire à haute tension |
| `mystery-box` | Boîte mystère | Bonus/malus aléatoires cachés (x2, bouclier, inversion, tarte) |

## Direction artistique, audio & ton des commentaires

- **Menus & accueil TV** : rideaux de théâtre en velours cramoisi (parallaxe 2 couches, galon brocart or, lambrequin supérieur), **désactivés sur le modal QR Code** (clic hors modal = retour).
- **Questions & buzzers** : couleurs et design **100 % identiques** entre les 4 barres TV et les 4 boutons tactiles `/play` (`#FF5A5F`, `#00C2FF`, `#FFD166`, `#06D6A0`, `rounded-3xl`, `ring-white/30`, zéro assombrissement).
- **Ambiance & réactions présentateur** : vannes **universelles** (drôles, taquines, cash ou subtiles — **zéro jargon Rick & Morty**). Le stinger *« FAAAAHHHHH ! »* est rare (cooldown de 5 questions + aléatoire, et occasionnel seulement sur élimination en *Entartage*).
- **Évolution Lab envisagée** : passage vers un vrai plateau **2.5D / 3D temps réel** (WebGL léger calibré PS4 Fat Mesa 60 FPS), refonte éventuelle de la colonne centrale pendant les questions, nouvelles manches *Buzz!* et bouton de test solo réservé au mode `dev`.
