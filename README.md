# LUDO ARENA (GRS)

Plateforme de Ludo multijoueur en temps réel : connexion Google, duel 1 contre 1 et parties à 4, salles privées à code, matchmaking, chat, réactions, amis, tournois, classements, statistiques, points virtuels (sans valeur monétaire), mode entraînement contre l'IA, administration et PWA installable. Le logo **GRS** est la marque principale : il apparaît sur l'écran de chargement, l'accueil, l'en-tête, au centre du plateau et dans les icônes de l'application.

## État de la mise en ligne (13 décembre 2026)

| Élément | Statut |
|---|---|
| Projet Supabase `ludo-arena` (erxmbsymwghmdhplzjtz) | **validé** — réactivé, base vide au départ |
| Base de données, sécurité RLS, fonctions RPC, temps réel | **validé** — appliqués et vérifiés sur le projet (inscription, duel complet, récompense unique) |
| 5 Edge Functions | **validé** — déployées et actives |
| Tâche planifiée `ludo-arena-tick` (délais à l'heure serveur) | **validé** — s'exécute chaque minute (réponse 200) |
| Client Google OAuth + activation du fournisseur Google dans Supabase | **bloqué** — à créer dans Google Cloud (voir docs/SUPABASE_SETUP.md §3) |
| Dépôt GitHub + GitHub Pages | **bloqué** — GitHub n'est pas encore connecté à Claude |

## Ce qui est publié où

| Composant | Où il vit |
|---|---|
| Interface React (fichiers statiques `dist/`) | **GitHub Pages** |
| Comptes, Google OAuth, base PostgreSQL, RLS, fonctions RPC, temps réel | **Supabase** |
| Edge Functions `game-action`, `room-start`, `matchmaking`, `game-tick`, `delete-account` | **Supabase** |
| Clé `service_role`, secret OAuth Google, `CRON_SECRET` | **Uniquement dans Supabase** (jamais dans le dépôt ni dans le build) |

Le serveur fait autorité : le dé est tiré dans l'Edge Function (`crypto.getRandomValues`), les coups sont validés par le moteur partagé, et chaque transition est enregistrée par la RPC transactionnelle `commit_game_transition` (identifiant de demande pour l'idempotence + version attendue).

## Prérequis (Windows 11 + VS Code)

1. **Node.js 22 LTS** : https://nodejs.org → installer, puis vérifier dans PowerShell :
   ```powershell
   node -v   # attendu : v22.x
   npm -v
   ```
2. **Git** : https://git-scm.com → `git --version`
3. **VS Code** avec les extensions *ESLint*, *Tailwind CSS IntelliSense* (facultatives).
4. **Supabase CLI** (pour migrations et fonctions) :
   ```powershell
   npm install -g supabase
   supabase --version   # attendu : un numéro de version
   ```

## Démarrage local

```powershell
git clone https://github.com/<VOTRE-COMPTE>/<VOTRE-DEPOT>.git
cd <VOTRE-DEPOT>
npm install                       # attendu : "added N packages"
Copy-Item .env.example .env.local # puis remplir VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY
npm test                          # attendu : "# pass 16" "# fail 0"
npm run dev                       # attendu : "Local: http://localhost:5173/"
```

Sans `.env.local`, le site démarre quand même : seul l'entraînement contre l'ordinateur est disponible et un message l'indique.

Commandes utiles :

| Commande | Rôle |
|---|---|
| `npm test` | 16 tests unitaires et d'intégration du moteur (parties complètes IA contre IA) |
| `npm run test:db` | Migrations + scénario SQL complet sur un PostgreSQL local (voir `scripts/test-db.sh`) |
| `npm run build` | Compilation de production dans `dist/` (+ `404.html` pour GitHub Pages) |
| `npm run build:demo` | Démo jouable autonome en un seul fichier `dist-demo/index.html` |

> Après le premier `npm install`, committez `package-lock.json` : le workflow utilisera alors `npm ci`.

## Mise en ligne — ordre exact

1. **Supabase** : suivre [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) (migrations, Google OAuth, fonctions, tâche planifiée).
2. **GitHub** : pousser le dépôt sur `main`, puis *Settings → Pages → Source : GitHub Actions*.
3. *Settings → Secrets and variables → Actions → Variables* : créer `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (valeurs publiques), et si besoin `VITE_YOUTUBE_VIDEO_URL`, `VITE_YOUTUBE_CHANNEL_URL`.
4. Relancer le workflow **Déploiement GitHub Pages**. L'adresse finale est `https://<compte>.github.io/<depot>/`.
5. Dans Supabase → *Authentication → URL Configuration* : *Site URL* = l'adresse finale, *Redirect URLs* = `https://<compte>.github.io/<depot>/auth/callback`.
6. Vérifier après déploiement (voir [docs/RECETTE.md](docs/RECETTE.md)) : chargement, retour Google, lobby, rafraîchissement direct d'une route, reprise de partie sur mobile.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — choix techniques, flux OAuth et temps réel, modèle de données
- [docs/REGLES.md](docs/REGLES.md) — fiche de règles versionnée (v1.0.0), délais, barème
- [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md) — configuration Supabase et Google OAuth
- [docs/RECETTE.md](docs/RECETTE.md) — exigences, scénarios, statuts (validé / à vérifier / bloqué)
- [docs/LANCEMENT_YOUTUBE.md](docs/LANCEMENT_YOUTUBE.md) — dossier de lancement de la chaîne

## Structure

```
src/engine/        moteur partagé (règles, IA, géométrie, barème, contrat d'autorité)
src/pages/         écrans (lobby, jeu, salles, tournois, classements, profil, admin…)
src/components/    plateau SVG, dé, chat, réactions, shell de navigation, UI
supabase/migrations/  schéma, fonctions RPC, RLS, temps réel + cron
supabase/functions/   Edge Functions (Deno) + copie du moteur (_shared/engine)
tests/             tests moteur (node:test) et scénario SQL généré depuis le vrai moteur
demo/              démo jouable autonome (même moteur)
```
