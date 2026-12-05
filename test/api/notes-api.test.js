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

describe('самая длинная заметка', () => {
  let app
  let url
  beforeAll(async () => {
    app = createApp({ apiKey: '' })
    await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
    url = `http://127.0.0.1:${app.address().port}`
  })
  afterAll(() => new Promise((ok) => app.close(ok)))

  const start = async () => {
    const fresh = createApp({ apiKey: '' })
    await new Promise((ok) => fresh.listen(0, '127.0.0.1', ok))
    return { fresh, at: `http://127.0.0.1:${fresh.address().port}` }
  }
  const add = (at, text) => fetch(at + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) })

  it('без заметок отвечает 200 и {text: null, length: 0}', async () => {
    const r = await fetch(url + '/api/notes/longest')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toMatch(/application\/json/)
    expect(await r.json()).toEqual({ text: null, length: 0 })
  })
  it('возвращает текст заметки из 200 знаков и length 200', async () => {
    const { fresh, at } = await start()
    try {
      const long = 'а'.repeat(200)
      expect((await add(at, 'коротко')).status).toBe(201)
      expect((await add(at, long)).status).toBe(201)
      const r = await fetch(at + '/api/notes/longest')
      expect(r.status).toBe(200)
      expect(await r.json()).toEqual({ text: long, length: 200 })
    } finally {
      await new Promise((ok) => fresh.close(ok))
    }
  })
  it('при равной наибольшей длине возвращает заметку, созданную раньше', async () => {
    const { fresh, at } = await start()
    try {
      expect((await add(at, 'а'.repeat(50))).status).toBe(201)
      expect((await add(at, 'б'.repeat(50))).status).toBe(201)
      expect((await add(at, 'в'.repeat(10))).status).toBe(201)
      const r = await fetch(at + '/api/notes/longest')
      expect(r.status).toBe(200)
      expect(await r.json()).toEqual({ text: 'а'.repeat(50), length: 50 })
    } finally {
      await new Promise((ok) => fresh.close(ok))
    }
  })
})

