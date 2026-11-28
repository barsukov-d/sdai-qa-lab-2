import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createApp } from '../../src/server.js'

let server
let base
beforeAll(async () => {
  server = createApp({ apiKey: process.env.NOTES_API_KEY ?? '' })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
afterAll(() => new Promise((ok) => server.close(ok)))

const post = (path, data) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })

describe('API заметок', () => {
  it('отвечает на проверку живости', async () => {
    expect(await (await fetch(base + '/api/health')).json()).toEqual({ ok: true })
  })
  it('созданную заметку можно прочитать по номеру', async () => {
    const created = await (await post('/api/notes', { text: 'позвонить', priority: 'high' })).json()
    const read = await (await fetch(`${base}/api/notes/${created.id}`)).json()
    expect(read).toMatchObject({ id: created.id, text: 'позвонить', priority: 'high' })
  })
  it('пустой текст — отказ 400 с причиной', async () => {
    const r = await post('/api/notes', { text: '' })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toContain('пустым')
  })
  it('выгрузка без ключа на сервере — 503', async () => {
    const closed = createApp({ apiKey: '' })
    await new Promise((ok) => closed.listen(0, '127.0.0.1', ok))
    const r = await fetch(`http://127.0.0.1:${closed.address().port}/api/export`)
    expect(r.status).toBe(503)
    await new Promise((ok) => closed.close(ok))
  })
})
