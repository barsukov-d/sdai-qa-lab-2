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

  it('с верным ключом — 200, text/csv и заголовок id,text,priority,done,archived,updated_at', async () => {
    const r = await fetch(url, { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toMatch(/^text\/csv/)
    expect((await r.text()).split(/\r?\n/)[0]).toBe('id,text,priority,done,archived,updated_at')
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
    expect(all.map((n) => n.id)).toEqual([second.id, first.id])
  })
})

// Свой экземпляр сервера на каждый блок: списки блоков не мешают друг другу.
function serve(options = { apiKey: '' }) {
  const ctx = {}
  beforeAll(async () => {
    ctx.app = createApp(options)
    await new Promise((ok) => ctx.app.listen(0, '127.0.0.1', ok))
    ctx.url = `http://127.0.0.1:${ctx.app.address().port}`
  })
  afterAll(() => new Promise((ok) => ctx.app.close(ok)))
  return ctx
}
const ARCHIVED = 'Заметка в архиве: сначала верните её из архива'
const ids = (notes) => notes.map((n) => n.id)
// Пауза между запросами, чтобы метки времени заметок различались.
const tick = () => new Promise((ok) => setTimeout(ok, 5))

describe('архив в API', () => {
  const ctx = serve()
  const add = (text, extra = {}) => fetch(ctx.url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, ...extra }) }).then((r) => r.json())
  const act = (id, action) => fetch(`${ctx.url}/api/notes/${id}/${action}`, { method: 'POST' })

  it('POST /api/notes/:id/archive — 200 и archived: true, /unarchive — 200 и archived: false', async () => {
    const note = await add('в архив')
    expect(note.archived).toBe(false)
    const archived = await act(note.id, 'archive')
    expect(archived.status).toBe(200)
    expect((await archived.json()).archived).toBe(true)
    const back = await act(note.id, 'unarchive')
    expect(back.status).toBe(200)
    expect((await back.json()).archived).toBe(false)
  })
  it('повторный archive и unarchive неархивной — 200, заметка не меняется', async () => {
    const note = await add('дважды')
    const again = await act(note.id, 'unarchive')
    expect(again.status).toBe(200)
    expect(await again.json()).toEqual(note)
    const first = await (await act(note.id, 'archive')).json()
    const second = await act(note.id, 'archive')
    expect(second.status).toBe(200)
    expect(await second.json()).toEqual(first)
    await act(note.id, 'unarchive')
  })
  it('archive и unarchive неизвестного номера — 404 «Заметка не найдена»', async () => {
    for (const action of ['archive', 'unarchive']) {
      const r = await act(99999, action)
      expect(r.status).toBe(404)
      expect(await r.json()).toEqual({ error: 'Заметка не найдена' })
    }
  })
  it('список без archived и с ?archived=false — без архивных, ?archived=true — только архивные', async () => {
    const open = await add('обычная')
    const hidden = await add('архивная')
    await act(hidden.id, 'archive')
    for (const query of ['', '?archived=false']) {
      const list = await (await fetch(ctx.url + '/api/notes' + query)).json()
      expect(ids(list)).toContain(open.id)
      expect(list.every((n) => n.archived === false)).toBe(true)
    }
    const archived = await (await fetch(ctx.url + '/api/notes?archived=true')).json()
    expect(ids(archived)).toEqual([hidden.id])
  })
  it('?archived=yes — 400 «Параметр archived: допустимо true или false»', async () => {
    const r = await fetch(ctx.url + '/api/notes?archived=yes')
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'Параметр archived: допустимо true или false' })
  })
  it('PATCH архивной — 409, заметка не меняется; после unarchive — 200', async () => {
    const note = await add('не трогать')
    await act(note.id, 'archive')
    const patch = () => fetch(`${ctx.url}/api/notes/${note.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: true }) })
    const refused = await patch()
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: ARCHIVED })
    expect((await (await fetch(`${ctx.url}/api/notes/${note.id}`)).json()).done).toBe(false)
    await act(note.id, 'unarchive')
    const ok = await patch()
    expect(ok.status).toBe(200)
    expect((await ok.json()).done).toBe(true)
  })
  it('DELETE архивной — 409, заметка остаётся; после unarchive — 204', async () => {
    const note = await add('не удалять')
    await act(note.id, 'archive')
    const refused = await fetch(`${ctx.url}/api/notes/${note.id}`, { method: 'DELETE' })
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: ARCHIVED })
    expect((await fetch(`${ctx.url}/api/notes/${note.id}`)).status).toBe(200)
    await act(note.id, 'unarchive')
    expect((await fetch(`${ctx.url}/api/notes/${note.id}`, { method: 'DELETE' })).status).toBe(204)
  })
})

describe('теги в API', () => {
  const ctx = serve()
  const post = (data) => fetch(ctx.url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })

  it('POST /api/notes с tags — теги обрезаны, без пустых и повторов; без tags — []', async () => {
    const tagged = await (await post({ text: 'с тегами', tags: [' Работа ', '', 'работа', 'дом'] })).json()
    expect(tagged.tags).toEqual(['Работа', 'дом'])
    expect((await (await post({ text: 'без тегов' })).json()).tags).toEqual([])
  })
  it('tags не список или не строки — 400 «Теги — это список строк»', async () => {
    for (const tags of ['дом', [1]]) {
      const r = await post({ text: 'плохие теги', tags })
      expect(r.status).toBe(400)
      expect(await r.json()).toEqual({ error: 'Теги — это список строк' })
    }
  })
})

describe('фильтр по тегу в API', () => {
  const ctx = serve()
  const post = (data) => fetch(ctx.url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })

  it('?tag=РАБОТА — только заметки с тегом «работа» целиком', async () => {
    const work = await (await post({ text: 'раз', tags: ['работа'] })).json()
    await post({ text: 'два', tags: ['работаем'] })
    await post({ text: 'три' })
    expect(ids(await (await fetch(ctx.url + '/api/notes?tag=' + encodeURIComponent('РАБОТА'))).json())).toEqual([work.id])
  })
})

describe('поиск в API', () => {
  const ctx = serve()
  const notes = {}
  const search = (q) => fetch(ctx.url + '/api/notes?q=' + q)
  beforeAll(async () => {
    const add = (data) => fetch(ctx.url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }).then((r) => r.json())
    notes.milk = await add({ text: 'Купить Молоко' })
    notes.call = await add({ text: 'звонок', tags: ['Магазин'] })
    notes.other = await add({ text: 'прочее' })
  })

  it('?q=молоко — заметка по тексту без учёта регистра', async () => {
    expect(ids(await (await search(encodeURIComponent('молоко'))).json())).toEqual([notes.milk.id])
  })
  it('?q=%20%20маг%20 — пробелы обрезаются, заметка по тегу', async () => {
    expect(ids(await (await search('%20%20' + encodeURIComponent('маг') + '%20')).json())).toEqual([notes.call.id])
  })
  it('?q=zzz — 200 и пустой список', async () => {
    const r = await search('zzz')
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual([])
  })
  it('?q=м, ?q=%20м%20 и ?q= — 400 «Запрос поиска короче 2 символов»', async () => {
    const m = encodeURIComponent('м')
    for (const q of [m, `%20${m}%20`, '']) {
      const r = await search(q)
      expect(r.status).toBe(400)
      expect(await r.json()).toEqual({ error: 'Запрос поиска короче 2 символов' })
    }
  })
})

describe('сортировка в API', () => {
  const ctx = serve()
  const n = {}
  const order = async (query) => ids(await (await fetch(ctx.url + '/api/notes' + query)).json())
  beforeAll(async () => {
    const add = (text) => fetch(ctx.url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).then((r) => r.json())
    n.b = await add('банан')
    await tick()
    n.a = await add('Апельсин')
    await tick()
    n.c = await add('вишня')
    await tick()
    // Первую отмечают сделанной после создания остальных: она — недавно изменённая.
    const patched = await fetch(`${ctx.url}/api/notes/${n.b.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: true }) }).then((r) => r.json())
    expect(patched.updatedAt > patched.createdAt).toBe(true)
  })

  it('без параметров — новые сверху', async () => expect(await order('')).toEqual([n.c.id, n.a.id, n.b.id]))
  it('?sort=created — новые сверху', async () => expect(await order('?sort=created')).toEqual([n.c.id, n.a.id, n.b.id]))
  it('?sort=created&order=desc — новые сверху', async () => expect(await order('?sort=created&order=desc')).toEqual([n.c.id, n.a.id, n.b.id]))
  it('?sort=created&order=asc — старые сверху', async () => expect(await order('?sort=created&order=asc')).toEqual([n.b.id, n.a.id, n.c.id]))
  it('?sort=updated — недавно изменённые сверху', async () => expect(await order('?sort=updated')).toEqual([n.b.id, n.c.id, n.a.id]))
  it('?sort=updated&order=desc — недавно изменённые сверху', async () => expect(await order('?sort=updated&order=desc')).toEqual([n.b.id, n.c.id, n.a.id]))
  it('?sort=updated&order=asc — давно изменённые сверху', async () => expect(await order('?sort=updated&order=asc')).toEqual([n.a.id, n.c.id, n.b.id]))
  it('?sort=text — по алфавиту без учёта регистра', async () => expect(await order('?sort=text')).toEqual([n.a.id, n.b.id, n.c.id]))
  it('?sort=text&order=asc — по алфавиту', async () => expect(await order('?sort=text&order=asc')).toEqual([n.a.id, n.b.id, n.c.id]))
  it('?sort=text&order=desc — против алфавита', async () => expect(await order('?sort=text&order=desc')).toEqual([n.c.id, n.b.id, n.a.id]))
  it('?sort=priority — 400 «Неизвестная сортировка: допустимо created, updated, text»', async () => {
    const r = await fetch(ctx.url + '/api/notes?sort=priority')
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'Неизвестная сортировка: допустимо created, updated, text' })
  })
  it('?order=up — 400 «Неизвестный порядок: допустимо asc, desc»', async () => {
    const r = await fetch(ctx.url + '/api/notes?order=up')
    expect(r.status).toBe(400)
    expect(await r.json()).toEqual({ error: 'Неизвестный порядок: допустимо asc, desc' })
  })
})

