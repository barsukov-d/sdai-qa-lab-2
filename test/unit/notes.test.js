import { describe, it, expect, vi, afterEach } from 'vitest'
import { createStore, pageTitle, selectNotes, normalizeNote, csvRows } from '../../src/notes.js'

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

const ARCHIVED = 'Заметка в архиве: сначала верните её из архива'
const ids = (notes) => notes.map((n) => n.id)

// Заметки, созданные в разные минуты: createdAt идёт по возрастанию id.
function seeded() {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-01-01T10:00:00Z'))
  const store = createStore()
  const b = store.add({ text: 'банан' })
  vi.setSystemTime(new Date('2026-01-01T10:01:00Z'))
  const a = store.add({ text: 'Апельсин' })
  vi.setSystemTime(new Date('2026-01-01T10:02:00Z'))
  const c = store.add({ text: 'вишня' })
  // Самую раннюю отмечают сделанной позже всех: она — недавно изменённая.
  vi.setSystemTime(new Date('2026-01-01T10:03:00Z'))
  store.setDone(b.id, true)
  return { store, a, b, c }
}

describe('архив', () => {
  afterEach(() => vi.useRealTimers())

  it('новая заметка не в архиве, без тегов, updatedAt равен createdAt', () => {
    const note = createStore().add({ text: 'раз' })
    expect(note).toMatchObject({ archived: false, tags: [] })
    expect(note.updatedAt).toBe(note.createdAt)
  })
  it('archive отправляет заметку в архив, unarchive возвращает', () => {
    const store = createStore()
    const note = store.add({ text: 'раз' })
    expect(store.archive(note.id).archived).toBe(true)
    expect(store.get(note.id).archived).toBe(true)
    expect(store.unarchive(note.id).archived).toBe(false)
    expect(store.get(note.id).archived).toBe(false)
  })
  it('повторный archive и unarchive неархивной не ошибка и заметку не меняют', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'))
    const store = createStore()
    const note = store.add({ text: 'раз' })
    expect(store.unarchive(note.id)).toEqual(note)
    vi.setSystemTime(new Date('2026-01-01T11:00:00Z'))
    const archived = store.archive(note.id)
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
    expect(store.archive(note.id)).toEqual(archived)
  })
  it('archive и unarchive неизвестного номера — «Заметка не найдена»', () => {
    expect(() => createStore().archive(99999)).toThrow('Заметка не найдена')
    expect(() => createStore().unarchive(99999)).toThrow('Заметка не найдена')
  })
  it('архивную заметку нельзя отметить сделанной — ошибка, заметка не меняется', () => {
    const store = createStore()
    const note = store.add({ text: 'раз' })
    store.archive(note.id)
    expect(() => store.setDone(note.id, true)).toThrow(ARCHIVED)
    expect(store.get(note.id).done).toBe(false)
  })
  it('архивную заметку нельзя удалить — ошибка, заметка остаётся', () => {
    const store = createStore()
    const note = store.add({ text: 'раз' })
    store.archive(note.id)
    expect(() => store.remove(note.id)).toThrow(ARCHIVED)
    expect(store.get(note.id).id).toBe(note.id)
  })
  it('после возврата из архива заметку можно отметить и удалить', () => {
    const store = createStore()
    const note = store.add({ text: 'раз' })
    store.archive(note.id)
    store.unarchive(note.id)
    expect(store.setDone(note.id, true).done).toBe(true)
    store.remove(note.id)
    expect(store.list()).toEqual([])
  })
  it('updatedAt меняется при смене done, архивировании и возврате, createdAt — нет', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'))
    const store = createStore()
    const note = store.add({ text: 'раз' })
    expect(note.updatedAt).toBe('2026-01-01T10:00:00.000Z')
    vi.setSystemTime(new Date('2026-01-01T11:00:00Z'))
    expect(store.setDone(note.id, true)).toMatchObject({ updatedAt: '2026-01-01T11:00:00.000Z', createdAt: note.createdAt })
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'))
    expect(store.archive(note.id)).toMatchObject({ updatedAt: '2026-01-01T12:00:00.000Z', createdAt: note.createdAt })
    vi.setSystemTime(new Date('2026-01-01T13:00:00Z'))
    expect(store.unarchive(note.id)).toMatchObject({ updatedAt: '2026-01-01T13:00:00.000Z', createdAt: note.createdAt })
  })
  it('список без archived и с archived=false — без архивных, archived=true — только архивные', () => {
    const store = createStore()
    const open = store.add({ text: 'раз' })
    const hidden = store.add({ text: 'два' })
    store.archive(hidden.id)
    expect(ids(selectNotes(store.list()))).toEqual([open.id])
    expect(ids(selectNotes(store.list(), { archived: 'false' }))).toEqual([open.id])
    expect(ids(selectNotes(store.list(), { archived: 'true' }))).toEqual([hidden.id])
  })
  it('неверное значение archived — ошибка', () => {
    expect(() => selectNotes([], { archived: 'yes' })).toThrow('Параметр archived: допустимо true или false')
  })
})

