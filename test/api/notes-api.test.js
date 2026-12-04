import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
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

  it('с верным ключом — 200, text/csv и заголовок id,text,priority,done,pinned,color,remind_at', async () => {
    const r = await fetch(url, { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toMatch(/^text\/csv/)
    expect((await r.text()).split(/\r?\n/)[0]).toBe('id,text,priority,done,pinned,color,remind_at')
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

// Закрепление, цвет и напоминания: свой сервер с подменённым «сейчас».
describe('закрепление, цвет и напоминания', () => {
  const NOW = new Date('2026-12-04T10:00:00Z')
  const apiKey = ['test', 'export', 'key'].join('-')
  let app
  let url
  let now
  beforeEach(async () => {
    now = new Date('2026-12-03T12:00:00Z')
    app = createApp({ apiKey, now: () => now })
    await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
    url = `http://127.0.0.1:${app.address().port}`
  })
  afterEach(() => new Promise((ok) => app.close(ok)))

  const call = async (method, path, data) => {
    const r = await fetch(url + path, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) })
    return { status: r.status, body: await r.json() }
  }
  const add = async (data) => (await call('POST', '/api/notes', data)).body
  const ids = async (path) => (await call('GET', path)).body.map((n) => n.id)
  const NOT_FOUND = { error: 'Заметка не найдена' }

  it('POST /api/notes без новых полей — pinned:false, color:"none", remind_at:null, так же в GET', async () => {
    const created = await call('POST', '/api/notes', { text: 'a' })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ pinned: false, color: 'none', remind_at: null })
    expect((await call('GET', `/api/notes/${created.body.id}`)).body).toMatchObject({ pinned: false, color: 'none', remind_at: null })
    expect((await call('GET', '/api/notes')).body[0]).toMatchObject({ pinned: false, color: 'none', remind_at: null })
  })

  it('POST /pin и /unpin — 200, повторный вызов не меняет состояние', async () => {
    const { id } = await add({ text: 'a' })
    expect(await call('POST', `/api/notes/${id}/pin`)).toMatchObject({ status: 200, body: { pinned: true } })
    expect(await call('POST', `/api/notes/${id}/pin`)).toMatchObject({ status: 200, body: { pinned: true } })
    expect(await call('POST', `/api/notes/${id}/unpin`)).toMatchObject({ status: 200, body: { pinned: false } })
    expect(await call('POST', `/api/notes/${id}/unpin`)).toMatchObject({ status: 200, body: { pinned: false } })
  })

  it('POST /pin и /unpin для несуществующего id — 404', async () => {
    expect(await call('POST', '/api/notes/9999/pin')).toEqual({ status: 404, body: NOT_FOUND })
    expect(await call('POST', '/api/notes/9999/unpin')).toEqual({ status: 404, body: NOT_FOUND })
  })

  it('шестое закрепление — 409, заметка не закреплена; после открепления — 200', async () => {
    const notes = []
    for (let i = 1; i <= 6; i++) notes.push(await add({ text: `з${i}` }))
    for (const n of notes.slice(0, 5)) expect((await call('POST', `/api/notes/${n.id}/pin`)).status).toBe(200)
    expect(await call('POST', `/api/notes/${notes[5].id}/pin`)).toEqual({ status: 409, body: { error: 'Закрепить можно не больше 5 заметок' } })
    expect((await call('GET', `/api/notes/${notes[5].id}`)).body.pinned).toBe(false)
    expect((await call('POST', `/api/notes/${notes[0].id}/pin`)).status).toBe(200)
    await call('POST', `/api/notes/${notes[1].id}/unpin`)
    expect(await call('POST', `/api/notes/${notes[5].id}/pin`)).toMatchObject({ status: 200, body: { pinned: true } })
  })

  it('GET /api/notes — закреплённые первыми: [3,4,1,2]', async () => {
    for (const t of ['1', '2', '3', '4']) await add({ text: t })
    await call('POST', '/api/notes/4/pin')
    await call('POST', '/api/notes/3/pin')
    expect(await ids('/api/notes')).toEqual([3, 4, 1, 2])
    expect(await ids('/api/notes?done=false&color=none')).toEqual([3, 4, 1, 2])
  })

  it('каждый цвет принимается в POST и PATCH, PATCH {color} не трогает done', async () => {
    for (const color of ['yellow', 'green', 'blue', 'pink', 'none']) {
      expect(await call('POST', '/api/notes', { text: color, color })).toMatchObject({ status: 201, body: { color } })
      const { id } = await add({ text: 'x', color: color === 'none' ? 'pink' : 'none' })
      await call('PATCH', `/api/notes/${id}`, { done: true })
      expect(await call('PATCH', `/api/notes/${id}`, { color })).toMatchObject({ status: 200, body: { color, done: true } })
    }
  })

  it('неверный цвет в POST и PATCH — 400 «Неизвестный цвет», ничего не меняется', async () => {
    const { id } = await add({ text: 'a', color: 'blue' })
    expect(await call('POST', '/api/notes', { text: 'b', color: 'red' })).toEqual({ status: 400, body: { error: 'Неизвестный цвет' } })
    expect(await call('PATCH', `/api/notes/${id}`, { color: 'red', done: true })).toEqual({ status: 400, body: { error: 'Неизвестный цвет' } })
    expect((await call('GET', '/api/notes')).body).toHaveLength(1)
    expect((await call('GET', `/api/notes/${id}`)).body).toMatchObject({ color: 'blue', done: false })
  })

  it('GET /api/notes?color — только этот цвет, ?color=red — 400', async () => {
    await add({ text: 'ж', color: 'yellow' })
    const blue = await add({ text: 'с', color: 'blue' })
    const none = await add({ text: 'б' })
    expect(await ids('/api/notes?color=blue')).toEqual([blue.id])
    expect(await ids('/api/notes?color=none')).toEqual([none.id])
    expect(await call('GET', '/api/notes?color=red')).toEqual({ status: 400, body: { error: 'Неизвестный цвет' } })
    expect(await call('GET', '/api/notes/today?color=red')).toEqual({ status: 400, body: { error: 'Неизвестный цвет' } })
  })

  it('remind_at в будущем — 201/200 и ISO в UTC', async () => {
    now = NOW
    const inHour = new Date(NOW.getTime() + 3600_000).toISOString()
    expect(await call('POST', '/api/notes', { text: 'a', remind_at: inHour })).toMatchObject({ status: 201, body: { remind_at: inHour } })
    const { id } = await add({ text: 'b' })
    expect(await call('PATCH', `/api/notes/${id}`, { remind_at: '2026-12-04T13:00:00+02:00' })).toMatchObject({ status: 200, body: { remind_at: '2026-12-04T11:00:00.000Z' } })
  })

  it('remind_at в прошлом — 400 «Напоминание не может быть в прошлом», заметка не меняется', async () => {
    now = NOW
    const minuteAgo = new Date(NOW.getTime() - 60_000).toISOString()
    const error = { status: 400, body: { error: 'Напоминание не может быть в прошлом' } }
    expect(await call('POST', '/api/notes', { text: 'a', remind_at: minuteAgo })).toEqual(error)
    const { id } = await add({ text: 'b', remind_at: '2026-12-05T08:00:00Z' })
    expect(await call('PATCH', `/api/notes/${id}`, { remind_at: minuteAgo })).toEqual(error)
    expect((await call('GET', `/api/notes/${id}`)).body.remind_at).toBe('2026-12-05T08:00:00.000Z')
  })

  it('remind_at не дата — 400 «Неверная дата напоминания», заметка не меняется', async () => {
    const error = { status: 400, body: { error: 'Неверная дата напоминания' } }
    expect(await call('POST', '/api/notes', { text: 'a', remind_at: 'завтра' })).toEqual(error)
    const { id } = await add({ text: 'b', remind_at: '2026-12-05T08:00:00Z' })
    expect(await call('PATCH', `/api/notes/${id}`, { remind_at: 'завтра' })).toEqual(error)
    expect((await call('GET', `/api/notes/${id}`)).body.remind_at).toBe('2026-12-05T08:00:00.000Z')
  })

  it('DELETE /api/notes/:id/reminder — 200 и remind_at:null, для 9999 — 404', async () => {
    const { id } = await add({ text: 'a', remind_at: '2026-12-05T08:00:00Z' })
    expect(await call('DELETE', `/api/notes/${id}/reminder`)).toMatchObject({ status: 200, body: { remind_at: null } })
    expect((await call('GET', `/api/notes/${id}`)).body.remind_at).toBe(null)
    expect(await call('DELETE', '/api/notes/9999/reminder')).toEqual({ status: 404, body: NOT_FOUND })
  })

  it('GET /api/notes/today — только текущие сутки UTC, закреплённые первыми, внутри по remind_at', async () => {
    const late = await add({ text: 'поздно', remind_at: '2026-12-04T23:59:59.999Z' })
    const early = await add({ text: 'рано', remind_at: '2026-12-04T00:00:00.000Z' })
    const mid = await add({ text: 'днём', remind_at: '2026-12-04T09:00:00Z' })
    await add({ text: 'завтра', remind_at: '2026-12-05T00:00:00.000Z' })
    await add({ text: 'вчера', remind_at: '2026-12-03T23:59:59.999Z' })
    await add({ text: 'без напоминания' })
    now = NOW
    expect(await ids('/api/notes/today')).toEqual([early.id, mid.id, late.id])
    await call('POST', `/api/notes/${mid.id}/pin`)
    expect(await ids('/api/notes/today')).toEqual([mid.id, early.id, late.id])
  })

  it('done, color и pinned работают вместе в /api/notes и /api/notes/today', async () => {
    const made = {}
    for (const done of [false, true]) {
      for (const color of ['blue', 'green']) {
        for (const pinned of [false, true]) {
          const n = await add({ text: `${done}-${color}-${pinned}`, color, remind_at: '2026-12-04T12:00:00Z' })
          if (done) await call('PATCH', `/api/notes/${n.id}`, { done: true })
          if (pinned) await call('POST', `/api/notes/${n.id}/pin`)
          made[n.text] = n.id
        }
      }
    }
    await add({ text: 'не сегодня', color: 'green', remind_at: '2026-12-06T12:00:00Z' })
    now = NOW
    expect(await ids('/api/notes?done=false&color=blue&pinned=true')).toEqual([made['false-blue-true']])
    expect(await ids('/api/notes/today?color=green&done=true')).toEqual([made['true-green-true'], made['true-green-false']])
    const unpinned = (await call('GET', '/api/notes?pinned=false')).body
    expect(unpinned).toHaveLength(5)
    expect(unpinned.every((n) => n.pinned === false)).toBe(true)
  })

  it('PATCH {done} не трогает color, pinned и remind_at', async () => {
    const { id } = await add({ text: 'a', color: 'green', remind_at: '2026-12-05T08:00:00Z' })
    await call('POST', `/api/notes/${id}/pin`)
    expect(await call('PATCH', `/api/notes/${id}`, { done: true })).toMatchObject({
      status: 200, body: { done: true, color: 'green', pinned: true, remind_at: '2026-12-05T08:00:00.000Z' },
    })
  })

  it('JSON-выгрузка отдаёт новые поля и прежний count', async () => {
    await add({ text: 'a', color: 'pink' })
    await add({ text: 'b' })
    const r = await fetch(url + '/api/export', { headers: { 'X-Api-Key': apiKey } })
    const data = await r.json()
    expect(data.count).toBe(2)
    for (const n of data.notes) expect(Object.keys(n)).toEqual(expect.arrayContaining(['pinned', 'color', 'remind_at']))
  })

  it('CSV-выгрузка: колонки pinned,color,remind_at, пустое напоминание — пустая ячейка', async () => {
    const a = await add({ text: 'a', color: 'blue', remind_at: '2026-12-05T08:00:00Z' })
    await call('POST', `/api/notes/${a.id}/pin`)
    const b = await add({ text: 'b' })
    const lines = (await (await fetch(url + '/api/export?format=csv', { headers: { 'X-Api-Key': apiKey } })).text()).trim().split('\n')
    expect(lines[0]).toBe('id,text,priority,done,pinned,color,remind_at')
    expect(lines).toContain(`${a.id},a,normal,false,true,blue,2026-12-05T08:00:00.000Z`)
    expect(lines).toContain(`${b.id},b,normal,false,false,none,`)
  })
})
