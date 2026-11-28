import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomInt } from 'node:crypto'
import { createApp } from '../../src/server.js'

// Ключ генерируется на каждый прогон: 40 символов A-Za-z0-9.
const ALPHABET = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))
  .concat(Array.from({ length: 26 }, (_, i) => String.fromCharCode(97 + i)))
  .concat(Array.from({ length: 10 }, (_, i) => String(i)))
const apiKey = Array.from({ length: 40 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

let server
let base
beforeAll(async () => {
  server = createApp({ apiKey })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((ok) => server.close(ok)))

describe('выгрузка CSV по ключу', () => {
  it('[AC-1] выгрузка CSV с верным ключом: 200, text/csv, заголовок id,text,priority,done', async () => {
    const r = await fetch(base + '/api/export?format=csv', { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type') ?? '').toMatch(/^text\/csv/)
    expect((await r.text()).split(/\r?\n/)[0]).toBe('id,text,priority,done')
  })
  it('[AC-2] выгрузка CSV с неверным ключом: 401', async () => {
    // Неверный ключ: верный плюс лишний символ.
    const r = await fetch(base + '/api/export?format=csv', { headers: { 'X-Api-Key': apiKey + 'x' } })
    expect(r.status).toBe(401)
  })
})
