# Mise en ligne : Render + Supabase + cams.ci

Pour passer chez SafariCloud (site et e-mails @cams.ci) : voir [SAFARICLOUD.md](SAFARICLOUD.md).

- **Render** (offre Starter, environ 7 $/mois) fait tourner le site, sans badge et avec le domaine cams.ci. Netlify gratuit affichait un badge, et Render gratuit refuse les domaines personnalisés.
- **Supabase** garde ce que le tableau de bord modifie : contenus, demandes, photos et PDF.
- Une mise à jour du site n’efface donc plus rien.
- Sans les variables Supabase (essais en local), le site range tout dans le dossier `data/`, comme avant.

## 1. Supabase (une seule fois)

1. Sur supabase.com, créer un projet nommé `cams`, région **Europe (Frankfurt)**. Garder le mot de passe de base de données en lieu sûr ; le site n’en a pas besoin.
2. Menu **SQL Editor**, coller ce texte puis cliquer sur **Run** :

```sql
-- Contenus, demandes et réglages du site : une ligne par fichier, lisible seulement avec la clé secrète.
create table if not exists public.cams_store (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.cams_store enable row level security;
grant select, insert, update, delete on public.cams_store to service_role;

-- Photos et PDF envoyés depuis le tableau de bord (dossier privé, servi par le site).
insert into storage.buckets (id, name, public) values ('cams-media', 'cams-media', false)
on conflict (id) do nothing;
```

3. Menu **Project Settings → API Keys** :
   - noter l’adresse du projet (`https://….supabase.co`) ;
   - créer ou copier une **clé secrète** (`sb_secret_…`).
   - Cette clé donne tous les droits : elle ne va que dans `.env.local` et dans Netlify, jamais dans le code ni dans le chat.

## 2. Copier les données actuelles (une seule fois)

Dans `.env.local` (ignoré par Git), ajouter :

```env
SUPABASE_URL=https://votre-projet.supabase.co
SUPABASE_SECRET_KEY=sb_secret_…
```

Puis, à la racine du projet : `node --env-file=.env.local scripts/vers-supabase.mjs`

Le script copie les contenus, les demandes et les fichiers du dossier `data/`. À partir de là, `npm run dev` lit et écrit aussi dans Supabase : ce qui est modifié en local se voit en ligne.

## 3. Render

1. Sur render.com, ouvrir le service `cams` déjà créé (sinon **New → Blueprint → Camsofficiel**, qui lit `render.yaml`) et, dans **Settings → Instance Type**, choisir **Starter**.
2. Dans **Environment**, vérifier `SITE_URL` = `https://cams.ci`, `ADMIN_USER` = `cams`, `SESSION_SECRET` et `NODE_VERSION` = `22`, puis coller directement dans Render les valeurs secrètes :
   - `SUPABASE_URL` et `SUPABASE_SECRET_KEY` (les mêmes qu’en local) ;
   - `ADMIN_PASSWORD` = le mot de passe du tableau de bord ;
   - `GOOGLE_SCRIPT_URL` = l’adresse `/exec` du script Google (voir EMAIL_SETUP.md).
3. **Manual Deploy → Deploy latest commit**. Chaque envoi sur GitHub redéploie ensuite le site.

Une petite tâche GitHub quotidienne (`.github/workflows/reveil-supabase.yml`) ouvre l’accueil du site, ce qui lit Supabase : sans elle, l’offre gratuite de Supabase se met en pause après 7 jours sans visite. Si GitHub la suspend après 60 jours sans envoi sur le dépôt, la réactiver dans l’onglet **Actions**.

## 4. Brancher cams.ci (le DNS reste chez Netlify)

Les serveurs DNS de cams.ci sont ceux de Netlify : on garde cette zone DNS (gratuite, sans badge, elle contient l’enregistrement TXT de Google Search Console). Seul le site quitte Netlify.

1. Render → service `cams` → **Settings → Custom Domains → Add** → `cams.ci`. Render ajoute aussi `www.cams.ci` et le redirige vers `cams.ci`.
2. Netlify → ancien site → **Domain management** : retirer `cams.ci` et `www.cams.ci` du site.
3. Netlify → **Domains → cams.ci** (zone DNS) : ajouter un enregistrement **A** `cams.ci` vers l’adresse IP indiquée par Render (`216.24.57.1`) et un **CNAME** `www` vers l’adresse `….onrender.com` du service. Ne toucher à aucun autre enregistrement.
4. Render → **Verify** : le HTTPS s’active tout seul. Quand `https://cams.ci` s’affiche sans badge, supprimer l’ancien site sur Netlify (**Project configuration → Delete project**), mais jamais la zone DNS `cams.ci`.

## Limites

- **Render Starter** : site toujours allumé (pas de mise en veille), 512 Mo de mémoire, assez pour ce site.
- **Supabase** (gratuit) : 500 Mo de données et 1 Go de fichiers, largement assez pour ce site.
- Photos et PDF : 4 Mo au plus par fichier.
