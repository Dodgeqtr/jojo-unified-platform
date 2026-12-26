import assert from 'node:assert/strict'
import test from 'node:test'
import { createRefreshCoordinator, fetchDashboardSnapshot, fetchStorageSnapshot, parseDashboardSnapshot, parseStorageSnapshot, probeServiceHealth, unknownDashboardSnapshot } from '../src/modules/dashboard/pages/healthProbe.ts'

const svc = { name: 'Operations API', url: 'http://probe.invalid:3000', status: 'unknown', latency: 0, expectedService: 'operations-service' }
const json = (data, options) => new Response(JSON.stringify(data), options)

test('explicit successful health response for the expected service becomes active', async () => {
  const result = await probeServiceHealth(svc, async (url, options) => {
    assert.equal(url, svc.url + '/health')
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal)
    return json({ status: 'ok', service: 'operations-service' })
  })
  assert.equal(result.status, 'active')
})

test('failed health probe never falls back to a generic root page', async () => {
  const calls = []
  const result = await probeServiceHealth(svc, async (url) => {
    calls.push(url)
    if (url.endsWith('/health')) throw new Error('offline')
    return new Response('<html>unrelated site</html>')
  })
  assert.deepEqual(calls, [svc.url + '/health'])
  assert.equal(result.status, 'unknown')
})

test('HTTP 200 HTML is not health evidence', async () => {
  const result = await probeServiceHealth(svc, async () => new Response('<html>home</html>'))
  assert.equal(result.status, 'unknown')
})

test('HTTP errors and explicit degraded status are not active', async () => {
  assert.equal((await probeServiceHealth(svc, async () => json({ status: 'ok' }, { status: 503 }))).status, 'error')
  assert.equal((await probeServiceHealth(svc, async () => json({ status: 'degraded', service: 'operations-service' }))).status, 'error')
})

test('missing or wrong service identity cannot be credited as healthy', async () => {
  for (const payload of [{ status: 'ok' }, { status: 'ok', service: 'unrelated' }]) {
    assert.equal((await probeServiceHealth(svc, async () => json(payload))).status, 'unknown')
  }
})

test('an undocumented service identity cannot be credited as healthy', async () => {
  const target = { ...svc, expectedService: undefined }
  assert.equal((await probeServiceHealth(target, async () => json({ status: 'healthy' }))).status, 'unknown')
  assert.equal((await probeServiceHealth(target, async () => json({ hello: 'world' }))).status, 'unknown')
})

test('a timeout stays unverified and does not retry another endpoint', async () => {
  const calls = []
  let aborted = false
  const result = await probeServiceHealth(svc, async (url, options) => {
    calls.push(url)
    assert.ok(options.signal)
    await new Promise((resolve, reject) => {
      const guard = setTimeout(() => reject(new Error('probe cancellation missing')), 3500)
      options.signal.addEventListener('abort', () => {
        clearTimeout(guard)
        aborted = options.signal.reason?.name === 'TimeoutError'
        reject(options.signal.reason)
      }, { once: true })
    })
  })
  assert.equal(aborted, true)
  assert.deepEqual(calls, [svc.url + '/health'])
  assert.equal(result.status, 'unknown')
})


const validZero = {
  system_status: 'operational',
  services: { n8n: 'active', crm: 'active', database: 'connected' },
  workflows: { active: 0, total: 0 },
  contacts: 0,
  properties: 0,
}

test('a complete consistent operational response preserves actual zero counts', () => {
  assert.deepEqual(parseDashboardSnapshot(validZero), {
    status: 'operational', workflows: { active: 0, total: 0 }, contacts: 0, properties: 0,
  })
})

test('partial and malformed responses are unknown, without invented zero counts', () => {
  for (const value of [null, [], {}, { system_status: 'operational' },
    { ...validZero, workflows: undefined }, { ...validZero, contacts: undefined },
    { ...validZero, services: undefined }, { ...validZero, system_status: 'ok' }]) {
    assert.deepEqual(parseDashboardSnapshot(value), unknownDashboardSnapshot())
  }
})

test('wrong, negative, non-safe, fractional, and inconsistent counts cannot mark a response healthy', () => {
  for (const value of ['0', -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(parseDashboardSnapshot({ ...validZero, contacts: value }), unknownDashboardSnapshot())
    assert.deepEqual(parseDashboardSnapshot({ ...validZero, workflows: { active: value, total: 1 } }), unknownDashboardSnapshot())
  }
  for (const workflows of [{ active: 2, total: 1 }, { active: null, total: 0 }, { active: 0, total: null }, { active: null, total: null }]) {
    assert.deepEqual(parseDashboardSnapshot({ ...validZero, workflows }), unknownDashboardSnapshot())
  }
})

test('valid degraded snapshots preserve explicit nulls and available counts without green status', () => {
  const n8nDown = { ...validZero, system_status: 'degraded', services: { ...validZero.services, n8n: 'unavailable' }, workflows: { active: null, total: null } }
  assert.deepEqual(parseDashboardSnapshot(n8nDown), { status: 'degraded', workflows: { active: null, total: null }, contacts: 0, properties: 0 })
  const dbDown = { ...validZero, system_status: 'degraded', services: { ...validZero.services, crm: 'unknown', database: 'unavailable' }, properties: null }
  assert.deepEqual(parseDashboardSnapshot(dbDown), { status: 'degraded', workflows: { active: 0, total: 0 }, contacts: 0, properties: null })
  assert.deepEqual(parseDashboardSnapshot({ ...validZero, system_status: 'degraded' }), unknownDashboardSnapshot())
  assert.deepEqual(parseDashboardSnapshot({ ...dbDown, system_status: 'operational' }), unknownDashboardSnapshot())
})

test('non-2xx, invalid JSON, and network failure return an unknown snapshot', async () => {
  assert.deepEqual(await fetchDashboardSnapshot(async () => json(validZero, { status: 503 })), unknownDashboardSnapshot())
  assert.deepEqual(await fetchDashboardSnapshot(async () => new Response('<html>not JSON</html>')), unknownDashboardSnapshot())
  assert.deepEqual(await fetchDashboardSnapshot(async () => { throw new Error('offline') }), unknownDashboardSnapshot())
  assert.deepEqual(await fetchDashboardSnapshot(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/dashboard')
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal)
    return json(validZero)
  }), parseDashboardSnapshot(validZero))
})

