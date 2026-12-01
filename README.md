# Enterprise Platform

Mini-application de gestion de projets et de tâches, construite avec **Next.js**, **FastAPI**, **PostgreSQL** et **Redis**. Un worker **RQ** exécute les créations de tâches asynchrones. Le dépôt fournit une expérience locale conteneurisée, une API documentée, des tests automatisés et une livraison d'images Docker sur GitHub Container Registry.

> **Périmètre du prototype :** cette version est une base professionnelle pour démonstration et développement. Elle ne contient pas encore d'authentification ni de gestion des rôles. Ne l'exposez pas à des données sensibles ou à des utilisateurs publics avant d'ajouter ces contrôles.

## Fonctionnalités

- Tableau de bord responsive avec résumé des projets et tâches.
- Création, modification de statut et suppression de projets.
- Création, modification de statut et suppression de tâches.
- API REST versionnée sous `/api/v1`, validation des entrées et documentation OpenAPI.
- Migrations de base de données via Alembic.
- PostgreSQL pour la persistance, Redis pour le cache et la file de travaux.
- Création de tâches asynchrone via worker RQ et consultation de l'état du travail.
- Liste des projets mise en cache dans Redis avec invalidation après écriture.
- Healthchecks pour PostgreSQL, Redis, API, worker et interface web.

## Démarrage local avec Docker

Prérequis : Docker Desktop avec Docker Compose.

```bash
docker compose up --build
```

- Interface : <http://localhost:3000>
- API et OpenAPI : <http://localhost:8000/docs>
- Contrôle de santé de l'API : <http://localhost:8000/health>

La route `POST /api/v1/projects/{project_id}/tasks/async` ajoute une tâche à la file Redis et renvoie un identifiant de travail (`202 Accepted`). Le frontend interroge ensuite `GET /api/v1/projects/jobs/{job_id}` ; le worker crée et persiste la tâche dans PostgreSQL.

État des services et journaux :

```bash
docker compose ps
docker compose logs --follow api worker db redis web
```

Si les ports `3000` ou `8000` sont déjà utilisés, choisissez des ports libres :

```bash
WEB_PORT=13000 API_PORT=18000 docker compose up --build
```

Dans ce cas, ouvrez l'interface sur <http://localhost:13000> et l'API sur <http://localhost:18000/docs>.

Les données PostgreSQL et Redis sont conservées dans leurs volumes Docker respectifs. Pour arrêter les services sans supprimer ces données :

```bash
docker compose down
```

Pour repartir d'une base locale vide (suppression du volume de développement) :

```bash
docker compose down --volumes
```

Le mot de passe PostgreSQL par défaut est réservé au développement local. Avant tout déploiement, définissez `POSTGRES_PASSWORD` avec un secret fort fourni par l'environnement d'exécution.

## Développement sans Docker

### Backend

Python 3.12+ :

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload
```

Le backend utilise SQLite par défaut et crée `enterprise_platform.db` dans `backend/`. Copiez `backend/.env.example` vers `backend/.env` pour personnaliser `DATABASE_URL`, `REDIS_URL`, `CORS_ORIGINS` ou `APP_ENV`. Pour la file asynchrone, démarrez Redis et un worker dans des terminaux séparés depuis `backend/` :

```bash
redis-server
python -m app.worker
```

Docker Compose démarre et relie automatiquement tous les services.

### Frontend

Node.js 22+ :

```bash
cd frontend
npm ci
npm run dev
```

Le proxy Next.js transmet `/api/v1/*` au backend. Par défaut, il vise `http://localhost:8000`; le conteneur web utilise `http://api:8000` sur le réseau Compose.

## Tests et qualité

Backend :

```bash
cd backend
pip install -r requirements-dev.txt
ruff check app tests migrations
pytest
```

Frontend :

```bash
cd frontend
npm ci
npm run lint
npm run typecheck
npm run build
```

Les tests backend utilisent une base SQLite isolée et ne nécessitent pas de serveur PostgreSQL.

## CI/CD GitHub Actions

Le workflow [`.github/workflows/main.yml`](./.github/workflows/main.yml) s'exécute sur chaque push et pull request :

1. installe et vérifie le backend avec Ruff, migrations et pytest ;
2. installe, lint, type-check et compile le frontend ;
3. démarre Postgres, Redis, l'API, le worker et le frontend pour un test d'intégration ;
4. sur un push vers `main` uniquement, construit et publie les images `excellence-api`, `excellence-worker` et `excellence-web` dans GitHub Container Registry, taguées `latest` et avec le SHA du commit.

La publication utilise le `GITHUB_TOKEN` fourni par Actions et la permission `packages: write`. Aucune clé de registre externe n'est requise. C'est une livraison d'artefacts conteneurisés ; aucun déploiement automatique vers un hébergeur n'est configuré. Pour un déploiement continu, ajouter une cible (par exemple Azure, AWS, Render ou Kubernetes) et ses secrets/règles d'environnement.

Dependabot surveille mensuellement les dépendances GitHub Actions, Python et npm.
