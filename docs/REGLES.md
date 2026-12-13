# Fiche de règles — version 1.0.0

Source unique : `src/engine/rules.ts` (copiée dans les Edge Functions). Chaque partie enregistre `rules_version` ; une modification crée une nouvelle version et ne s'applique qu'aux nouvelles parties. L'entraînement et le jeu en ligne utilisent le même moteur.

| Sujet | Duel (2 joueurs) | Classique (4 joueurs) |
|---|---|---|
| Couleurs | Bleu (bas-gauche) contre vert (haut-droite), opposés | Bleu, rouge, vert, jaune (sens horaire) |
| Pions | 4 par joueur, en base au départ | 4 par joueur |
| Parcours | 52 cases communes, puis 5 cases de couloir coloré, puis le centre | idem |
| Sortie de base | Un 6, vers la case de départ de sa couleur | idem |
| Cases sûres | 4 cases de départ + 4 cases étoilées | idem |
| Cohabitation | Autorisée sur les cases sûres (aucune capture) | idem |
| Capture | Arriver sur une case non sûre occupée par un adversaire renvoie tous ses pions de cette case en base | idem |
| Blocages | Désactivés par défaut (variante `blockades: true` disponible : 2 pions d'une même couleur sur une case normale sont infranchissables) | idem |
| Tours supplémentaires | Un 6, une capture ou un pion arrivé au centre | idem |
| Trois 6 consécutifs | Le troisième 6 fait perdre le tour sans déplacement | idem |
| Arrivée | Nombre exact obligatoire | idem |
| Aucun coup légal | Le tour passe automatiquement | idem |
| Victoire | Le premier qui amène ses 4 pions au centre ; les autres sont classés par progression | idem |
| Durée du tour | 20 s | 25 s |
| Délai de reconnexion | 60 s (le chronomètre du tour continue) | idem |
| Dé non lancé à l'échéance | Le tour passe | idem |
| Dé déjà lancé à l'échéance | Le pion le plus avancé est joué automatiquement | idem |
| 3 échéances consécutives | Abandon automatique (forfait) | idem |
| Abandon volontaire | Classé dernier ; la partie continue s'il reste ≥ 2 joueurs, sinon le dernier gagne | idem |

Les délais sont appliqués à l'heure du serveur (`turn_deadline`), même si le joueur a fermé son navigateur (Edge Function `game-tick` appelée chaque minute par pg_cron, boucle de 5 s ; tout participant peut aussi demander l'application d'une échéance dépassée).

Tous les participants d'une partie privée classique à 2 ou 3 joueurs jouent aussi sur ce plateau (couleurs bleu/vert, ou bleu/rouge/vert).

## Barème (fonction SQL `reward_for`, miroir de `src/engine/scoring.ts`)

| Place | Duel : score / XP / points | Classique : score / XP / points |
|---|---|---|
| 1 | +25 / 60 / 50 | +30 / 80 / 80 |
| 2 | −15 / 20 / 5 | +10 / 45 / 30 |
| 3 | — | −5 / 30 / 10 |
| 4 | — | −15 / 20 / 5 |
| Forfait | score de la place −10, 0 XP, 0 point | idem |

- **Score de classement** (départ 1000) : sert aux classements. Global = score total ; hebdomadaire et mensuel = somme des variations de la période (fuseau America/Port-au-Prince, semaine commençant le lundi). Départage : victoires, puis moins de parties, puis ancienneté.
- **XP** : ne baisse jamais ; niveau = XP / 250 + 1 ; paliers Débutant 0, Amateur 500, Intermédiaire 1500, Expert 4000, Maître 9000, Légende 20000 (configurables dans `app_settings`).
- **Points virtuels** : sans valeur monétaire. Bonus d'inscription 500, bonus quotidien 25 (un par jour calendaire d'Haïti), récompenses de partie et de tournoi. Une seule récompense par événement et bénéficiaire (contrainte unique en base).
- Seules les parties officielles closes par le serveur comptent ; l'entraînement est stocké à part (`training_results`).

## Tournois

Élimination directe. Tables de 2 (duel) ou de 4 (classique, capacités 4/16/64). Têtes de série par score ; répartition en serpentin, exemptions si effectif incomplet ; seul le vainqueur de chaque table se qualifie. Absence : le joueur absent subit les échéances puis le forfait. Classement final : tour atteint, puis place dans la dernière partie, puis score. Les récompenses sont versées une seule fois à la clôture.
