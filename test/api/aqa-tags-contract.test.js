import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createApp } from '../../src/server.js'

const apiKey = process.env.NOTES_API_KEY || randomUUID()
let server
let base
beforeEach(async () => {
  server = createApp({ apiKey })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
afterEach(() => new Promise((ok) => server.close(ok)))

const send = (method, path, data) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) })
const post = (data) => send('POST', '/api/notes', data)
const patch = (id, data) => send('PATCH', `/api/notes/${id}`, data)
const getJson = async (path) => (await fetch(base + path)).json()
const create = async (data) => {
  const r = await post(data)
  expect(r.status).toBe(201)
  return r.json()
}

describe('контракт тегов (API)', () => {
  it('[AC-1] теги нормализуются при создании и сохраняются', async () => {
    const r = await post({ text: 'a', tags: [' Работа ', 'работа', 'DEV-1'] })
    expect(r.status).toBe(201)
    const created = await r.json()
    expect(created.tags).toEqual(['работа', 'dev-1'])
    expect((await getJson(`/api/notes/${created.id}`)).tags).toEqual(['работа', 'dev-1'])
  })

  it('[AC-2] неверные теги — 400 с понятной ошибкой, заметка не создаётся', async () => {
    for (const tag of ['a b', 'x_y', '', 'a'.repeat(21)]) {
      const r = await post({ text: 'a', tags: [tag] })
      expect(r.status).toBe(400)
      const body = await r.json()
      expect(typeof body.error).toBe('string')
      expect(body.error.length).toBeGreaterThan(0)
      if (tag !== '') expect(body.error).toContain(tag)
    }
    const r6 = await post({ text: 'a', tags: ['a', 'b', 'c', 'd', 'e', 'f'] })
    expect(r6.status).toBe(400)
    expect((await r6.json()).error).toContain('5')
    expect((await post({ text: 'a', tags: 'abc' })).status).toBe(400)
    expect(await getJson('/api/notes')).toEqual([])
  })

  it('[AC-3] PATCH меняет теги, не трогая done, и проверяет их', async () => {
    const note = await create({ text: 'a' })
    expect((await patch(note.id, { done: true })).status).toBe(200)
    const r = await patch(note.id, { tags: ['New', 'new', 'x'] })
    expect(r.status).toBe(200)
    const updated = await r.json()
    expect(updated.tags).toEqual(['new', 'x'])
    expect(updated.done).toBe(true)
    const r2 = await patch(note.id, { done: false })
    expect(r2.status).toBe(200)
    expect((await r2.json()).tags).toEqual(['new', 'x'])
    expect((await patch(note.id, { tags: ['плохой тег'] })).status).toBe(400)
    expect((await getJson(`/api/notes/${note.id}`)).tags).toEqual(['new', 'x'])
  })

  it('[AC-4] фильтр по тегу без учёта регистра и вместе с done', async () => {
    await create({ text: 'n1', tags: ['work'] })
    const second = await create({ text: 'n2', tags: ['work', 'home'] })
    await create({ text: 'n3', tags: [] })
    expect((await patch(second.id, { done: true })).status).toBe(200)
    expect(await getJson('/api/notes?tag=work')).toHaveLength(2)
    expect(await getJson('/api/notes?tag=WORK')).toHaveLength(2)
    const none = await fetch(base + '/api/notes?tag=nope')
    expect(none.status).toBe(200)
    expect(await none.json()).toEqual([])
    const both = await getJson('/api/notes?tag=work&done=true')
    expect(both).toHaveLength(1)
    expect(both[0].id).toBe(second.id)
  })

  it('[AC-5] GET /api/tags — список тегов со счётчиками', async () => {
    const empty = await fetch(base + '/api/tags')
    expect(empty.status).toBe(200)
    expect(await empty.json()).toEqual([])
    for (const tags of [['b', 'a'], ['a'], ['c'], ['b']]) await create({ text: 't', tags })
    const r = await fetch(base + '/api/tags')
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual([{ tag: 'a', count: 2 }, { tag: 'b', count: 2 }, { tag: 'c', count: 1 }])
  })

  it('[AC-6] заметка без тегов работает как раньше', async () => {
    const r = await post({ text: 'старая' })
    expect(r.status).toBe(201)
    const note = await r.json()
    expect(note.tags).toEqual([])
    expect((await getJson('/api/notes')).some((n) => n.id === note.id)).toBe(true)
    const p = await patch(note.id, { done: true })
    expect(p.status).toBe(200)
    expect((await p.json()).done).toBe(true)
    expect((await send('DELETE', `/api/notes/${note.id}`)).status).toBe(204)
    expect((await getJson('/api/notes')).some((n) => n.id === note.id)).toBe(false)
  })

  it('[AC-7] CSV-выгрузка содержит колонку tags', async () => {
    await create({ text: 'с тегами', tags: ['a', 'b'] })
    await create({ text: 'без тегов' })
    const r = await fetch(base + '/api/export?format=csv', { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    const lines = (await r.text()).split(/\r?\n/)
    expect(lines[0]).toBe('id,text,priority,done,tags')
    const tagged = lines.find((l) => l.includes('с тегами'))
    const plain = lines.find((l) => l.includes('без тегов'))
    expect(tagged).toBeDefined()
    expect(plain).toBeDefined()
    expect(tagged.endsWith(',a;b')).toBe(true)
    expect(plain.endsWith(',')).toBe(true)
  })
})
