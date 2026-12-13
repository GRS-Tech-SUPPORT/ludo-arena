# Configuration Supabase et Google OAuth

> **Déjà fait sur le projet `ludo-arena` :** étapes 2 (migrations), 4 (Edge Functions) et 5 (tâche planifiée, secret généré dans le Vault — aucune saisie nécessaire). **Reste à faire :** étape 3 (Google OAuth) et l'URL du site à l'étape 3.6 une fois GitHub Pages publié, puis l'étape 6 (premier administrateur).

Vérifiez les écrans exacts dans la documentation officielle au moment de l'exécution (https://supabase.com/docs, https://developers.google.com/identity) : les libellés peuvent évoluer.

## 1. Projet Supabase existant
Dashboard → *Project Settings → API* : notez l'**URL du projet** et la **clé anon / publishable** (publiques → `.env.local` et variables GitHub). Ne copiez jamais la clé `service_role` ailleurs que dans Supabase.

## 2. Sauvegarde et migrations
**Avant toute migration en production** : *Database → Backups* (ou `supabase db dump -f sauvegarde.sql`). Inspectez les migrations déjà présentes (`supabase migration list`). Ces migrations créent des tables `public.*` nouvelles ; en cas de conflit de noms avec un schéma existant, ne pas appliquer et adapter d'abord.

```powershell
supabase login
supabase link --project-ref <IDENTIFIANT_PROJET>
supabase db push      # applique 0001_schema → 0002_functions → 0003_rls → 0004_realtime → 0005_cron
```
Retour arrière : restaurer la sauvegarde (*Database → Backups → Restore*) ou supprimer les objets créés (liste dans les fichiers de migration).

Validation préalable possible en local : `npm run test:db` (PostgreSQL 15+ requis) — résultat attendu : `TOUS LES TESTS SQL ONT RÉUSSI`.

## 3. Google OAuth
1. Google Cloud Console → *APIs & Services → Credentials → Create credentials → OAuth client ID* → type **Web application**.
2. *Authorized JavaScript origins* : `https://<compte>.github.io` et `http://localhost:5173`.
3. *Authorized redirect URIs* : `https://<IDENTIFIANT_PROJET>.supabase.co/auth/v1/callback` (adresse donnée par Supabase).
4. Écran de consentement : nom « LUDO ARENA », logo GRS, scopes `email`, `profile`, `openid`.
5. Supabase → *Authentication → Providers → Google* : activer, coller Client ID et **Client secret** (le secret reste dans Supabase).
6. Supabase → *Authentication → URL Configuration* :
   - Site URL : `https://<compte>.github.io/<depot>/`
   - Redirect URLs : `https://<compte>.github.io/<depot>/auth/callback` et `http://localhost:5173/auth/callback`

## 4. Edge Functions
```powershell
npm run sync:engine
supabase secrets set CRON_SECRET=<longue-valeur-aleatoire> ALLOWED_ORIGINS=https://<compte>.github.io,http://localhost:5173
supabase functions deploy game-action
supabase functions deploy room-start
supabase functions deploy matchmaking
supabase functions deploy game-tick --no-verify-jwt
supabase functions deploy delete-account
```
`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont injectées automatiquement par Supabase.

## 5. Tâche planifiée (échéances à l'heure serveur, tournois)
Dashboard → *Database → Extensions* : activer **pg_cron** et **pg_net**. Puis SQL Editor :
```sql
select vault.create_secret('https://<IDENTIFIANT_PROJET>.supabase.co', 'project_url');
select vault.create_secret('<même valeur que CRON_SECRET>', 'cron_secret');
```
Ré-exécuter le bloc final de `0004_realtime → 0005_cron.sql` (il planifie `ludo-arena-tick` chaque minute). Vérifier : `select * from cron.job;`.

## 6. Premier administrateur
Après votre première connexion Google, dans le SQL Editor :
```sql
update public.profiles set role = 'admin' where id = (select id from auth.users where email = '<votre-email>');
```
Les rôles ne sont jamais attribués par le navigateur ; ensuite, utilisez la page Administration.

## 7. Liens de présentation (facultatif)
Variables GitHub `VITE_YOUTUBE_VIDEO_URL` et `VITE_YOUTUBE_CHANNEL_URL` ; les liens n'apparaissent que s'ils sont renseignés.

## 8. Vérification après déploiement
Ouvrir l'URL finale → « Continuer avec Google » → retour sur `/auth/callback` → lobby. Rafraîchir `/<depot>/leaderboard` directement (doit s'afficher). Duel privé à deux comptes jusqu'à la fin et comparer les historiques. Sur téléphone : couper le réseau pendant un tour, rouvrir, vérifier positions, dé et joueur actif.
