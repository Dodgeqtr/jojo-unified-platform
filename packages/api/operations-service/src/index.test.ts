import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { once } from 'node:events'
import type { Server } from 'node:http'
import { appRouter } from '../../shared/routers/_app'
import app from './index'

let server: Server
let baseUrl: string
const priorAdminToken = process.env.JOJO_ADMIN_TOKEN

beforeAll(async () => {
  delete process.env.JOJO_ADMIN_TOKEN
  server = app.listen(0)
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test server address')
  baseUrl = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  if (priorAdminToken === undefined) delete process.env.JOJO_ADMIN_TOKEN
  else process.env.JOJO_ADMIN_TOKEN = priorAdminToken
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()))
  }
})

describe('operations-service safety and functionality', () => {
  it('loads the core tRPC router', () => {
    expect(appRouter?._def?.procedures).toBeDefined()
  })

  it('does not claim settings were saved when token is not configured', async () => {
    const response = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sample: true }),
    })
    expect(response.status).toBe(503)
    expect((await response.json()).saved).not.toBe(true)
  })

  it('denies administrative system installations without configured credentials', async () => {
    const response = await fetch(`${baseUrl}/api/system/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: 'test.only' }),
    })
    expect(response.status).toBe(503)
  })

  it('rejects execution requests before contacting n8n when admin token is missing', async () => {
    const response = await fetch(`${baseUrl}/api/workflows/fake/execute`, { method: 'POST' })
    expect(response.status).toBe(503)
  })
})