describe('метки, срок и статистика', () => {
  const start = async () => {
    const fresh = createApp({ apiKey: '' })
    await new Promise((ok) => fresh.listen(0, '127.0.0.1', ok))
    const at = `http://127.0.0.1:${fresh.address().port}`
    const send = (method, path, data) =>
      fetch(at + path, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) })
    const create = async (note) => {
      const r = await send('POST', '/api/notes', note)
      expect(r.status).toBe(201)
      return r.json()
    }
    const get = async (path) => (await fetch(at + path)).json()
    const close = () => new Promise((ok) => fresh.close(ok))
    return { at, send, create, get, close }
  }
  // Дата UTC со сдвигом от сегодняшней на days дней.
  const day = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
  const DUE_ERROR = 'Срок — дата в формате YYYY-MM-DD'

  it('[AC-1] заметка с метками сохраняет их; GET по id отдаёт те же метки', async () => {
    const s = await start()
    try {
      const r = await s.send('POST', '/api/notes', { text: 'x', labels: ['дом', 'срочно'] })
      expect(r.status).toBe(201)
      const created = await r.json()
      expect(created.labels).toEqual(['дом', 'срочно'])
      expect((await s.get(`/api/notes/${created.id}`)).labels).toEqual(['дом', 'срочно'])
    } finally { await s.close() }
  })

  it('[AC-2] заметка без меток и срока — labels [] и due null', async () => {
    const s = await start()
    try {
      const created = await s.create({ text: 'x' })
      expect(created.labels).toEqual([])
      expect(created.due).toBe(null)
    } finally { await s.close() }
  })

  it('[AC-3] метки не массив или не строки — 400 «Метки — массив строк», заметка не создаётся', async () => {
    const s = await start()
    try {
      const { count } = await s.get('/api/notes/count')
      for (const labels of ['дом', [1]]) {
        const r = await s.send('POST', '/api/notes', { text: 'x', labels })
        expect(r.status).toBe(400)
        expect((await r.json()).error).toBe('Метки — массив строк')
      }
      expect(await s.get('/api/notes/count')).toEqual({ count })
    } finally { await s.close() }
  })

  it('[AC-4] 6 меток — 400 «Не больше 5 меток», 5 меток — 201', async () => {
    const s = await start()
    try {
      const r = await s.send('POST', '/api/notes', { text: 'x', labels: ['a', 'b', 'c', 'd', 'e', 'f'] })
      expect(r.status).toBe(400)
      expect((await r.json()).error).toBe('Не больше 5 меток')
      expect((await s.send('POST', '/api/notes', { text: 'x', labels: ['a', 'b', 'c', 'd', 'e'] })).status).toBe(201)
    } finally { await s.close() }
  })

  it('[AC-5] метка из 0 или 21 знака — 400 «Метка — от 1 до 20 знаков», из 1 и 20 — принимается', async () => {
    const s = await start()
    try {
      for (const labels of [[''], ['а'.repeat(21)]]) {
        const r = await s.send('POST', '/api/notes', { text: 'x', labels })
        expect(r.status).toBe(400)
        expect((await r.json()).error).toBe('Метка — от 1 до 20 знаков')
      }
      expect((await s.send('POST', '/api/notes', { text: 'x', labels: ['а', 'б'.repeat(20)] })).status).toBe(201)
    } finally { await s.close() }
  })

  it('[AC-6] повторяющиеся метки — 400 «Метки не должны повторяться»', async () => {
    const s = await start()
    try {
      const r = await s.send('POST', '/api/notes', { text: 'x', labels: ['дом', 'дом'] })
      expect(r.status).toBe(400)
      expect((await r.json()).error).toBe('Метки не должны повторяться')
    } finally { await s.close() }
  })

  it('[AC-7] ?label=X отдаёт только заметки с этой меткой; неизвестная метка — []', async () => {
    const s = await start()
    try {
      const a = await s.create({ text: 'A', labels: ['дом'] })
      await s.create({ text: 'B', labels: ['работа'] })
      const c = await s.create({ text: 'C', labels: ['дом', 'работа'] })
      const r = await fetch(s.at + '/api/notes?label=' + encodeURIComponent('дом'))
      expect(r.status).toBe(200)
      expect((await r.json()).map((n) => n.id)).toEqual([a.id, c.id])
      const none = await fetch(s.at + '/api/notes?label=' + encodeURIComponent('нет'))
      expect(none.status).toBe(200)
      expect(await none.json()).toEqual([])
    } finally { await s.close() }
  })

  it('[AC-8] GET /api/labels — метки с числом заметок по убыванию числа, при равенстве по алфавиту', async () => {
    const s = await start()
    try {
      const empty = await fetch(s.at + '/api/labels')
      expect(empty.status).toBe(200)
      expect(await empty.json()).toEqual([])
      await s.create({ text: '1', labels: ['дом'] })
      await s.create({ text: '2', labels: ['дом', 'работа'] })
      await s.create({ text: '3', labels: ['дом', 'авто'] })
      await s.create({ text: '4', labels: ['работа'] })
      expect(await s.get('/api/labels')).toEqual([
        { label: 'дом', count: 3 },
        { label: 'работа', count: 2 },
        { label: 'авто', count: 1 },
      ])
    } finally { await s.close() }
  })

  it('[AC-9] заметка со сроком сохраняет его; GET по id отдаёт тот же срок', async () => {
    const s = await start()
    try {
      const r = await s.send('POST', '/api/notes', { text: 'x', due: '2026-12-31' })
      expect(r.status).toBe(201)
      const created = await r.json()
      expect(created.due).toBe('2026-12-31')
      expect((await s.get(`/api/notes/${created.id}`)).due).toBe('2026-12-31')
    } finally { await s.close() }
  })

  it('[AC-10] неверный срок — 400 с текстом про формат, заметка не создаётся', async () => {
    const s = await start()
    try {
      const { count } = await s.get('/api/notes/count')
      for (const due of ['31.12.2026', '2026-2-1', '2026-02-30', 20261231]) {
        const r = await s.send('POST', '/api/notes', { text: 'x', due })
        expect(r.status).toBe(400)
        expect((await r.json()).error).toBe(DUE_ERROR)
      }
      expect(await s.get('/api/notes/count')).toEqual({ count })
    } finally { await s.close() }
  })

  const seedDue = async (s) => ({
    jan10: await s.create({ text: '10', due: '2026-01-10' }),
    jan20: await s.create({ text: '20', due: '2026-01-20' }),
    jan30: await s.create({ text: '30', due: '2026-01-30' }),
    none: await s.create({ text: 'без срока' }),
  })

  it('[AC-11] ?due_before=D — только заметки со сроком строго раньше D, без срока не попадают', async () => {
    const s = await start()
    try {
      const { jan10 } = await seedDue(s)
      const r = await fetch(s.at + '/api/notes?due_before=2026-01-20')
      expect(r.status).toBe(200)
      expect((await r.json()).map((n) => n.id)).toEqual([jan10.id])
    } finally { await s.close() }
  })

  it('[AC-12] ?due_after=D — только заметки со сроком строго позже D, без срока не попадают', async () => {
    const s = await start()
    try {
      const { jan30 } = await seedDue(s)
      const r = await fetch(s.at + '/api/notes?due_after=2026-01-20')
      expect(r.status).toBe(200)
      expect((await r.json()).map((n) => n.id)).toEqual([jan30.id])
    } finally { await s.close() }
  })

  it('[AC-13] неверная дата в due_before или due_after — 400 с текстом про формат', async () => {
    const s = await start()
    try {
      for (const q of ['due_before=' + encodeURIComponent('завтра'), 'due_after=2026-13-01']) {
        const r = await fetch(s.at + '/api/notes?' + q)
        expect(r.status).toBe(400)
        expect((await r.json()).error).toBe(DUE_ERROR)
      }
    } finally { await s.close() }
  })

  it('[AC-14] PATCH /api/notes/:id/due меняет срок; неверная дата — 400, нет заметки — 404', async () => {
    const s = await start()
    try {
      const note = await s.create({ text: 'x', due: '2026-12-31' })
      const r = await s.send('PATCH', `/api/notes/${note.id}/due`, { due: '2027-01-15' })
      expect(r.status).toBe(200)
      expect((await r.json()).due).toBe('2027-01-15')
      expect((await s.get(`/api/notes/${note.id}`)).due).toBe('2027-01-15')
      const bad = await s.send('PATCH', `/api/notes/${note.id}/due`, { due: '15.01.2027' })
      expect(bad.status).toBe(400)
      expect((await bad.json()).error).toBe(DUE_ERROR)
      expect((await s.get(`/api/notes/${note.id}`)).due).toBe('2027-01-15')
      expect((await s.send('PATCH', '/api/notes/99999/due', { due: '2027-01-15' })).status).toBe(404)
    } finally { await s.close() }
  })

  it('[AC-15] DELETE /api/notes/:id/due снимает срок; нет заметки — 404', async () => {
    const s = await start()
    try {
      const note = await s.create({ text: 'x', due: '2026-12-31' })
      const r = await s.send('DELETE', `/api/notes/${note.id}/due`)
      expect(r.status).toBe(200)
      expect((await r.json()).due).toBe(null)
      expect((await s.get(`/api/notes/${note.id}`)).due).toBe(null)
      expect((await s.send('DELETE', '/api/notes/99999/due')).status).toBe(404)
    } finally { await s.close() }
  })

  it('[AC-16] GET /api/stats — ровно {total, done, withDue, overdue, labels} с верными значениями', async () => {
    const s = await start()
    try {
      await s.create({ text: 'A', labels: ['дом'], due: day(-1) })
      await s.create({ text: 'B', labels: ['дом', 'работа'], due: day(1) })
      const c = await s.create({ text: 'C' })
      const d = await s.create({ text: 'D', labels: ['авто'], due: day(-2) })
      for (const n of [c, d]) expect((await s.send('PATCH', `/api/notes/${n.id}`, { done: true })).status).toBe(200)
      const r = await fetch(s.at + '/api/stats')
      expect(r.status).toBe(200)
      expect(await r.json()).toEqual({ total: 4, done: 2, withDue: 3, overdue: 1, labels: 3 })
    } finally { await s.close() }
  })

  it('[AC-17] overdue — только невыполненные со сроком строго раньше сегодня (UTC)', async () => {
    const s = await start()
    try {
      await s.create({ text: 'сегодня', due: day(0) })
      const past = await s.create({ text: 'вчера, выполнена', due: day(-1) })
      await s.send('PATCH', `/api/notes/${past.id}`, { done: true })
      expect((await s.get('/api/stats')).overdue).toBe(0)
      await s.create({ text: 'вчера', due: day(-1) })
      expect((await s.get('/api/stats')).overdue).toBe(1)
    } finally { await s.close() }
  })

  it('[AC-18] label, due_after, due_before и done работают вместе по «И»', async () => {
    const s = await start()
    try {
      const a = await s.create({ text: 'A', labels: ['дом'], due: '2026-01-15' })
      const b = await s.create({ text: 'B', labels: ['дом'], due: '2026-01-15' })
      await s.send('PATCH', `/api/notes/${b.id}`, { done: true })
      await s.create({ text: 'C', labels: ['работа'], due: '2026-01-15' })
      await s.create({ text: 'D', labels: ['дом'], due: '2026-02-15' })
      await s.create({ text: 'E', labels: ['дом'] })
      const q = `label=${encodeURIComponent('дом')}&due_after=2026-01-01&due_before=2026-02-01&done=false`
      const r = await fetch(s.at + '/api/notes?' + q)
      expect(r.status).toBe(200)
      expect((await r.json()).map((n) => n.id)).toEqual([a.id])
    } finally { await s.close() }
  })
})

