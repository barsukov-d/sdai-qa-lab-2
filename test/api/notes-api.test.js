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
  it('счётчик всех заметок растёт на 1 после создания заметки', async () => {
    const before = await fetch(base + '/api/notes/count')
    expect(before.status).toBe(200)
    expect(before.headers.get('content-type')).toMatch(/^application\/json/)
    const { count } = await before.json()
    expect(typeof count).toBe('number')
    expect((await post('/api/notes', { text: 'посчитать' })).status).toBe(201)
    const after = await fetch(base + '/api/notes/count')
    expect(after.status).toBe(200)
    expect(await after.json()).toEqual({ count: count + 1 })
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

describe('выгрузка CSV', () => {
  // Тестовое значение ключа, не настоящий секрет.
  const apiKey = 'oPmuYdMNCT95j5QA4Xy9Z3WF4y2BqkoGfyjVHLII'
  let app
  let url
  beforeAll(async () => {
    app = createApp({ apiKey })
    await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
    url = `http://127.0.0.1:${app.address().port}/api/export?format=csv`
  })
  afterAll(() => new Promise((ok) => app.close(ok)))

  it('с верным ключом — 200, text/csv и заголовок id,text,priority,done', async () => {
    const r = await fetch(url, { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toMatch(/^text\/csv/)
    expect((await r.text()).split(/\r?\n/)[0]).toBe('id,text,priority,done')
  })
  it('с неверным ключом — 401', async () => {
    const r = await fetch(url, { headers: { 'X-Api-Key': apiKey + 'x' } })
    expect(r.status).toBe(401)
  })
})

describe('фильтр по выполненным', () => {
  let app
  let url
  beforeAll(async () => {
    app = createApp({ apiKey: '' })
    await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
    url = `http://127.0.0.1:${app.address().port}`
  })
  afterAll(() => new Promise((ok) => app.close(ok)))

  it('?done=true — только выполненная, ?done=false — только невыполненная, без параметра — все', async () => {
    const add = (text) => fetch(url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).then((r) => r.json())
    const first = await add('первая')
    const second = await add('вторая')
    const patched = await fetch(`${url}/api/notes/${first.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: true }) })
    expect(patched.status).toBe(200)

    const doneRes = await fetch(url + '/api/notes?done=true')
    expect(doneRes.status).toBe(200)
    const done = await doneRes.json()
    expect(done).toHaveLength(1)
    expect(done[0].id).toBe(first.id)
    expect(done[0].done).toBe(true)

    const openRes = await fetch(url + '/api/notes?done=false')
    expect(openRes.status).toBe(200)
    const open = await openRes.json()
    expect(open).toHaveLength(1)
    expect(open[0].id).toBe(second.id)
    expect(open[0].done).toBe(false)

    const all = await (await fetch(url + '/api/notes')).json()
    expect(all.map((n) => n.id)).toEqual([first.id, second.id])
  })
})
