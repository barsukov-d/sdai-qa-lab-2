import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createApp } from '../../src/server.js'

// Тестовое значение ключа выгрузки, не настоящий секрет.
const apiKey = 'tags-test-export-key'
let server
let base
// Каждому тесту — свой сервер с пустым хранилищем.
beforeEach(async () => {
  server = createApp({ apiKey })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
afterEach(() => new Promise((ok) => server.close(ok)))

const send = (method, path, data) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })
const post = (data) => send('POST', '/api/notes', data)
const patch = (id, data) => send('PATCH', `/api/notes/${id}`, data)
const getJson = async (path) => (await fetch(base + path)).json()

describe('теги при создании заметки', () => {
  it('сохраняются в нормализованном виде', async () => {
    const r = await post({ text: 'a', tags: [' Работа ', 'работа', 'DEV-1'] })
    expect(r.status).toBe(201)
    const created = await r.json()
    expect(created.tags).toEqual(['работа', 'dev-1'])
    expect((await getJson(`/api/notes/${created.id}`)).tags).toEqual(['работа', 'dev-1'])
  })
  it.each([['a b'], ['x_y'], [''], ['a'.repeat(21)]])('неверный тег «%s» — 400 с его значением, заметка не создаётся', async (tag) => {
    const r = await post({ text: 'a', tags: [tag] })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toContain(`«${tag}»`)
    expect(await getJson('/api/notes')).toEqual([])
  })
  it('6 разных тегов — 400 с числом 5', async () => {
    const r = await post({ text: 'a', tags: ['a', 'b', 'c', 'd', 'e', 'f'] })
    expect(r.status).toBe(400)
    expect((await r.json()).error).toContain('5')
    expect(await getJson('/api/notes')).toEqual([])
  })
  it('tags не массив или элемент не строка — 400', async () => {
    expect((await post({ text: 'a', tags: 'abc' })).status).toBe(400)
    expect((await post({ text: 'a', tags: [1] })).status).toBe(400)
    expect(await getJson('/api/notes')).toEqual([])
  })
})

describe('правка тегов', () => {
  it('PATCH меняет теги, не трогая done, и проверяет их', async () => {
    const note = await (await post({ text: 'a', tags: ['old'] })).json()
    expect((await patch(note.id, { done: true })).status).toBe(200)
    const r = await patch(note.id, { tags: ['New', 'new', 'x'] })
    expect(r.status).toBe(200)
    expect(await r.json()).toMatchObject({ done: true, tags: ['new', 'x'] })
    expect((await (await patch(note.id, { done: false })).json()).tags).toEqual(['new', 'x'])
    const bad = await patch(note.id, { tags: ['плохой тег'] })
    expect(bad.status).toBe(400)
    expect((await bad.json()).error).toContain('плохой тег')
    expect(await getJson(`/api/notes/${note.id}`)).toMatchObject({ done: false, tags: ['new', 'x'] })
  })
})

describe('фильтр ?tag=', () => {
  it('отдаёт только заметки с тегом, совмещается с ?done=', async () => {
    const a = await (await post({ text: 'a', tags: ['work'] })).json()
    const b = await (await post({ text: 'b', tags: ['work', 'home'] })).json()
    await post({ text: 'c' })
    await patch(b.id, { done: true })
    expect((await getJson('/api/notes?tag=work')).map((n) => n.id)).toEqual([a.id, b.id])
    expect((await getJson('/api/notes?tag=WORK')).map((n) => n.id)).toEqual([a.id, b.id])
    const none = await fetch(base + '/api/notes?tag=nope')
    expect(none.status).toBe(200)
    expect(await none.json()).toEqual([])
    expect((await getJson('/api/notes?tag=work&done=true')).map((n) => n.id)).toEqual([b.id])
    expect((await getJson('/api/notes?tag=work&done=false')).map((n) => n.id)).toEqual([a.id])
  })
})

describe('сводка тегов GET /api/tags', () => {
  it('без заметок — []', async () => {
    const r = await fetch(base + '/api/tags')
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual([])
  })
  it('теги с числом заметок по убыванию, при равенстве — по алфавиту', async () => {
    for (const tags of [['b', 'a'], ['a'], ['c'], ['b']]) await post({ text: 'x', tags })
    await post({ text: 'без тегов' })
    expect(await getJson('/api/tags')).toEqual([{ tag: 'a', count: 2 }, { tag: 'b', count: 2 }, { tag: 'c', count: 1 }])
  })
})

describe('заметки без тегов', () => {
  it('работают как раньше', async () => {
    const r = await post({ text: 'старая' })
    expect(r.status).toBe(201)
    const note = await r.json()
    expect(note.tags).toEqual([])
    expect((await getJson('/api/notes')).map((n) => n.id)).toEqual([note.id])
    expect(await (await patch(note.id, { done: true })).json()).toMatchObject({ done: true, tags: [] })
    expect((await fetch(`${base}/api/notes/${note.id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await getJson('/api/notes')).toEqual([])
  })
})

describe('колонка tags в CSV', () => {
  it('последняя колонка — теги через точку с запятой, без тегов — пусто', async () => {
    await post({ text: 'с тегами', tags: ['a', 'b'] })
    await post({ text: 'без тегов' })
    const r = await fetch(base + '/api/export?format=csv', { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    const lines = (await r.text()).split(/\r?\n/)
    expect(lines[0]).toBe('id,text,priority,done,tags')
    expect(lines[1].split(',').at(-1)).toBe('a;b')
    expect(lines[2].split(',').at(-1)).toBe('')
  })
})
