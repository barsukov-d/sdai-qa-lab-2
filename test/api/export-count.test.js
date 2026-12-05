import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createApp } from '../../src/server.js'

const apiKey = process.env.NOTES_API_KEY || randomUUID()

let server
let base
beforeAll(async () => {
  server = createApp({ apiKey })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((ok) => server.close(ok)))

const post = (path, data) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })

describe('выгрузка с полем count', () => {
  it('[AC-1] GET /api/export с верным ключом — 200, count числом и равен notes.length', async () => {
    const first = await post('/api/notes', { text: 'для выгрузки' })
    expect(first.ok).toBe(true)
    const second = await post('/api/notes', { text: 'ещё одна для выгрузки' })
    expect(second.ok).toBe(true)

    const r = await fetch(base + '/api/export', { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    const body = await r.json()
    expect(Array.isArray(body.notes)).toBe(true)
    expect(body.notes.length).toBeGreaterThanOrEqual(2)
    expect(typeof body.count).toBe('number')
    expect(body.count).toBe(body.notes.length)
  })
})
