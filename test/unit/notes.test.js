import { describe, it, expect } from 'vitest'
import { COLORS, CSV_COLUMNS, LimitError, MAX_PINNED, createStore, csvRow, filterNotes, isToday, pageTitle, parseReminder, pinnedFirst } from '../../src/notes.js'

describe('правила заметок', () => {
  it('добавляет заметку с обычной важностью по умолчанию', () => {
    const store = createStore()
    const note = store.add({ text: '  купить молоко  ' })
    expect(note).toMatchObject({ text: 'купить молоко', priority: 'normal', done: false })
  })
  it('схлопывает подряд идущие пробелы внутри текста', () => {
    const store = createStore()
    const note = store.add({ text: '  а   б  ' })
    expect(note.text).toBe('а б')
    expect(store.get(note.id).text).toBe('а б')
  })
  it('не принимает пустой текст', () => {
    expect(() => createStore().add({ text: '   ' })).toThrow('пустым')
  })
  it('не принимает текст длиннее 200 знаков', () => {
    expect(() => createStore().add({ text: 'я'.repeat(201) })).toThrow('длиннее')
  })
  it('считает сделанные и открытые', () => {
    const store = createStore()
    const a = store.add({ text: 'раз' })
    store.add({ text: 'два' })
    store.setDone(a.id, true)
    expect(store.stats()).toEqual({ total: 2, done: 1, open: 1 })
  })
  it('заголовок вкладки — «Мои заметки — полигон»', () => {
    expect(pageTitle()).toBe('Мои заметки — полигон')
  })
})

// Подменённое «сейчас»: тесты не зависят от реального времени прогона.
const NOW = new Date('2026-12-04T10:00:00Z')
const fixed = () => createStore({ now: () => NOW })

describe('новые поля заметки', () => {
  it('по умолчанию pinned=false, color="none", remind_at=null', () => {
    const note = fixed().add({ text: 'а' })
    expect(note).toMatchObject({ pinned: false, color: 'none', remind_at: null })
  })
})

describe('закрепление', () => {
  it('pin закрепляет, unpin открепляет', () => {
    const store = fixed()
    const a = store.add({ text: 'а' })
    expect(store.pin(a.id).pinned).toBe(true)
    expect(store.get(a.id).pinned).toBe(true)
    expect(store.unpin(a.id).pinned).toBe(false)
    expect(store.get(a.id).pinned).toBe(false)
  })
  it('повторный pin и повторный unpin проходят без ошибки и не меняют состояние', () => {
    const store = fixed()
    const a = store.add({ text: 'а' })
    store.pin(a.id)
    expect(store.pin(a.id).pinned).toBe(true)
    store.unpin(a.id)
    expect(store.unpin(a.id).pinned).toBe(false)
  })
  it('pin и unpin несуществующей заметки — «Заметка не найдена»', () => {
    expect(() => fixed().pin(9999)).toThrow('Заметка не найдена')
    expect(() => fixed().unpin(9999)).toThrow('Заметка не найдена')
  })
})

describe('потолок 5 закреплённых', () => {
  const fill = (store, n) => Array.from({ length: n }, (_, i) => store.add({ text: `з${i + 1}` }))
  it('лимит равен 5', () => {
    expect(MAX_PINNED).toBe(5)
  })
  it('шестое закрепление — отказ LimitError, заметка остаётся незакреплённой', () => {
    const store = fixed()
    const notes = fill(store, 6)
    notes.slice(0, 5).forEach((n) => store.pin(n.id))
    expect(() => store.pin(notes[5].id)).toThrow(LimitError)
    expect(() => store.pin(notes[5].id)).toThrow('Закрепить можно не больше 5 заметок')
    expect(store.get(notes[5].id).pinned).toBe(false)
  })
  it('повторный pin одной из пяти закреплённых не упирается в лимит', () => {
    const store = fixed()
    const notes = fill(store, 5)
    notes.forEach((n) => store.pin(n.id))
    expect(store.pin(notes[0].id).pinned).toBe(true)
  })
  it('после открепления одной из пяти шестую закрепить можно', () => {
    const store = fixed()
    const notes = fill(store, 6)
    notes.slice(0, 5).forEach((n) => store.pin(n.id))
    store.unpin(notes[0].id)
    expect(store.pin(notes[5].id).pinned).toBe(true)
  })
  it('выполненные закреплённые считаются в лимит, удалённая освобождает место', () => {
    const store = fixed()
    const notes = fill(store, 6)
    notes.slice(0, 5).forEach((n) => { store.pin(n.id); store.setDone(n.id, true) })
    expect(() => store.pin(notes[5].id)).toThrow(LimitError)
    store.remove(notes[0].id)
    expect(store.pin(notes[5].id).pinned).toBe(true)
  })
})