describe('сочетание параметров в API', () => {
  const ctx = serve()

  it('?archived=true&done=false&tag=работа&q=отчёт&sort=text&order=desc — все параметры вместе', async () => {
    const add = async (text, tags, { done = false, archived = true } = {}) => {
      const note = await fetch(ctx.url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, tags }) }).then((r) => r.json())
      if (done) await fetch(`${ctx.url}/api/notes/${note.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done: true }) })
      if (archived) await fetch(`${ctx.url}/api/notes/${note.id}/archive`, { method: 'POST' })
      return note
    }
    const x = await add('Отчёт за май', ['работа'])
    const y = await add('годовой отчёт', ['Работа', 'дом'])
    await add('отчёт сдан', ['работа'], { done: true })
    await add('отчёт открытый', ['работа'], { archived: false })
    await add('отчёт без тега', ['дом'])
    await add('план', ['работа'])
    const query = new URLSearchParams({ archived: 'true', done: 'false', tag: 'работа', q: 'отчёт', sort: 'text', order: 'desc' })
    const r = await fetch(`${ctx.url}/api/notes?${query}`)
    expect(r.status).toBe(200)
    expect(ids(await r.json())).toEqual([x.id, y.id])
  })
})

describe('выгрузка CSV с параметрами списка', () => {
  // Тестовое значение ключа, собранное во время прогона, — не настоящий секрет.
  const apiKey = ['csv', 'test', 'key'].join('-')
  const ctx = serve({ apiKey })
  const exportCsv = (query, key = apiKey) => fetch(`${ctx.url}/api/export?format=csv&${query}`, { headers: { 'X-Api-Key': key } })

  it('?archived=true&sort=text&order=asc — только архивные по алфавиту, archived и updated_at', async () => {
    const add = (text) => fetch(ctx.url + '/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }).then((r) => r.json())
    const archive = (id) => fetch(`${ctx.url}/api/notes/${id}/archive`, { method: 'POST' }).then((r) => r.json())
    const b = await archive((await add('банан')).id)
    const a = await archive((await add('апельсин')).id)
    await add('вишня')
    const r = await exportCsv('archived=true&sort=text&order=asc')
    expect(r.status).toBe(200)
    expect((await r.text()).trim().split('\n')).toEqual([
      'id,text,priority,done,archived,updated_at',
      `${a.id},апельсин,normal,false,true,${a.updatedAt}`,
      `${b.id},банан,normal,false,true,${b.updatedAt}`,
    ])
  })
  it('неверные параметры с верным ключом — те же 400', async () => {
    const m = encodeURIComponent('м')
    const cases = [
      [`q=${m}`, 'Запрос поиска короче 2 символов'],
      ['sort=priority', 'Неизвестная сортировка: допустимо created, updated, text'],
      ['order=up', 'Неизвестный порядок: допустимо asc, desc'],
      ['archived=yes', 'Параметр archived: допустимо true или false'],
    ]
    for (const [query, error] of cases) {
      const r = await exportCsv(query)
      expect(r.status).toBe(400)
      expect(await r.json()).toEqual({ error })
    }
  })
  it('неверный ключ при ?q=м — 401 раньше проверки параметров', async () => {
    expect((await exportCsv(`q=${encodeURIComponent('м')}`, apiKey + 'x')).status).toBe(401)
  })
  it('без ключа на сервере при ?q=м — 503', async () => {
    const closed = createApp({ apiKey: '' })
    await new Promise((ok) => closed.listen(0, '127.0.0.1', ok))
    const r = await fetch(`http://127.0.0.1:${closed.address().port}/api/export?format=csv&q=${encodeURIComponent('м')}`)
    expect(r.status).toBe(503)
    await new Promise((ok) => closed.close(ok))
  })
})
