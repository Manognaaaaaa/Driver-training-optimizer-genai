# Deploying Training Optimiser

The hosted app has three parts. All three have free tiers.

| Part | Host | What it runs |
|---|---|---|
| Database | **Neon** (Postgres) | All app data and the LLM cache |
| Backend | **Render** (Python web service) | FastAPI from `backend/`, health check `/api/health` |
| Frontend | **Vercel** | The Vite build of `frontend/` |

The repo ships the config for the backend and frontend: `render.yaml` at the root and `frontend/vercel.json`. Secrets are typed into the Neon, Render and Vercel dashboards only. **Never commit `.env`, API keys, Google credentials or database URLs.**

**Branch:** until the Phase 9 to 13 pull requests are merged, deploy from `phase-13-eval-deploy`. After merging, switch Render and Vercel to `main`.

## 1. Neon: the database

1. Sign in at neon.tech and create a project (for example `training-optimiser`), in the region nearest to your Render region.
2. On the project dashboard, open **Connect** and copy the connection string. It looks like:
   `postgresql://<user>:<password>@<host>.neon.tech/neondb?sslmode=require`
   This is a secret.
3. Load the demo data from your own machine with the one-off command below (PowerShell, in `backend/`). It creates every table, seeds with seed 42, simulates 20 weeks and runs the planner once per alert. With `GROQ_API_KEY` set, the planner runs use the real LLM and are cached in Neon, so the hosted demo replays them.

```powershell
cd backend
.venv\Scripts\Activate.ps1
$env:DATABASE_URL = "<the Neon connection string>"
python -m scripts.make_demo_db
Remove-Item Env:DATABASE_URL
```

The app accepts both `postgres://` and `postgresql://` URLs and uses the psycopg 3 driver. Running the command again resets the demo; the LLM cache is kept.

## 2. Render: the backend

1. Sign in at render.com with GitHub and allow access to the repository.
2. **New → Blueprint**, pick the repository and the `phase-13-eval-deploy` branch. Render reads `render.yaml` and proposes one web service, `training-optimiser-api`.
3. Render asks for the values marked `sync: false`:

| Variable | Value |
|---|---|
| `DATABASE_URL` | The Neon connection string |
| `GROQ_API_KEY` | Your Groq key (optional: without it, cached runs still replay and new runs use rule-based strategies) |
| `GEMINI_API_KEY` | Optional fallback key |
| `CORS_ORIGINS` | The Vercel URL from step 3, for example `https://training-optimiser.vercel.app`. Enter a placeholder first and update it after step 3. |

4. Click **Apply**. The first build takes a few minutes, mostly OR-Tools and numpy. When the service shows **Live**, open `https://<service>.onrender.com/api/health`. It should answer `{"status":"ok","database":"ok","tables":23}`.

**These variables are already set in `render.yaml`:**

| Variable | Value |
|---|---|
| `PYTHON_VERSION` | `3.13.9` |
| `PROVIDER_ORDER` | `groq,gemini` (no Ollama on a server) |
| `LLM_DEMO_MODE` | `true` (replay cached AI runs before calling a provider) |
| `CALENDAR_SYNC_ENABLED` | `false` (calendar changes are shown as dry-run rows) |
| `REVIEWER_ENABLED` | `false` |

**Free tier:** the service sleeps after about 15 minutes without traffic. The first request after that takes 30 to 60 seconds. Open `/api/health` a minute before a demo.

## 3. Vercel: the frontend

1. Sign in at vercel.com with GitHub. Click **Add New → Project** and import the repository.
2. **Root Directory:** `frontend`. Vercel detects Vite. `frontend/vercel.json` sets the build command, the output folder `dist`, and the rewrite that lets page links such as `/alerts/3` load directly.
3. **Environment Variables:** add `VITE_API_URL` = `https://<service>.onrender.com`, with no trailing slash.
4. Under **Settings → Git**, set the production branch to `phase-13-eval-deploy` (later `main`). Then deploy.
5. Copy the Vercel URL into Render's `CORS_ORIGINS`. Render redeploys by itself.

`VITE_API_URL` is read at build time. After changing it, redeploy the frontend.

## 4. Check the hosted app

1. Open the Vercel URL. The top bar should show "API connected" and "Live".
2. Follow the Dashboard's guided demo:
   1. Advance (on the Simulation page)
   2. Open an alert
   3. Generate plans (replayed from the cache for the seeded alerts)
   4. Approve
   5. See the calendar
