# JOJO Docker Compose security and deployment preflight

## Security incident: embedded credential removed from the latest source

An Anthropic-style API credential was embedded in the previously committed `docker-compose.yml` default. Treat it as **compromised**, including old branches, history, forks, backups, clones, CI logs, and caches. Removing it from the current source does **not** revoke it.

**Required operational actions before using Anthropic**:
1. Revoke and replace the exposed credential in the provider account. Confirm revocation.
2. Review provider usage and billing for unexpected requests.
3. Supply the replacement in a secure deployment secret store; never commit it to `.env` or the repository.
4. If appropriate, clean Git history with a coordinated, reviewed procedure after backups and impact assessment; history rewriting requires migration of existing clones and cannot replace revocation.

## Isolated development deployment

```sh
cp .env.example .env
# Use a strong unique URL-safe JOJO_DB_PASSWORD in your private .env.
# Never copy the old database password.
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
```

**Important:** JOJO_DB_PASSWORD is mandatory, and should be URL-safe (letters, numbers, underscore, dash) because this stack currently interpolates it into `DATABASE_URL`. To support arbitrary encoded passwords, update the connection-string builder rather than inserting special characters into a URI.

The default gateway listens only on `127.0.0.1:8088`; PostgreSQL, Redis and Ollama use the internal Docker network without publishing host ports. Change the gateway's binding only behind an authenticated TLS reverse proxy. This is a new isolated stack, **not a command to run on production BOSS**; check currently bound ports, memory capacity and volumes before starting.

An NVIDIA GPU is not required for Compose parsing; Ollama may run on CPU and performance will vary. The named model must exist before requests can succeed.

## Integration acceptance criteria

Before marking the environment live: confirm database migrations; n8n API credentials and workflow permissions; administrator token; model availability; health endpoints; browser CORS and authenticated UI; dependency compatibility; rollback from a known backup; and real database/n8n/API integration tests. Missing credentials should fail closed rather than return fabricated success.

The CI security preflight validates the absence of the historical credential and fixed database password, and parses Compose with a test-only placeholder. It does **not** supply production secrets or prove the live services are healthy.