describe('поиск и подсчёт по словам', () => {
  const start = async () => {
    const fresh = createApp({ apiKey: '' })
    await new Promise((ok) => fresh.listen(0, '127.0.0.1', ok))
    const at = `http://127.0.0.1:${fresh.address().port}`
    const send = (method, path, data) =>
      fetch(at + path, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) })
    const create = async (text) => {
      const r = await send('POST', '/api/notes', { text })
      expect(r.status).toBe(201)
      return r.json()
    }
    const get = (path) => fetch(at + path)
    const close = () => new Promise((ok) => fresh.close(ok))
    return { at, send, create, get, close }
  }
  const search = (q) => '/api/notes/search?q=' + encodeURIComponent(q)
  const SEARCH_EMPTY = { error: 'Укажите текст для поиска (q)' }
  const SEARCH_LONG = { error: 'Текст для поиска длиннее 50 знаков' }
  const LIMIT_ERROR = { error: 'limit — целое число от 1 до 20' }

  it('[AC-1] поиск по подстроке без учёта регистра, в том числе по части слова', async () => {
    const s = await start()
    try {
      const note = await s.create('Купить Молоко')
      for (const q of ['молоко', 'МОЛОКО', 'оло']) {
        const r = await s.get(search(q))
        expect(r.status).toBe(200)
        const found = (await r.json()).find((n) => n.id === note.id)
        expect(found.text).toBe('Купить Молоко')
      }
    } finally { await s.close() }
  })

  it('[AC-2] поиск отдаёт только подходящие заметки целиком, в порядке создания, выполненные тоже', async () => {
    const s = await start()
    try {
      const a = await s.create('молоко и хлеб')
      await s.create('сыр')
      const c = await s.create('Молочный коктейль')
      expect((await s.send('PATCH', `/api/notes/${c.id}`, { done: true })).status).toBe(200)
      const r = await s.get(search('мол'))
      expect(r.status).toBe(200)
      const notes = await r.json()
      expect(notes.map((n) => n.id)).toEqual([a.id, c.id])
      for (const n of notes) for (const key of ['id', 'text', 'priority', 'done', 'labels', 'due', 'createdAt']) expect(n).toHaveProperty(key)
    } finally { await s.close() }
  })

  it('[AC-3] ничего не найдено — 200 и []', async () => {
    const s = await start()
    try {
      await s.create('сыр')
      const r = await s.get(search('ананас'))
      expect(r.status).toBe(200)
      expect(await r.json()).toEqual([])
    } finally { await s.close() }
  })

  it('[AC-4] поиск без q — 400 с понятной ошибкой', async () => {
    const s = await start()
    try {
      const r = await s.get('/api/notes/search')
      expect(r.status).toBe(400)
      expect(await r.json()).toEqual(SEARCH_EMPTY)
    } finally { await s.close() }
  })

  it('[AC-5] поиск с пустым q — 400 с той же ошибкой', async () => {
    const s = await start()
    try {
      const r = await s.get('/api/notes/search?q=')
      expect(r.status).toBe(400)
      expect(await r.json()).toEqual(SEARCH_EMPTY)
    } finally { await s.close() }
  })

  it('[AC-6] q длиннее 50 знаков — 400; ровно 50 знаков допустимо', async () => {
    const s = await start()
    try {
      const long = await s.get(search('а'.repeat(51)))
      expect(long.status).toBe(400)
      expect(await long.json()).toEqual(SEARCH_LONG)
      const edge = await s.get(search('а'.repeat(50)))
      expect(edge.status).toBe(200)
      expect(Array.isArray(await edge.json())).toBe(true)
    } finally { await s.close() }
  })

  it('[AC-7] GET /api/notes/words — {words, notes} по всем заметкам', async () => {
    const s = await start()
    try {
      await s.create('раз два три')
      await s.create('четыре')
      const r = await s.get('/api/notes/words')
      expect(r.status).toBe(200)
      expect(r.headers.get('content-type')).toMatch(/application\/json/)
      expect(await r.json()).toEqual({ words: 4, notes: 2 })
    } finally { await s.close() }
  })

  it('[AC-8] слова делятся только пробелами: знаки препинания и дефис не делят слово', async () => {
    const s = await start()
    try {
      await s.create('привет, мир! как-то так')
      expect(await (await s.get('/api/notes/words')).json()).toEqual({ words: 4, notes: 1 })
    } finally { await s.close() }
  })

  it('[AC-9] без заметок /api/notes/words — {words: 0, notes: 0}', async () => {
    const s = await start()
    try {
      const r = await s.get('/api/notes/words')
      expect(r.status).toBe(200)
      expect(await r.json()).toEqual({ words: 0, notes: 0 })
    } finally { await s.close() }
  })

  it('[AC-10] top-words без limit — 5 элементов {word, count}', async () => {
    const s = await start()
    try {
      await s.create('а б в г д е ж')
      const r = await s.get('/api/notes/top-words')
      expect(r.status).toBe(200)
      const top = await r.json()
      expect(top).toHaveLength(5)
      for (const t of top) {
        expect(Object.keys(t).sort()).toEqual(['count', 'word'])
        expect(typeof t.word).toBe('string')
        expect(typeof t.count).toBe('number')
      }
    } finally { await s.close() }
  })

  it('[AC-11] частые слова без учёта регистра, в нижнем регистре', async () => {
    const s = await start()
    try {
      await s.create('Дом дом')
      await s.create('ДОМ сад')
      const top = await (await s.get('/api/notes/top-words')).json()
      expect(top[0]).toEqual({ word: 'дом', count: 3 })
      expect(top.map((t) => t.word)).not.toContain('Дом')
      expect(top.map((t) => t.word)).not.toContain('ДОМ')
    } finally { await s.close() }
  })

  it('[AC-12] top-words по убыванию числа повторов', async () => {
    const s = await start()
    try {
      await s.create('кот кот кот пёс пёс мышь')
      expect(await (await s.get('/api/notes/top-words')).json()).toEqual([
        { word: 'кот', count: 3 },
        { word: 'пёс', count: 2 },
        { word: 'мышь', count: 1 },
      ])
    } finally { await s.close() }
  })

  it('[AC-13] при равном числе повторов — по алфавиту', async () => {
    const s = await start()
    try {
      await s.create('яблоко груша банан груша яблоко банан')
      const top = await (await s.get('/api/notes/top-words')).json()
      expect(top.map((t) => t.word)).toEqual(['банан', 'груша', 'яблоко'])
      for (const t of top) expect(t.count).toBe(2)
    } finally { await s.close() }
  })

  it('[AC-14] limit=K отдаёт K слов, границы 1 и 20 допустимы; слов меньше K — все', async () => {
    const s = await start()
    try {
      await s.create(Array.from({ length: 25 }, (_, i) => `с${i + 1}`).join(' '))
      for (const k of [1, 3, 20]) {
        const r = await s.get(`/api/notes/top-words?limit=${k}`)
        expect(r.status).toBe(200)
        expect(await r.json()).toHaveLength(k)
      }
    } finally { await s.close() }
    const few = await start()
    try {
      await few.create('а б')
      const r = await few.get('/api/notes/top-words?limit=10')
      expect(r.status).toBe(200)
      expect(await r.json()).toHaveLength(2)
    } finally { await few.close() }
  })

  it('[AC-15] limit вне 1–20 — 400', async () => {
    const s = await start()
    try {
      for (const limit of ['0', '21']) {
        const r = await s.get(`/api/notes/top-words?limit=${limit}`)
        expect(r.status).toBe(400)
        expect(await r.json()).toEqual(LIMIT_ERROR)
      }
    } finally { await s.close() }
  })

  it('[AC-16] нечисловой или нецелый limit — 400', async () => {
    const s = await start()
    try {
      for (const limit of ['abc', '2.5', '-1', '']) {
        const r = await s.get(`/api/notes/top-words?limit=${limit}`)
        expect(r.status).toBe(400)
        expect(await r.json()).toEqual(LIMIT_ERROR)
      }
    } finally { await s.close() }
  })

  it('[AC-17] без заметок top-words — 200 и []', async () => {
    const s = await start()
    try {
      const r = await s.get('/api/notes/top-words')
      expect(r.status).toBe(200)
      expect(await r.json()).toEqual([])
    } finally { await s.close() }
  })

  it('[AC-18] прежние адреса count и longest отвечают 200', async () => {
    const s = await start()
    try {
      expect((await s.get('/api/notes/count')).status).toBe(200)
      expect((await s.get('/api/notes/longest')).status).toBe(200)
    } finally { await s.close() }
  })
})
