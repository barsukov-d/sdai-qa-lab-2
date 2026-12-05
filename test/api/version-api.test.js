import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { createApp } from '../../src/server.js'

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

let server
let base
beforeAll(async () => {
  server = createApp({ apiKey: '' })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((ok) => server.close(ok)))

describe('адрес версии сервиса', () => {
  it('GET /api/version отдаёт 200, имя и версию из package.json', async () => {
    const r = await fetch(base + '/api/version')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8')
    const body = await r.json()
    expect(body.name).toBe('sdai-qa-lab')
    expect(body.version).toBe(pkg.version)
    expect(body).toEqual({ name: 'sdai-qa-lab', version: pkg.version })
  })
})