test('refresh coordinator does not overlap requests or commit after disposal', async () => {
  let complete
  let calls = 0
  let signal
  const results = []
  const coordinator = createRefreshCoordinator(s => {
    calls++
    signal = s
    return new Promise(resolve => { complete = resolve })
  }, value => results.push(value), () => 'unknown', 100)
  const first = coordinator.refresh()
  await Promise.resolve()
  await coordinator.refresh()
  assert.equal(calls, 1)
  coordinator.dispose()
  assert.equal(signal.aborted, true)
  await first
  complete('stale')
  await Promise.resolve()
  assert.deepEqual(results, [])
})

test('timed out refresh cannot publish stale success or block a newer refresh', async () => {
  const results = []
  let complete
  let calls = 0
  let firstSignal
  const coordinator = createRefreshCoordinator(signal => {
    calls++
    if (calls === 1) {
      firstSignal = signal
      return new Promise(resolve => { complete = resolve })
    }
    return Promise.resolve('fresh')
  }, value => results.push(value), () => 'unknown', 20)
  await coordinator.refresh()
  assert.equal(firstSignal.aborted, true)
  assert.deepEqual(results, ['unknown'])
  await coordinator.refresh()
  complete('stale')
  await Promise.resolve()
  assert.deepEqual(results, ['unknown', 'fresh'])
  coordinator.dispose()
})

test('disposal before a queued refresh starts prevents work and commit', async () => {
  let calls = 0
  const results = []
  const coordinator = createRefreshCoordinator(async () => { calls++; return 'unexpected' }, value => results.push(value), () => 'unknown')
  const running = coordinator.refresh()
  coordinator.dispose()
  await running
  assert.equal(calls, 0)
  assert.deepEqual(results, [])
})

const validStorage = { master: 'Test operator', disk_g_connected: true, storage: { total_gb: 100.5, used_gb: 0, free_gb: 100.5 } }

test('valid storage preserves decimal capacities and actual zero usage', () => {
  assert.deepEqual(parseStorageSnapshot(validStorage), validStorage)
  assert.deepEqual(parseStorageSnapshot({ ...validStorage, disk_g_connected: false }), { ...validStorage, disk_g_connected: false })
})

test('legacy storage sentinel is unavailable, never green connection evidence', () => {
  assert.deepEqual(parseStorageSnapshot({ ...validStorage, storage: 'offline' }), { master: 'Test operator', disk_g_connected: null, storage: null })
  assert.equal(parseStorageSnapshot({ ...validStorage, storage: '' }), null)
})

test('malformed master, non-boolean connection flag and absent fields are unknown', () => {
  for (const master of [null, {}, [], 1, '   ']) assert.equal(parseStorageSnapshot({ ...validStorage, master }), null)
  for (const disk_g_connected of [null, 'true', 'false', 1, {}, undefined]) assert.equal(parseStorageSnapshot({ ...validStorage, disk_g_connected }), null)
  for (const storage of [null, undefined, [], {}, { total_gb: 100, used_gb: 0 }]) assert.equal(parseStorageSnapshot({ ...validStorage, storage }), null)
})

test('zero total, invalid, negative and impossible capacities never enter percentage rendering', () => {
  for (const total_gb of [0, -1, NaN, Infinity, '100']) assert.equal(parseStorageSnapshot({ ...validStorage, storage: { total_gb, used_gb: 0, free_gb: 0 } }), null)
  for (const used_gb of [-1, NaN, Infinity, '0', 101]) assert.equal(parseStorageSnapshot({ ...validStorage, storage: { ...validStorage.storage, used_gb } }), null)
  for (const free_gb of [-1, NaN, Infinity, '0', 101]) assert.equal(parseStorageSnapshot({ ...validStorage, storage: { ...validStorage.storage, free_gb } }), null)
})

test('storage fetch validates the unchanged endpoint and never trusts failures', async () => {
  assert.deepEqual(await fetchStorageSnapshot(async (url, options) => {
    assert.equal(url, 'http://localhost:3000/api/system/storage')
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal)
    return json(validStorage)
  }), validStorage)
  assert.equal(await fetchStorageSnapshot(async () => json(validStorage, { status: 503 })), null)
  assert.equal(await fetchStorageSnapshot(async () => new Response('<html>not JSON</html>')), null)
  assert.equal(await fetchStorageSnapshot(async () => json({ ...validStorage, master: {} })), null)
  assert.equal(await fetchStorageSnapshot(async () => { throw new Error('offline') }), null)
})
