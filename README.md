# kube-notes — starter app for the Kubernetes / GitLab CI / Argo CD lab (v1)

A deliberately small app with the **same shape as EVLV**: a web front end that proxies to an API,
which uses PostgreSQL and Redis, plus a one-time database migration. Everything you build for it
(manifests, Helm chart, pipeline, GitOps repo, Rollouts) is reused for EVLV in v2.

```
browser ──> notes-web (nginx, :8080) ──/api──> notes-api (Node 22, :8080) ──> postgres
                                                                         └──> redis
            migrate (one-shot)  ──> postgres
```

## Run it locally (WSL + Docker)

```bash
docker compose up -d --build      # then open http://localhost:8080
docker compose ps -a              # "migrate" should be Exited (0); the rest running
cd api && npm install && npm test # unit tests: no database needed
```

## API

| Endpoint | Purpose | Used in the lab for |
|---|---|---|
| `GET /healthz` | Always 200 while the process lives | liveness probe |
| `GET /readyz` | 200 only if Postgres **and** Redis answer (each check capped at 2 s) | readiness probe |
| `GET /metrics` | Prometheus metrics: `http_requests_total`, `http_request_duration_seconds` | Grafana, Argo Rollouts analysis |
| `GET /api/version` | `{version, color, pod}` | seeing rolling / blue-green / canary changes |
| `GET /api/notes`, `POST /api/notes` | list / add notes (Postgres) | StatefulSet + PVC, data survives Pod restarts |
| `GET /api/visits` | Redis counter | a second dependency, cross-namespace DNS |

## Configuration (environment variables → ConfigMap / Secret)

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `8080` | |
| `APP_VERSION` | `dev` | set by CI to the image tag |
| `APP_COLOR` | `blue` | banner colour in the page; use `green` for the next version |
| `DATABASE_URL` | `postgresql://notes:notes@localhost:5432/notes` | **Secret** in Kubernetes |
| `REDIS_URL` | `redis://localhost:6379` | |
| `FAIL_RATE` | `0` | `0.2` = 20% of `/api` calls return 500 → canary auto-abort drill |
| `DELAY_MS` | `0` | added latency → timeouts, retries, p95 analysis drills |

The web image reads `API_URL` (default `http://notes-api:8080`). In Kubernetes, point it at
`http://notes-api.backend.svc.cluster.local:8080` to practise cross-namespace DNS.

## Migrations

`node src/migrate.js` creates the schema and exits. The API never migrates at start-up, so in
Kubernetes it runs as a **Job** (later an Argo CD **PreSync hook**) — the same pattern EVLV needs.

## Notes

- Images: `node:22-alpine` multi-stage, runs as user `node`; web uses `nginxinc/nginx-unprivileged`.
- `prom-client` prints a deprecation notice on install; it still works and is fine for the lab.