describe('теги', () => {
  it('теги обрезаются, пустые и повторы без учёта регистра убираются', () => {
    const note = createStore().add({ text: 'раз', tags: [' Работа ', '', 'работа', 'дом'] })
    expect(note.tags).toEqual(['Работа', 'дом'])
  })
  it('теги не списком или не строками — «Теги — это список строк»', () => {
    expect(() => createStore().add({ text: 'раз', tags: 'дом' })).toThrow('Теги — это список строк')
    expect(() => createStore().add({ text: 'раз', tags: [1] })).toThrow('Теги — это список строк')
  })
  it('фильтр tag совпадает с тегом целиком без учёта регистра', () => {
    const store = createStore()
    const work = store.add({ text: 'раз', tags: ['работа'] })
    store.add({ text: 'два', tags: ['работаем'] })
    store.add({ text: 'три' })
    expect(ids(selectNotes(store.list(), { tag: 'РАБОТА' }))).toEqual([work.id])
  })
})

describe('поиск', () => {
  const store = createStore()
  const milk = store.add({ text: 'Купить Молоко' })
  const call = store.add({ text: 'звонок', tags: ['Магазин'] })
  store.add({ text: 'прочее' })

  it('ищет подстроку в тексте без учёта регистра', () => {
    expect(ids(selectNotes(store.list(), { q: 'молоко' }))).toEqual([milk.id])
  })
  it('ищет подстроку в тегах без учёта регистра', () => {
    expect(ids(selectNotes(store.list(), { q: 'МАГ' }))).toEqual([call.id])
  })
  it('обрезает пробелы по краям запроса', () => {
    expect(ids(selectNotes(store.list(), { q: '  маг ' }))).toEqual([call.id])
  })
  it('ничего не найдено — пустой список', () => {
    expect(selectNotes(store.list(), { q: 'zzz' })).toEqual([])
  })
  it('запрос короче 2 символов после обрезки — ошибка', () => {
    for (const q of ['м', ' м ', '', '   ']) {
      expect(() => selectNotes(store.list(), { q })).toThrow('Запрос поиска короче 2 символов')
    }
  })
})