describe('порядок закреплённых', () => {
  it('закреплённые идут первыми, внутри групп — по возрастанию id', () => {
    const store = fixed()
    const ids = ['1', '2', '3', '4'].map((t) => store.add({ text: t }).id)
    store.pin(ids[3])
    store.pin(ids[2])
    expect(store.list().map((n) => n.id)).toEqual([ids[2], ids[3], ids[0], ids[1]])
  })
  it('закреплённые первыми и при фильтрах', () => {
    const store = fixed()
    const ids = ['1', '2', '3'].map((t) => store.add({ text: t, color: 'blue' }).id)
    store.pin(ids[2])
    expect(store.list({ color: 'blue', done: 'false' }).map((n) => n.id)).toEqual([ids[2], ids[0], ids[1]])
  })
  it('pinnedFirst сохраняет порядок внутри групп', () => {
    const notes = [{ id: 1, pinned: false }, { id: 2, pinned: true }, { id: 3, pinned: false }, { id: 4, pinned: true }]
    expect(pinnedFirst(notes).map((n) => n.id)).toEqual([2, 4, 1, 3])
  })
})

describe('цвет', () => {
  it('набор цветов — yellow, green, blue, pink, none', () => {
    expect(COLORS).toEqual(['yellow', 'green', 'blue', 'pink', 'none'])
  })
  for (const color of ['yellow', 'green', 'blue', 'pink', 'none']) {
    it(`цвет ${color} принимается при создании и при изменении`, () => {
      const store = fixed()
      expect(store.add({ text: 'а', color }).color).toBe(color)
      const b = store.add({ text: 'б' })
      store.setDone(b.id, true)
      const changed = store.update(b.id, { color })
      expect(changed.color).toBe(color)
      expect(changed.done).toBe(true)
    })
  }
  it('неверный цвет при создании — «Неизвестный цвет», заметка не создаётся', () => {
    const store = fixed()
    expect(() => store.add({ text: 'а', color: 'red' })).toThrow('Неизвестный цвет')
    expect(store.list()).toHaveLength(0)
  })
  it('неверный цвет при изменении — отказ, заметка не меняется совсем', () => {
    const store = fixed()
    const a = store.add({ text: 'а', color: 'blue' })
    expect(() => store.update(a.id, { color: 'red', done: true })).toThrow('Неизвестный цвет')
    expect(store.get(a.id)).toMatchObject({ color: 'blue', done: false })
  })
  it('фильтр ?color отбирает только этот цвет, неверный цвет — отказ', () => {
    const store = fixed()
    store.add({ text: 'ж', color: 'yellow' })
    store.add({ text: 'с', color: 'blue' })
    store.add({ text: 'б' })
    expect(store.list({ color: 'blue' }).map((n) => n.text)).toEqual(['с'])
    expect(store.list({ color: 'none' }).map((n) => n.text)).toEqual(['б'])
    expect(() => store.list({ color: 'red' })).toThrow('Неизвестный цвет')
  })
})

describe('напоминание', () => {
  it('дата в будущем принимается и возвращается ISO-строкой в UTC', () => {
    expect(parseReminder('2026-12-04T13:00:00+02:00', NOW)).toBe('2026-12-04T11:00:00.000Z')
    expect(fixed().add({ text: 'а', remind_at: '2026-12-04T11:00:00Z' }).remind_at).toBe('2026-12-04T11:00:00.000Z')
  })
  it('ровно текущий момент — не прошлое', () => {
    expect(parseReminder(NOW.toISOString(), NOW)).toBe(NOW.toISOString())
  })
  it('дата в прошлом — «Напоминание не может быть в прошлом» при создании и изменении', () => {
    const store = fixed()
    expect(() => store.add({ text: 'а', remind_at: '2026-12-04T09:59:00Z' })).toThrow('Напоминание не может быть в прошлом')
    const a = store.add({ text: 'б', remind_at: '2026-12-04T11:00:00Z' })
    expect(() => store.update(a.id, { remind_at: '2026-12-04T09:59:59.999Z' })).toThrow('Напоминание не может быть в прошлом')
    expect(store.get(a.id).remind_at).toBe('2026-12-04T11:00:00.000Z')
  })
  it('не дата — «Неверная дата напоминания»', () => {
    for (const bad of ['завтра', '2026-12-05', '2026-02-30T10:00:00Z', '2026-12-05T25:00:00Z', 12345]) {
      expect(() => parseReminder(bad, NOW)).toThrow('Неверная дата напоминания')
    }
  })
  it('PATCH remind_at=null и clearReminder снимают напоминание', () => {
    const store = fixed()
    const a = store.add({ text: 'а', remind_at: '2026-12-05T00:00:00Z' })
    expect(store.update(a.id, { remind_at: null }).remind_at).toBe(null)
    store.update(a.id, { remind_at: '2026-12-05T00:00:00Z' })
    expect(store.clearReminder(a.id).remind_at).toBe(null)
    expect(() => store.clearReminder(9999)).toThrow('Заметка не найдена')
  })
})