3. Open the Responsible AI and Fairness pages.

## Option: one Vercel project with services (beta)

Instead of Render plus a separate Vercel frontend, the whole app can run as **one Vercel project**. The root `vercel.json` defines two services. Neon stays the database (step 1).

| Service | Folder | Public path | What it runs |
|---|---|---|---|
| `training-optimiser-api` | `backend/` | `/api/*` | FastAPI (`app.main:app`) as a Python function, Python 3.12 (`backend/.python-version`) |
| `frontend` | `frontend/` | everything else | The Vite build, with page links such as `/alerts/3` falling back to `index.html` |

There are no bindings. Neither service calls the other from a server. The browser calls `/api/...` on the same domain, so no `VITE_API_URL` or `CORS_ORIGINS` is needed.

**Steps**

1. In Vercel, **Add New → Project**, import the repository and keep the **Root Directory** at the repository root. Vercel reads `vercel.json` and shows both services.
2. **Environment Variables:** `DATABASE_URL` (the Neon string; the app cannot use SQLite on Vercel, because the file system is read-only) and, if wanted, `GROQ_API_KEY` and `GEMINI_API_KEY`. Also add the values that `render.yaml` sets: `PROVIDER_ORDER=groq,gemini`, `LLM_DEMO_MODE=true`, `LLM_CACHE_ENABLED=true`, `CALENDAR_SYNC_ENABLED=false` and `REVIEWER_ENABLED=false`. Do not set `VITE_API_URL`.
3. Deploy, then open `https://<project>.vercel.app/api/health`.

**Local check:** `vercel dev` from the repository root runs both services together. Plain `npm run dev` also works: Vite forwards `/api` to `http://localhost:8000` (change it with `VITE_PROXY_TARGET`).

**Limits to know (serverless, not a long-running server like Render):**

- **Live updates are best effort.** The event bus is in-process (`app/live/bus.py`), and each request may run on a different instance. Streams are also cut at the function's maximum duration (300 s here). The "Live" badge may drop out. Pages still refresh through the polling fallback and on every click.
- **Background work after a response.** Planner runs, sim advance and plan approval start work with FastAPI `BackgroundTasks`. Vercel does not promise that work keeps running after the response is sent. If a planner run stays on "planning", use the Render setup above for demos, or move that work into the request or a queue.
- **Cold starts.** OR-Tools and numpy make the function large, so the first request after a quiet spell is slow.

## Environment variables, all in one place

| Variable | Where | Required | Notes |
|---|---|---|---|
| `DATABASE_URL` | Render, and your shell for the one-off seed | yes | Neon connection string |
| `CORS_ORIGINS` | Render | yes | Comma-separated frontend origins |
| `GROQ_API_KEY` | Render, local `.env` | no | Real LLM calls; without it the app falls back to rule-based strategies and templates |
| `GEMINI_API_KEY` | Render, local `.env` | no | Fallback provider |
| `PROVIDER_ORDER` | Render | no | `groq,gemini` on the server |
| `LLM_DEMO_MODE` | Render | no | `true` for the demo |
| `CALENDAR_SYNC_ENABLED` | Render | no | `false` unless a Google service account is set up (Phase 11 report) |
| `VITE_API_URL` | Vercel (Render setup only) | Render setup: yes | Backend URL, no trailing slash. Leave unset for the one-project Vercel setup and for local `npm run dev` |
| `VITE_PROXY_TARGET` | local only | no | Where `npm run dev` forwards `/api` (default `http://localhost:8000`) |

## Running against Postgres locally

This is how the Postgres support was tested. It needs Docker Desktop.

```powershell
docker run -d --name to-pg -e POSTGRES_PASSWORD=localdev -e POSTGRES_DB=training -p 55432:5432 postgres:16
cd backend
$env:DATABASE_URL = "postgresql://postgres:localdev@localhost:55432/training"
python -m scripts.make_demo_db
uvicorn app.main:app --port 8001
```

**Tests against Postgres:** create a throwaway database, then run pytest with `TEST_DATABASE_URL`. Each test drops and recreates every table, so never point it at real data.

```powershell
docker exec to-pg psql -U postgres -c "CREATE DATABASE training_test"
$env:TEST_DATABASE_URL = "postgresql://postgres:localdev@localhost:55432/training_test"
pytest -q
```
