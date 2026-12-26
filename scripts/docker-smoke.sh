#!/usr/bin/env bash
set -euo pipefail
expected_lock=$(sha256sum package-lock.json | cut -d' ' -f1)
containers=()
cleanup() {
  for id in "${containers[@]}"; do
    docker rm -f "$id" >/dev/null 2>&1 || true
  done
}
trap cleanup EXIT

probe() {
  local image="$1" workspace="$2" port="$3" expected="$4" mode="${5:-full}"
  local id actual_lock
  id=$(docker run --pull never -d --network none \
    --env DATABASE_URL=postgresql://test_user:test_pass@127.0.0.1:1/jojo_test \
    --env N8N_API_URL=http://127.0.0.1:1 \
    --env N8N_HUB_URL=http://127.0.0.1:1 \
    "$image")
  containers+=("$id")
  if ! actual_lock=$(docker exec "$id" sha256sum /app/package-lock.json | cut -d' ' -f1); then
    docker logs --tail 40 "$id" >&2
    return 1
  fi
  if [ "$actual_lock" != "$expected_lock" ]; then
    echo "$expected: container lock checksum mismatch" >&2
    docker logs --tail 40 "$id" >&2
    return 1
  fi
  if [ "$mode" = prod ]; then
    if ! docker exec "$id" npm ls --all --omit=dev --workspace="$workspace" --include-workspace-root=false >/dev/null; then
      docker logs --tail 40 "$id" >&2
      return 1
    fi
  else
    if ! docker exec "$id" npm ls --all --workspace="$workspace" --include-workspace-root=false >/dev/null; then
      docker logs --tail 40 "$id" >&2
      return 1
    fi
  fi
  if ! docker exec -i "$id" node --input-type=module - "$port" "$expected" <<'NODE'
const [port, expected] = process.argv.slice(2)
const web = expected === 'web' || expected === 'web-dev'
// Vite's existing development listener is localhost (often IPv6), not always IPv4.
const host = expected === 'web-dev' ? 'localhost' : '127.0.0.1'
for (let attempt = 0; attempt < 30; attempt++) {
  try {
    const res = await fetch(`http://${host}:${port}${web ? '/' : '/health'}`, { signal: AbortSignal.timeout(1000) })
    if (res.ok) {
      if (web ? (await res.text()).includes('id="root"') : ((data) => data?.status === 'ok' && data?.service === expected)(await res.json())) {
        console.log(`${expected}: isolated container probe passed`)
        process.exit(0)
      }
    }
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 1000))
}
console.error(`${expected}: isolated container probe failed`)
process.exit(1)
NODE
  then
    docker logs --tail 40 "$id" >&2
    return 1
  fi
}

probe jojo-ci-operations-service:latest packages/api/operations-service 3000 operations-service
probe jojo-ci-crm-service:latest packages/api/crm-service 3001 crm-service
probe jojo-ci-n8n-service:latest packages/api/n8n-service 3002 n8n-service
probe jojo-ci-web:latest packages/web 5173 web prod
probe jojo-ci-web-dev:latest packages/web 5173 web-dev
