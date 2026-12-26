import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeDashboardStatus, probeServiceHealth } from '../src/modules/dashboard/pages/healthProbe.ts'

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

test('aggregate dashboard status only accepts documented backend states', () => {
  assert.equal(normalizeDashboardStatus('operational'), 'operational')
  assert.equal(normalizeDashboardStatus('degraded'), 'degraded')
  for (const value of [null, undefined, 'ok', 'healthy', 200, { status: 'operational' }]) {
    assert.equal(normalizeDashboardStatus(value), 'unknown')
  }
})
