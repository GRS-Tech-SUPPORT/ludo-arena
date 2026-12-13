# Rapport de recette — LUDO ARENA

Environnement des tests exécutés : conteneur Linux, Node 22, PostgreSQL 16.15 (avec simulation minimale d'Auth Supabase : `tests/sql/supabase_shim.sql`), Chromium (Playwright) pour la démo. Date : 13 décembre 2026.

**Important** : une compilation locale réussie n'est pas un déploiement vérifié. Rien n'a encore été publié : le projet Supabase, le dépôt GitHub et le client Google OAuth du propriétaire n'étaient pas accessibles depuis cet environnement.

Statuts : **validé** (test exécuté et réussi ici) · **à vérifier** (code livré, test à faire sur l'environnement réel) · **bloqué** (dépend d'un accès du propriétaire).

## Tests exécutés

| Suite | Commande | Résultat |
|---|---|---|
| Moteur : 16 tests unitaires + intégration (50 duels, 30 parties à 4 complètes IA/IA avec invariants à chaque coup ; IA difficile > facile) | `npm test` | **16/16 réussis** |
| Base : 4 migrations + scénario SQL (≈ 60 assertions) généré depuis le vrai moteur | `npm run test:db` | **Réussi** |
| Typage strict du moteur, de la démo et des Edge Functions | `tsc` | **Réussi** |
| Typage de l'interface React (dépendances simulées : les paquets npm n'étaient pas installables ici) + bundling esbuild | — | **Réussi** (vérification partielle) |
| Démo : partie duel complète à 360 px et partie complète à 1366 px, sans erreur console, sans défilement horizontal | Playwright | **Réussi** |

## Exigences (section 23)

| # | Exigence | Scénario de vérification | Statut |
|---|---|---|---|
| 1 | Connexion Google | Bouton → Google → `/auth/callback` → lobby | **bloqué** — prérequis : client OAuth + Supabase ; action propriétaire : sections 3 de SUPABASE_SETUP ; attendu : arrivée au lobby avec nom et photo |
| 2 | Création automatique du profil | Insert `auth.users` → profil, stats, portefeuille, bonus 500 | **validé** (SQL) |
| 3 | Reconnexion même compte | `ensure_my_profile` ×2 → un seul profil, un seul bonus | **validé** (SQL) ; à vérifier avec Google |
| 4 | Création d'une salle | `create_room` → code 6 chiffres | **validé** (SQL) |
| 5 | Rejoindre une salle | Code invalide refusé, demande en attente, acceptation par l'hôte, salle pleine refusée | **validé** (SQL) |
| 6 | Partie à deux joueurs | Duel complet via `create_game` + `commit_game_transition` ; 50 duels moteur | **validé** (SQL + moteur) ; à vérifier en ligne à deux comptes |
| 7 | Partie à quatre | 30 parties complètes moteur | **validé** (moteur) ; à vérifier en ligne |
| 8 | Lancement des dés | Dé crypto sans biais (60 000 tirages), valeurs hors 1–6 refusées | **validé** |
| 9 | Déplacement des pions | Coups légaux, lancer exact, blocage (variante) | **validé** |
| 10 | Capture | Retour en base + tour supplémentaire ; pas de capture sur case sûre | **validé** |
| 11 | Gestion des tours | Joueur non actif refusé, phase contrôlée, 3×6, aucun coup → tour passé | **validé** |
| 12 | Conditions de victoire | 4 pions arrivés → fin, classement, partie verrouillée | **validé** |
| 13 | Chat en direct | Insert participant OK ; non-participant, usurpation, spam, doublon refusés | **validé** (SQL) ; temps réel à vérifier |
| 14 | Réactions emoji | Table + limitation 1,5 s + affichage près de l'avatar | **à vérifier** en ligne (démo : affichage validé) |
| 15 | Déconnexion / reconnexion | Expiration : coup auto si dé lancé ; 3 expirations → forfait (moteur) ; rechargement de l'état confirmé côté client | **validé** (moteur) ; **à vérifier** sur téléphone |
| 16 | Mise à jour des statistiques | Victoire/défaite, XP, score, série, durée ; clôture répétée sans doublon | **validé** (SQL) |
| 17 | Tournoi : création et inscription | Création réservée admin, journalisée ; double inscription refusée ; tournoi 4 joueurs joué jusqu'à la finale ; rangs 1–4 ; récompenses uniques | **validé** (SQL) |
| 18 | Classements | Hebdomadaire après un duel : vainqueur rang 1 | **validé** (SQL) |
| 19 | Sécurité des données | Écritures directes stats/solde/transactions/rôle refusées ; RPC de service interdite ; portefeuille d'autrui invisible ; e-mail absent du profil public ; recherche masquée par blocage | **validé** (SQL) |
| 20 | Affichage mobile et ordinateur | 360 px : plateau, dé, tour visibles sans défilement horizontal | **validé** (démo) ; interface React **à vérifier** après build |
| 21 | Compilation de production | `npm run build` | **à vérifier** — dépendances npm non installables ici ; à lancer sur le poste du propriétaire ou dans GitHub Actions |
| 22 | Déploiement GitHub Pages | Workflow fourni | **bloqué** — prérequis : dépôt + Pages activé + variables ; attendu : URL `https://<compte>.github.io/<depot>/` fonctionnelle |

## Vérifications complémentaires
| Vérification | Statut |
|---|---|
| Demande répétée → résultat initial ; deux demandes concurrentes → une seule transition, l'autre reçoit l'état confirmé | **validé** (moteur + SQL) |
| Récompense unique malgré une clôture répétée | **validé** (SQL) |
| Matchmaking : une recherche active par joueur ; deux appariements simultanés → un seul match | **validé** (SQL) |
| Droits des rôles : modérateur limité à 7 jours, ne réactive pas ; journal des sanctions et du solde | **validé** (SQL) |
| Blocage entre comptes (demandes d'amis, recherche) | **validé** (SQL) |
| Routes ouvertes directement et rafraîchies sous le chemin du dépôt, retour OAuth, ouverture PWA | **bloqué** jusqu'au déploiement |
| Mesures de performance (lobby, confirmation d'action, reprise) | **à vérifier** après déploiement (cibles dans ARCHITECTURE.md) |
