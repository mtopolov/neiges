# Déjeuner du Vendredi · Premières Neiges

Petite application pour répartir 50 convives et plus autour de tables de 2 à 20 places.
Sans compte ni mot de passe. Python (Flask) + PostgreSQL, prête pour Render.

## Qui peut faire quoi

- **Créer une table** : tout le monde. On donne le nom de la réservation, le nombre de places
  (2 à 20) et les places déjà prises (prénoms facultatifs).
- **Le créateur d'une table** reçoit un cookie (`pn_owner`, 90 jours, illisible en JavaScript).
  Depuis ce navigateur, il peut renommer la table, changer sa taille, la supprimer, ajouter des
  convives et libérer des places.
- **Les autres** ne peuvent que prendre une place libre, en donnant leur prénom.
- **L'organisateur** dispose d'un lien privé `https://<app>/#admin=<ADMIN_KEY>` qui donne les
  droits de créateur sur toutes les tables (utile si un créateur a perdu son cookie).

Deux personnes ne peuvent pas obtenir la même dernière place : la table est verrouillée en base
le temps de chaque réservation. La page se met à jour seule toutes les 4 secondes.

## Lancer en local

Aucun PostgreSQL à installer : `dev.py` en démarre un, embarqué, dans `./.devdb`.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python dev.py
```

Puis ouvrir http://127.0.0.1:8000 (lien organisateur en local : http://127.0.0.1:8000/#admin=dev).
Pour utiliser une autre base, définir `DATABASE_URL` avant de lancer.

## Déployer sur Render

1. Pousser ce dossier dans un dépôt GitHub ou GitLab.
2. Sur Render : **New → Blueprint**, choisir le dépôt, puis **Apply**. Le fichier `render.yaml`
   crée le service web et la base PostgreSQL, et les relie.
3. La clé organisateur se lit dans le service → **Environment** → `ADMIN_KEY`.

À savoir sur les offres gratuites (modifiables dans `render.yaml`) :

- le service web gratuit s'endort après 15 minutes sans visite (réveil en une minute environ) ;
- la base PostgreSQL gratuite expire 30 jours après sa création.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `app.py` | Serveur : API, règles de droits, schéma de la base (créé au démarrage) |
| `static/` | La page : `index.html`, `styles.css`, `app.js`, et le décor `alps.svg` |
| `render.yaml` | Blueprint Render (service web + PostgreSQL) |
| `dev.py` | Serveur de développement avec PostgreSQL embarqué |