describe('«сегодня» на границах суток UTC', () => {
  it('входят 00:00:00.000, уже прошедшее время и 23:59:59.999', () => {
    expect(isToday('2026-12-04T00:00:00.000Z', NOW)).toBe(true)
    expect(isToday('2026-12-04T09:00:00.000Z', NOW)).toBe(true)
    expect(isToday('2026-12-04T23:59:59.999Z', NOW)).toBe(true)
  })
  it('не входят соседние сутки и пустое напоминание', () => {
    expect(isToday('2026-12-05T00:00:00.000Z', NOW)).toBe(false)
    expect(isToday('2026-12-03T23:59:59.999Z', NOW)).toBe(false)
    expect(isToday(null, NOW)).toBe(false)
  })
  it('today() отдаёт сегодняшние: закреплённые первыми, внутри — по возрастанию remind_at', () => {
    // Заметки создаются «вчера», чтобы задать и уже прошедшее сегодня время.
    let now = new Date('2026-12-03T12:00:00Z')
    const store = createStore({ now: () => now })
    const add = (text, remind_at) => store.add({ text, remind_at }).id
    const late = add('поздно', '2026-12-04T23:59:59.999Z')
    const early = add('рано', '2026-12-04T00:00:00.000Z')
    const mid = add('днём', '2026-12-04T09:00:00Z')
    add('завтра', '2026-12-05T00:00:00.000Z')
    add('вчера', '2026-12-03T23:59:59.999Z')
    store.add({ text: 'без напоминания' })
    store.pin(late)
    now = NOW
    expect(store.today().map((n) => n.id)).toEqual([late, early, mid])
  })
})

describe('сочетание параметров', () => {
  const build = () => {
    let now = new Date('2026-12-03T12:00:00Z')
    const store = createStore({ now: () => now })
    for (const done of [false, true]) {
      for (const color of ['blue', 'green']) {
        for (const pinned of [false, true]) {
          const n = store.add({ text: `${done}-${color}-${pinned}`, color, remind_at: '2026-12-04T12:00:00Z' })
          if (done) store.setDone(n.id, true)
          if (pinned) store.pin(n.id)
        }
      }
    }
    store.add({ text: 'не сегодня', color: 'green', remind_at: '2026-12-06T12:00:00Z' })
    now = NOW
    return store
  }
  it('done + color + pinned — пересечение условий', () => {
    expect(build().list({ done: 'false', color: 'blue', pinned: 'true' }).map((n) => n.text)).toEqual(['false-blue-true'])
  })
  it('?pinned=false — только незакреплённые', () => {
    expect(build().list({ pinned: 'false' }).every((n) => !n.pinned)).toBe(true)
    expect(build().list({ pinned: 'false' })).toHaveLength(5)
  })
  it('today + color + done — пересечение условий', () => {
    expect(build().today({ color: 'green', done: 'true' }).map((n) => n.text)).toEqual(['true-green-true', 'true-green-false'])
  })
  it('неизвестные значения done и pinned игнорируются', () => {
    const notes = [{ done: true, pinned: false, color: 'none' }, { done: false, pinned: true, color: 'none' }]
    expect(filterNotes(notes, { done: 'да', pinned: 'abc' })).toHaveLength(2)
  })
})

describe('CSV', () => {
  it('колонки pinned, color, remind_at идут после прежних', () => {
    expect(CSV_COLUMNS).toEqual(['id', 'text', 'priority', 'done', 'pinned', 'color', 'remind_at'])
  })
  it('строка закреплённой синей заметки с напоминанием и строка без напоминания', () => {
    const store = fixed()
    const a = store.add({ text: 'а', color: 'blue', remind_at: '2026-12-05T08:00:00Z' })
    store.pin(a.id)
    const b = store.add({ text: 'б' })
    expect(csvRow(store.get(a.id))).toEqual([a.id, 'а', 'normal', false, true, 'blue', '2026-12-05T08:00:00.000Z'])
    expect(csvRow(store.get(b.id))).toEqual([b.id, 'б', 'normal', false, false, 'none', ''])
  })
})