describe('сортировка', () => {
  afterEach(() => vi.useRealTimers())

  it('без параметров — новые сверху', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list()))).toEqual([c.id, a.id, b.id])
  })
  it('sort=created без order — новые сверху', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'created' }))).toEqual([c.id, a.id, b.id])
  })
  it('sort=created&order=desc — новые сверху', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'created', order: 'desc' }))).toEqual([c.id, a.id, b.id])
  })
  it('sort=created&order=asc — старые сверху', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'created', order: 'asc' }))).toEqual([b.id, a.id, c.id])
  })
  it('sort=updated без order — недавно изменённые сверху', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'updated' }))).toEqual([b.id, c.id, a.id])
  })
  it('sort=updated&order=desc — недавно изменённые сверху', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'updated', order: 'desc' }))).toEqual([b.id, c.id, a.id])
  })
  it('sort=updated&order=asc — давно изменённые сверху', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'updated', order: 'asc' }))).toEqual([a.id, c.id, b.id])
  })
  it('sort=text без order — по алфавиту без учёта регистра', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'text' }))).toEqual([a.id, b.id, c.id])
  })
  it('sort=text&order=asc — по алфавиту', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'text', order: 'asc' }))).toEqual([a.id, b.id, c.id])
  })
  it('sort=text&order=desc — против алфавита', () => {
    const { store, a, b, c } = seeded()
    expect(ids(selectNotes(store.list(), { sort: 'text', order: 'desc' }))).toEqual([c.id, b.id, a.id])
  })
  it('при равенстве ключа порядок по id: desc — по убыванию, asc — по возрастанию', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'))
    const store = createStore()
    const one = store.add({ text: 'то же' })
    const two = store.add({ text: 'то же' })
    expect(ids(selectNotes(store.list()))).toEqual([two.id, one.id])
    expect(ids(selectNotes(store.list(), { order: 'asc' }))).toEqual([one.id, two.id])
    expect(ids(selectNotes(store.list(), { sort: 'text' }))).toEqual([one.id, two.id])
  })
  it('неверная сортировка — ошибка', () => {
    expect(() => selectNotes([], { sort: 'priority' })).toThrow('Неизвестная сортировка: допустимо created, updated, text')
  })
  it('неверный порядок — ошибка', () => {
    expect(() => selectNotes([], { order: 'up' })).toThrow('Неизвестный порядок: допустимо asc, desc')
  })
})

describe('сочетание параметров', () => {
  it('archived, done, tag, q, sort и order применяются вместе', () => {
    const store = createStore()
    const add = (text, tags, { done = false, archived = true } = {}) => {
      const note = store.add({ text, tags })
      if (done) store.setDone(note.id, true)
      if (archived) store.archive(note.id)
      return note
    }
    const x = add('Отчёт за май', ['работа'])
    const y = add('годовой отчёт', ['Работа', 'дом'])
    add('отчёт сдан', ['работа'], { done: true })
    add('отчёт открытый', ['работа'], { archived: false })
    add('отчёт без тега', ['дом'])
    add('план', ['работа'])
    const query = { archived: 'true', done: 'false', tag: 'работа', q: 'отчёт', sort: 'text', order: 'desc' }
    expect(ids(selectNotes(store.list(), query))).toEqual([x.id, y.id])
  })
  it('прежний фильтр done сочетается с архивом, иные значения done не фильтруют', () => {
    const store = createStore()
    const a = store.add({ text: 'раз' })
    const b = store.add({ text: 'два' })
    store.setDone(a.id, true)
    expect(ids(selectNotes(store.list(), { done: 'true' }))).toEqual([a.id])
    expect(ids(selectNotes(store.list(), { done: 'false' }))).toEqual([b.id])
    expect(selectNotes(store.list(), { done: 'maybe' })).toHaveLength(2)
  })
})

describe('заметки старого вида', () => {
  it('недостающие поля получают значения по умолчанию', () => {
    const old = normalizeNote({ id: Date.UTC(2026, 0, 1), text: 'старая', priority: 'normal', done: false })
    expect(old).toMatchObject({ tags: [], archived: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' })
    expect(selectNotes([old, { id: 1, text: 'совсем старая' }], { q: 'стар' })).toHaveLength(2)
  })
})

describe('строки CSV', () => {
  it('заголовок id,text,priority,done,archived,updated_at и строка на заметку', () => {
    const store = createStore()
    const note = store.add({ text: 'раз', priority: 'high' })
    const archived = store.archive(note.id)
    expect(csvRows([archived])).toEqual([
      ['id', 'text', 'priority', 'done', 'archived', 'updated_at'],
      [note.id, 'раз', 'high', false, true, archived.updatedAt],
    ])
  })
})
