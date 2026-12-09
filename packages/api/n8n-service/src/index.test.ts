import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { once } from 'node:events'
import type { Server } from 'node:http'
import app from './index'

let server: Server
let baseUrl: string

beforeAll(async () => {
  server = app.listen(0)
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('No test server address')
  }
  baseUrl = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  if (server?.listening) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve())
    })
  }
})

describe('n8n service truthfulness', () => {
  it('exposes an actual liveness result', async () => {
    const response = await fetch(`${baseUrl}/health`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok', service: 'n8n-service' })
  })

  it('never fabricates a workflow execution ID', async () => {
    const response = await fetch(`${baseUrl}/api/workflows/example/execute`, { method: 'POST' })
    const result = await response.json()
    expect(response.status).toBe(501)
    expect(result.executed).toBe(false)
    expect(result.execution_id).toBeUndefined()
  })
})
