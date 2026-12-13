# Architecture

## Vue d'ensemble
- **Frontend** : React 19 + TypeScript + Vite, Tailwind CSS 4, Framer Motion, Lucide, Zustand, React Router (BrowserRouter avec `basename` = chemin du dépôt ; `404.html` = `index.html` pour les accès directs et le retour OAuth sur GitHub Pages). PWA via vite-plugin-pwa (mise à jour proposée hors partie).
- **Backend** : Supabase — Auth (Google, flux PKCE), PostgreSQL + RLS, RPC `SECURITY DEFINER`, Realtime (postgres_changes + Presence), Edge Functions Deno.
- **Moteur partagé** `src/engine` : pur et déterministe (le dé est un paramètre). Utilisé tel quel par l'entraînement, la démo et les Edge Functions (`npm run sync:engine`).

## Flux OAuth
1. `signInWithOAuth({ provider: 'google', redirectTo: <base>/auth/callback })`.
2. Google → Supabase → `/auth/callback?code=…` → `exchangeCodeForSession`.
3. Le trigger `on_auth_user_created` crée profil, statistiques, portefeuille et bonus d'inscription ; `ensure_my_profile()` refait la même chose de façon idempotente (reconnexion sans doublon). Le profil est rattaché à `auth.users.id` ; l'e-mail reste dans `auth.users` et n'est renvoyé qu'au titulaire (et aux administrateurs).

## Flux d'une action de jeu
```
Navigateur ──(requestId, expectedVersion, action)──▶ Edge Function game-action
   ▲                                                   │ 1. JWT + compte actif + participant
   │                                                   │ 2. échéance dépassée ? → timeout appliqué d'abord
   │                                                   │ 3. version attendue = version courante ?
   │                                                   │ 4. moteur : applyRoll(dé crypto) / applyMove / applyAbandon
   │                                                   ▼
   │                                    RPC commit_game_transition (1 transaction)
   │                                      • request_id connu → résultat initial (rejeu)
   │                                      • version périmée → refus + état confirmé
   │                                      • sinon : games.state/version, game_moves, et si fin → close_game
   └──── Realtime (UPDATE games, version croissante) ◀────┘
```
Le client n'affiche que des états confirmés ; une version sautée provoque un rechargement complet ; à la reconnexion (`SUBSCRIBED`, `online`, retour au premier plan) l'état confirmé est rechargé avant de reprendre.

## Données (tables principales)
profiles, player_statistics, friendships, friendship_requests, blocks, game_rooms, room_members, games, game_players, game_moves, game_messages, game_reactions, matchmaking_queue, training_results, tournaments, tournament_participants, tournament_matches, leaderboard_entries, virtual_wallets, wallet_transactions, notifications, reports, admin_audit_log, app_settings.

Aucune politique RLS n'autorise l'écriture directe sur statistiques, solde, résultats ou coups ; seuls `game_messages`, `game_reactions` et `training_results` acceptent un INSERT du joueur (contrôlé par RLS + triggers anti-spam).

## Permissions
| Action | Joueur | Modérateur | Administrateur |
|---|---|---|---|
| Jouer, chat, amis, tournois | ✓ | ✓ | ✓ |
| Lire les signalements, les traiter | — | ✓ | ✓ |
| Suspendre un joueur | — | 1 à 7 jours | sans limite |
| Réactiver, changer un rôle, ajuster des points | — | — | ✓ |
| Créer / modifier des tournois, paramètres | — | — | ✓ |
Toutes les sanctions et modifications de solde sont journalisées (auteur, date, compte, motif) dans `admin_audit_log`.

## Hors ligne
L'application s'ouvre après un premier chargement (cache PWA) ; l'entraînement fonctionne hors ligne. Le jeu en ligne affiche l'état de connexion et recharge la partie au retour du réseau.

## Cibles de performance (à mesurer après déploiement)
| Mesure | Cible | Conditions |
|---|---|---|
| Lobby affiché (cache froid) | < 3 s | Android milieu de gamme, 4G simulée (Chrome DevTools « Fast 4G ») |
| Confirmation d'une action | < 600 ms (p95) | même réseau, région Supabase proche |
| Reprise d'une partie après coupure | < 3 s après retour réseau | même appareil |
