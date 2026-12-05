import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from '../../src/server.js'

// Контракт НД-3: закрепление, цвет и напоминания — проверка по README.md и
// наблюдаемому поведению API, без обращения к исходникам приложения.

const here = path.dirname(fileURLToPath(import.meta.url))
const apiKey = crypto.randomUUID()

let app
let url
let now

beforeEach(async () => {
  now = undefined
  app = createApp({ apiKey, now: () => now ?? new Date() })
  await new Promise((ok) => app.listen(0, '127.0.0.1', ok))
  url = `http://127.0.0.1:${app.address().port}`
})
afterEach(() => new Promise((ok) => app.close(ok)))

const call = async (method, p, data) => {
  const headers = {}
  let body
  if (data !== undefined) {
    headers['content-type'] = 'application/json'
    body = JSON.stringify(data)
  }
  const r = await fetch(url + p, { method, headers, body })
  return { status: r.status, body: await r.json() }
}
const add = async (data) => (await call('POST', '/api/notes', data)).body
const ids = async (p) => (await call('GET', p)).body.map((n) => n.id)
const NOT_FOUND = { error: 'Заметка не найдена' }

// Строит дату-время с фиксированным смещением (в часах) для того же момента,
// что и переданный Date — вида 'YYYY-MM-DDTHH:mm:ss+03:00'.
const toOffsetString = (date, offsetHours) => {
  const shifted = new Date(date.getTime() + offsetHours * 3600_000)
  const pad = (n) => String(n).padStart(2, '0')
  const sign = offsetHours >= 0 ? '+' : '-'
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${sign}${pad(Math.abs(offsetHours))}:00`
}

describe('контракт НД-3: закрепление, цвет и напоминания', () => {
  it('[AC-1] POST /api/notes без новых полей — pinned:false, color:"none", remind_at:null; то же в GET по id и в списке', async () => {
    const created = await call('POST', '/api/notes', { text: 'a' })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ pinned: false, color: 'none', remind_at: null })

    const byId = await call('GET', `/api/notes/${created.body.id}`)
    expect(byId.body).toMatchObject({ pinned: false, color: 'none', remind_at: null })

    const list = (await call('GET', '/api/notes')).body
    expect(list.find((n) => n.id === created.body.id)).toMatchObject({ pinned: false, color: 'none', remind_at: null })
  })

  it('[AC-2] pin/unpin переключают pinned, повторный вызов не меняет состояние, для несуществующего id — 404', async () => {
    const { id } = await add({ text: 'a' })
    expect(await call('POST', `/api/notes/${id}/pin`)).toMatchObject({ status: 200, body: { pinned: true } })
    expect(await call('POST', `/api/notes/${id}/pin`)).toMatchObject({ status: 200, body: { pinned: true } })
    expect(await call('POST', `/api/notes/${id}/unpin`)).toMatchObject({ status: 200, body: { pinned: false } })
    expect(await call('POST', `/api/notes/${id}/unpin`)).toMatchObject({ status: 200, body: { pinned: false } })

    expect(await call('POST', '/api/notes/9999/pin')).toEqual({ status: 404, body: NOT_FOUND })
    expect(await call('POST', '/api/notes/9999/unpin')).toEqual({ status: 404, body: NOT_FOUND })
  })

  it('[AC-3] закреплено не больше 5 заметок: 6-я — 409, повторный pin не упирается в лимит, после открепления 6-ю можно закрепить', async () => {
    const notes = []
    for (let i = 0; i < 6; i++) notes.push(await add({ text: `з${i}` }))

    for (const n of notes.slice(0, 5)) expect((await call('POST', `/api/notes/${n.id}/pin`)).status).toBe(200)

    expect(await call('POST', `/api/notes/${notes[5].id}/pin`)).toEqual({ status: 409, body: { error: 'Закрепить можно не больше 5 заметок' } })
    expect((await call('GET', `/api/notes/${notes[5].id}`)).body.pinned).toBe(false)

    expect((await call('POST', `/api/notes/${notes[0].id}/pin`)).status).toBe(200)

    await call('POST', `/api/notes/${notes[1].id}/unpin`)
    expect(await call('POST', `/api/notes/${notes[5].id}/pin`)).toMatchObject({ status: 200, body: { pinned: true } })
  })

  it('[AC-4] закреплённые заметки идут первыми — в /api/notes (и с фильтрами) по id, в /api/notes/today по возрастанию remind_at', async () => {
    now = new Date('2026-12-04T01:00:00Z')

    for (const t of ['1', '2', '3', '4']) await add({ text: t })
    await call('POST', '/api/notes/4/pin')
    await call('POST', '/api/notes/3/pin')
    expect(await ids('/api/notes')).toEqual([3, 4, 1, 2])
    expect(await ids('/api/notes?done=false&color=none')).toEqual([3, 4, 1, 2])

    const r5 = await add({ text: 'пять', remind_at: '2026-12-04T05:00:00Z' })
    const r3 = await add({ text: 'три', remind_at: '2026-12-04T03:00:00Z' })
    const r4 = await add({ text: 'четыре', remind_at: '2026-12-04T04:00:00Z' })
    const r2 = await add({ text: 'два', remind_at: '2026-12-04T02:00:00Z' })
    await call('POST', `/api/notes/${r3.id}/pin`)
    await call('POST', `/api/notes/${r2.id}/pin`)
    expect(await ids('/api/notes/today')).toEqual([r2.id, r3.id, r4.id, r5.id])
  })

  it('[AC-5] каждый цвет принимается при создании и изменении, PATCH {color} не трогает done; неверный цвет — 400 без изменений', async () => {
    for (const color of ['yellow', 'green', 'blue', 'pink', 'none']) {
      expect(await call('POST', '/api/notes', { text: color, color })).toMatchObject({ status: 201, body: { color } })
    }

    const { id } = await add({ text: 'x', color: 'blue' })
    await call('PATCH', `/api/notes/${id}`, { done: true })
    expect(await call('PATCH', `/api/notes/${id}`, { color: 'pink' })).toMatchObject({ status: 200, body: { color: 'pink', done: true } })

    const countBefore = (await call('GET', '/api/notes')).body.length
    expect(await call('POST', '/api/notes', { text: 'плохой', color: 'red' })).toEqual({ status: 400, body: { error: 'Неизвестный цвет' } })
    expect((await call('GET', '/api/notes')).body).toHaveLength(countBefore)

    const prevColor = (await call('GET', `/api/notes/${id}`)).body.color
    expect(await call('PATCH', `/api/notes/${id}`, { color: 'red' })).toEqual({ status: 400, body: { error: 'Неизвестный цвет' } })
    expect((await call('GET', `/api/notes/${id}`)).body.color).toBe(prevColor)
  })

  it('[AC-6] ?color отбирает только заметки этого цвета, неверный цвет в ?color — 400', async () => {
    await add({ text: 'ж', color: 'yellow' })
    const blue = await add({ text: 'с', color: 'blue' })
    const none = await add({ text: 'б' })

    expect(await ids('/api/notes?color=blue')).toEqual([blue.id])
    expect(await ids('/api/notes?color=none')).toEqual([none.id])
    expect(await call('GET', '/api/notes?color=red')).toEqual({ status: 400, body: { error: 'Неизвестный цвет' } })
  })

  it('[AC-7] remind_at в будущем (в т.ч. со смещением) принимается и возвращается как UTC; в прошлом/не дата — 400 без изменений', async () => {
    const future = new Date(Date.now() + 3600_000)
    future.setMilliseconds(0)
    const offsetString = toOffsetString(future, 3)

    const created = await call('POST', '/api/notes', { text: 'a', remind_at: offsetString })
    expect(created.status).toBe(201)
    expect(created.body.remind_at).toBe(future.toISOString())

    const { id } = await add({ text: 'b' })
    const future2 = new Date(Date.now() + 7200_000)
    const patched = await call('PATCH', `/api/notes/${id}`, { remind_at: future2.toISOString() })
    expect(patched.status).toBe(200)
    expect(patched.body.remind_at).toBe(future2.toISOString())

    const past = new Date(Date.now() - 60_000).toISOString()
    const pastError = { status: 400, body: { error: 'Напоминание не может быть в прошлом' } }
    expect(await call('PATCH', `/api/notes/${id}`, { remind_at: past })).toEqual(pastError)
    expect(await call('PATCH', `/api/notes/${id}`, { remind_at: 'завтра' })).toEqual({ status: 400, body: { error: 'Неверная дата напоминания' } })
    expect(await call('POST', '/api/notes', { text: 'c', remind_at: past })).toEqual(pastError)

    expect((await call('GET', `/api/notes/${id}`)).body.remind_at).toBe(future2.toISOString())
  })

  it('[AC-8] DELETE /api/notes/:id/reminder снимает напоминание; для несуществующего id — 404', async () => {
    const future = new Date(Date.now() + 3600_000).toISOString()
    const { id } = await add({ text: 'a', remind_at: future })

    expect(await call('DELETE', `/api/notes/${id}/reminder`)).toMatchObject({ status: 200, body: { remind_at: null } })
    expect((await call('GET', `/api/notes/${id}`)).body.remind_at).toBe(null)
    expect(await call('DELETE', '/api/notes/9999/reminder')).toEqual({ status: 404, body: NOT_FOUND })
  })

  it('[AC-9] GET /api/notes/today отдаёт заметки с напоминанием ровно на текущие сутки UTC', async () => {
    now = new Date('2026-12-03T12:00:00Z')
    await add({ text: 'вчера (нет)', remind_at: '2026-12-03T23:59:59.999Z' })
    await add({ text: 'рано', remind_at: '2026-12-04T00:00:00.000Z' })
    await add({ text: 'днём', remind_at: '2026-12-04T09:00:00Z' })
    await add({ text: 'поздно', remind_at: '2026-12-04T23:59:59.999Z' })
    await add({ text: 'завтра (нет)', remind_at: '2026-12-05T00:00:00.000Z' })
    await add({ text: 'без напоминания' })

    now = new Date('2026-12-04T10:00:00Z')
    const today = (await call('GET', '/api/notes/today')).body
    const reminders = new Set(today.map((n) => n.remind_at))
    expect(reminders).toEqual(new Set(['2026-12-04T00:00:00.000Z', '2026-12-04T09:00:00.000Z', '2026-12-04T23:59:59.999Z']))
  })

  it('[AC-10] done, color и pinned работают вместе как пересечение условий — в /api/notes и в /api/notes/today', async () => {
    now = new Date('2026-12-04T01:00:00Z')
    const made = {}
    let i = 0
    for (const done of [true, false]) {
      for (const color of ['blue', 'green']) {
        for (const pinned of [true, false]) {
          i++
          const remindAt = new Date(Date.parse('2026-12-04T02:00:00Z') + i * 60_000).toISOString()
          const n = await add({ text: `${done}-${color}-${pinned}`, color, remind_at: remindAt })
          if (done) await call('PATCH', `/api/notes/${n.id}`, { done: true })
          if (pinned) await call('POST', `/api/notes/${n.id}/pin`)
          made[`${done}-${color}-${pinned}`] = n.id
        }
      }
    }
    const greenDoneNoReminder = await add({ text: 'зелёная сделанная без напоминания', color: 'green' })
    await call('PATCH', `/api/notes/${greenDoneNoReminder.id}`, { done: true })

    expect(await ids('/api/notes?done=false&color=blue&pinned=true')).toEqual([made['false-blue-true']])
    expect(await ids('/api/notes/today?color=green&done=true')).toEqual([made['true-green-true'], made['true-green-false']])

    const unpinned = (await call('GET', '/api/notes?pinned=false')).body
    expect(unpinned.every((n) => n.pinned === false)).toBe(true)
    const expectedUnpinned = new Set([
      made['true-blue-false'], made['true-green-false'], made['false-blue-false'], made['false-green-false'], greenDoneNoReminder.id,
    ])
    expect(new Set(unpinned.map((n) => n.id))).toEqual(expectedUnpinned)
  })

  it('[AC-11] PATCH {done} не трогает color/pinned/remind_at, PATCH {color} не трогает done; ?done — точный фильтр; /api/export (JSON) содержит новые поля', async () => {
    const future = new Date(Date.now() + 3600_000).toISOString()
    const { id } = await add({ text: 'a', color: 'yellow', remind_at: future })
    await call('POST', `/api/notes/${id}/pin`)

    const afterDone = await call('PATCH', `/api/notes/${id}`, { done: true })
    expect(afterDone).toMatchObject({ status: 200, body: { done: true, color: 'yellow', pinned: true, remind_at: future } })

    const afterColor = await call('PATCH', `/api/notes/${id}`, { color: 'pink' })
    expect(afterColor).toMatchObject({ status: 200, body: { done: true, color: 'pink' } })

    const other = await add({ text: 'b' })
    expect((await call('GET', '/api/notes?done=true')).body.map((n) => n.id)).toEqual([id])
    expect((await call('GET', '/api/notes?done=false')).body.map((n) => n.id)).toEqual([other.id])

    const r = await fetch(url + '/api/export', { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    const data = await r.json()
    expect(data.count).toBe(2)
    for (const n of data.notes) expect(Object.keys(n)).toEqual(expect.arrayContaining(['pinned', 'color', 'remind_at']))
  })

  it('[AC-12] /api/export?format=csv: точный заголовок, закреплённая синяя заметка с напоминанием, заметка без напоминания — пустая ячейка', async () => {
    const future = new Date(Date.now() + 3600_000).toISOString()
    const a = await add({ text: 'a', color: 'blue', remind_at: future })
    await call('POST', `/api/notes/${a.id}/pin`)
    const b = await add({ text: 'b' })

    const r = await fetch(url + '/api/export?format=csv', { headers: { 'X-Api-Key': apiKey } })
    expect(r.status).toBe(200)
    const text = await r.text()
    const lines = text.split(/\r?\n/)
    expect(lines[0]).toBe('id,text,priority,done,pinned,color,remind_at')

    const lineA = lines.find((l) => l.startsWith(`${a.id},`))
    expect(lineA).toBeTruthy()
    expect(lineA).toContain('true')
    expect(lineA).toContain(',blue,')
    expect(lineA).toContain(a.remind_at)

    const lineB = lines.find((l) => l.startsWith(`${b.id},`))
    expect(lineB.endsWith(',none,')).toBe(true)
  })

  it('[AC-16] существующие тесты покрывают закрепление, лимит 5, цвет, прошлое время, сегодня/сутки, csv (unit) и /pin, /unpin, /reminder, /today, статусы 400/404/409 (api)', () => {
    const unitDir = path.join(here, '../unit')
    const apiDir = here
    const readAll = (dir, exclude) => fs.readdirSync(dir)
      .filter((f) => f.endsWith('.test.js') && f !== exclude)
      .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
      .join('\n')
      .toLowerCase()

    const unitContent = readAll(unitDir)
    const apiContent = readAll(apiDir, 'contract-nd3.test.js')

    const hasAny = (content, keywords) => keywords.some((k) => content.includes(k))

    expect(hasAny(unitContent, ['закреплен', 'закреп'])).toBe(true)
    expect(hasAny(unitContent, ['max_pinned', '5'])).toBe(true)
    expect(hasAny(unitContent, ['цвет', 'color'])).toBe(true)
    expect(hasAny(unitContent, ['прошл'])).toBe(true)
    expect(hasAny(unitContent, ['сегодня', 'сутк'])).toBe(true)
    expect(hasAny(unitContent, ['csv'])).toBe(true)

    for (const token of ['/pin', '/unpin', '/reminder', '/today']) expect(apiContent).toContain(token)
    for (const code of ['400', '404', '409']) expect(apiContent).toContain(code)
  })

  it('[AC-17] README.md описывает контракт: поля, адреса, параметры списка, лимит 5, UTC и заголовок CSV', () => {
    const readme = fs.readFileSync(path.join(here, '../../README.md'), 'utf8')
    for (const token of [
      'pinned', 'color', 'remind_at', '/pin', '/unpin', '/reminder', '/today',
      '?color', '?pinned', '5', 'UTC', 'id,text,priority,done,pinned,color,remind_at',
    ]) {
      expect(readme).toContain(token)
    }
  })
})
