import { describe, expect, it } from 'vitest'
import { appRouter } from '../../shared/routers/_app'

type InputParser = { safeParse(value: unknown): { success: boolean; data?: Record<string, unknown> } }

function parse(name: string, value: unknown) {
  // Inspect the real tRPC input parser only: never execute a handler, database query, or webhook.
  const procedure = appRouter._def.procedures[name as keyof typeof appRouter._def.procedures]
  const parser = procedure._def.inputs[0] as InputParser
  return parser.safeParse(value)
}

const id = '123e4567-e89b-12d3-a456-426614174000'

describe('Zod 4 migration preserves JOJO input validation', () => {
  it.each([
    ['jojo.executeCommand', { action: 'test.only' }, 'payload'],
    ['jojo.analyze', { query: 'test only' }, 'data'],
    ['n8n.sendCommand', { action: 'test.only' }, 'payload'],
    ['n8n.analyzeProperty', {}, 'data'],
  ] as const)('%s accepts nested optional record data and rejects arrays/scalars', (name, base, key) => {
    const record = { nested: { items: [1, null, true] }, text: 'fixture' }
    expect(parse(name, base).success).toBe(true)
    expect(parse(name, { ...base, [key]: record }).data?.[key]).toEqual(record)
    expect(parse(name, { ...base, [key]: [1] }).success).toBe(false)
    expect(parse(name, { ...base, [key]: 'invalid' }).success).toBe(false)
  })

  it.each(['properties.update', 'crmDeals.update'])('%s does not silently write default currency on partial update', name => {
    expect(parse(name, { id }).data).toEqual({ id })
    expect(parse(name, { id, currency: 'USD' }).data).toEqual({ id, currency: 'USD' })
    expect(parse(name, { id: 'invalid' }).success).toBe(false)
  })

  it('preserves database defaults on create and validates contact email', () => {
    expect(parse('properties.create', { org_id: id, name: 'test fixture' }).data).toEqual({ org_id: id, name: 'test fixture' })
    expect(parse('crmDeals.create', { org_id: id, title: 'test fixture' }).data).toEqual({ org_id: id, title: 'test fixture' })
    expect(parse('contracts.create', { org_id: id }).data).toEqual({ org_id: id })
    expect(parse('crmContacts.create', { org_id: id, first_name: 'fixture', email: 'not-an-email' }).success).toBe(false)
  })
})
