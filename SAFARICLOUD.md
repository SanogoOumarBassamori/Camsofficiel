# Quitter Render pour SafariCloud, avec les e-mails @cams.ci

Supabase ne bouge pas : contenus, demandes, photos et PDF restent où ils sont. On déplace seulement le site, puis le DNS de cams.ci, et on crée les adresses e-mail.

## 0. Ce que SafariCloud a confirmé

L’offre **Starter** suffit : Setup Node.js App, Node.js 22, 1 Go de mémoire, redémarrage automatique, SSL gratuit renouvelé seul, prix TTC.
Elle inclut aussi jusqu’à 10 adresses e-mail : l’offre séparée « Mail Pro » n’est utile que pour plus d’espace ou une IP d’envoi dédiée.
Le serveur ne compile pas le site (1 Go ne suffit pas) : GitHub le compile à chaque envoi et fournit un zip prêt à l’emploi.

## 1. Mettre le site sur SafariCloud (le site actuel reste en ligne pendant ce temps)

1. Récupérer le zip : GitHub → dépôt Camsofficiel → onglet **Actions** → **Paquet SafariCloud** → dernière exécution verte → **Artifacts** → `cams-safaricloud` (bouton **Run workflow** pour en refaire un à la demande).
2. cPanel → **Setup Node.js App → Create Application** :
   - Node.js version : 22 ; Application mode : **Production** ;
   - Application root : `cams` ; Application URL : `cams.ci` ;
   - Application startup file : `site/server.js`.
   Ne jamais cliquer sur **Run NPM Install** : le zip contient déjà tout.
3. cPanel → **Gestionnaire de fichiers** → dossier `cams` → créer un dossier `site`, y envoyer le zip, clic droit → **Extract**, puis supprimer le zip. On doit voir `cams/site/server.js`.
4. Dans l’application Node.js, **Environment variables** : recopier depuis Render → Environment les mêmes noms et valeurs : `SITE_URL`, `ADMIN_USER`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `GOOGLE_SCRIPT_URL` (et `GOOGLE_SITE_VERIFICATION` s’il existe). Enregistrer.
5. Bouton **Restart**.

Pour essayer avant de changer le DNS : sur l’ordinateur, ajouter la ligne `IP_DU_SERVEUR cams.ci` au fichier `C:\Windows\System32\drivers\etc\hosts` (Bloc-notes lancé en administrateur), ouvrir `http://cams.ci`, vérifier l’accueil, le tableau de bord et le formulaire, puis retirer la ligne.

## 2. Créer les e-mails professionnels (avant le changement de DNS)

1. cPanel → **Email Accounts → Create** : par exemple `contact@cams.ci`, avec un mot de passe fort.
2. Lire le courrier : **webmail** depuis cPanel (ou `https://cams.ci/webmail` une fois le DNS branché).
3. Téléphone ou Outlook : cPanel → Email Accounts → **Connect Devices** donne les réglages exacts (en général serveur `mail.cams.ci`, IMAP port 993 et SMTP port 465, tous deux en SSL, identifiant = l’adresse complète).

## 3. Brancher cams.ci sur SafariCloud

Le plus simple : confier tout le DNS à SafariCloud, cPanel crée alors seul les enregistrements du site et des e-mails.

1. Netlify → **Domains → cams.ci** : noter tous les enregistrements, surtout le **TXT `google-site-verification=…`** (Search Console, voir SEO.md).
2. Chez le bureau d’enregistrement de cams.ci (SafariCloud si le domaine y a été acheté) : remplacer les serveurs DNS de Netlify par ceux donnés par SafariCloud (`ns1…`, `ns2…`).
3. cPanel → **Zone Editor → cams.ci** : ajouter le TXT Google noté plus haut, et un TXT `_dmarc` de valeur `v=DMARC1; p=none; rua=mailto:contact@cams.ci`.
4. cPanel → **Email Deliverability** : SPF et DKIM doivent être « Valid » (sinon bouton **Repair**).
5. Le certificat HTTPS s’installe seul une fois le DNS propagé (quelques heures, parfois 24 h) ; s’il tarde, cPanel → **SSL/TLS Status → Run AutoSSL**.

Si l’on préfère garder le DNS chez Netlify : y remplacer l’enregistrement A de `cams.ci` par l’IP SafariCloud, faire pointer le CNAME `www` vers `cams.ci`, et recopier depuis cPanel (Email Deliverability et Zone Editor) le MX, le TXT SPF et le TXT DKIM.

## 4. Relier le site aux nouvelles adresses

- Tableau de bord → **Coordonnées** : remplacer l’adresse Gmail par `contact@cams.ci`.
- Script Google (EMAIL_SETUP.md) : mettre `contact@cams.ci` dans `DESTINATAIRE`, puis Déployer → Gérer les déploiements → crayon → Nouvelle version → Déployer. L’adresse `/exec` ne change pas, rien à toucher sur le site.

## 5. Fermer Render

Quand `https://cams.ci` s’affiche avec le cadenas et que le formulaire envoie bien un e-mail : Render → service `cams` → **Settings → Delete Web Service** (la facturation s’arrête). Si le DNS a quitté Netlify, la zone `cams.ci` de Netlify peut aussi être supprimée. La tâche GitHub qui réveille Supabase continue de marcher, elle ouvre simplement cams.ci.

## Mettre à jour le site ensuite

En place depuis le 30/11/2026 : `cams/site` est un clone Git de la branche `paquet-safaricloud` (compte cPanel `aafsxqve`, serveur host.bm.fsn01.safaricloud.net, IP 159.69.137.242).
Après un envoi sur GitHub, attendre que **Paquet SafariCloud** soit vert (2 à 3 minutes), puis cPanel → **Git Version Control** → site-cams → Gérer → **Pull or Deploy** → **Update from Remote**, et **Redémarrer** dans Setup Node.js App. Les contenus du tableau de bord ne bougent pas (ils sont dans Supabase).
