import { describe, it, expect } from 'vitest'
import { createStore, normalizeTags, parseTagInput, filterByTag, countTags, csvRow, CSV_HEADER } from '../../src/notes.js'

describe('проверка тега', () => {
  it('принимает буквы (включая кириллицу), цифры и дефис', () => {
    expect(normalizeTags(['работа', 'dev-1', 'Q3'])).toEqual(['работа', 'dev-1', 'q3'])
  })
  it.each([['a b'], ['x_y'], [''], ['   '], ['a'.repeat(21)], ['тег!']])('отклоняет «%s» и называет его в ошибке', (tag) => {
    expect(() => normalizeTags([tag])).toThrow(`«${tag.trim()}»`)
  })
  it('принимает тег ровно из 20 знаков', () => {
    expect(normalizeTags(['я'.repeat(20)])).toEqual(['я'.repeat(20)])
  })
  it('больше 5 разных тегов — ошибка с числом 5', () => {
    expect(() => normalizeTags(['a', 'b', 'c', 'd', 'e', 'f'])).toThrow('5')
  })
  it('лимит считается после удаления повторов', () => {
    expect(normalizeTags(['a', 'b', 'c', 'd', 'e', 'A', 'e'])).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
  it('не массив или не строка — ошибка', () => {
    expect(() => normalizeTags('abc')).toThrow('списком')
    expect(() => normalizeTags(null)).toThrow('списком')
    expect(() => normalizeTags([1])).toThrow('строкой')
  })
})

describe('нормализация тегов', () => {
  it('обрезает пробелы, приводит к нижнему регистру, убирает повторы в порядке первого появления', () => {
    expect(normalizeTags([' Работа ', 'работа', 'DEV-1'])).toEqual(['работа', 'dev-1'])
  })
  it('нет поля — пустой список', () => {
    expect(normalizeTags(undefined)).toEqual([])
  })
  it('поле страницы разбирается через запятую, пустые куски отбрасываются', () => {
    expect(parseTagInput('Работа, дом,')).toEqual(['Работа', 'дом'])
    expect(parseTagInput('')).toEqual([])
  })
  it('хранилище сохраняет нормализованные теги, без тегов — []', () => {
    const store = createStore()
    expect(store.add({ text: 'а', tags: ['B', 'b'] }).tags).toEqual(['b'])
    expect(store.add({ text: 'б' }).tags).toEqual([])
  })
  it('неверный тег — заметка не создаётся', () => {
    const store = createStore()
    expect(() => store.add({ text: 'а', tags: ['a b'] })).toThrow('a b')
    expect(store.list()).toEqual([])
  })
  it('правка меняет только переданные поля и при ошибке ничего не трогает', () => {
    const store = createStore()
    const note = store.add({ text: 'а', tags: ['old'] })
    store.update(note.id, { done: true })
    expect(store.update(note.id, { tags: ['New', 'new', 'x'] })).toMatchObject({ done: true, tags: ['new', 'x'] })
    expect(store.update(note.id, { done: false }).tags).toEqual(['new', 'x'])
    expect(() => store.update(note.id, { done: true, tags: ['плохой тег'] })).toThrow('плохой тег')
    expect(store.get(note.id)).toMatchObject({ done: false, tags: ['new', 'x'] })
  })
})

describe('фильтр по тегу', () => {
  const notes = [{ id: 1, tags: ['work'] }, { id: 2, tags: ['work', 'home'] }, { id: 3, tags: [] }, { id: 4 }]
  it('оставляет только заметки с тегом, сравнивает с нормализованным значением', () => {
    expect(filterByTag(notes, 'work').map((n) => n.id)).toEqual([1, 2])
    expect(filterByTag(notes, ' WORK ').map((n) => n.id)).toEqual([1, 2])
  })
  it('нет совпадений — пустой список; пустой тег — все заметки', () => {
    expect(filterByTag(notes, 'nope')).toEqual([])
    expect(filterByTag(notes, '')).toEqual(notes)
    expect(filterByTag(notes, null)).toEqual(notes)
  })
})

describe('подсчёт тегов', () => {
  it('по убыванию числа, при равенстве — по алфавиту', () => {
    const notes = [{ tags: ['b', 'a'] }, { tags: ['a'] }, { tags: ['c'] }, { tags: ['b'] }]
    expect(countTags(notes)).toEqual([{ tag: 'a', count: 2 }, { tag: 'b', count: 2 }, { tag: 'c', count: 1 }])
  })
  it('нет тегов — пустой список; заметки без поля tags не мешают', () => {
    expect(countTags([])).toEqual([])
    expect(countTags([{ id: 1 }, { tags: [] }])).toEqual([])
  })
})

describe('колонка CSV', () => {
  it('tags — последняя после done', () => {
    expect(CSV_HEADER).toEqual(['id', 'text', 'priority', 'done', 'tags'])
  })
  it('теги через точку с запятой, без тегов — пустое поле', () => {
    expect(csvRow({ id: 1, text: 't', priority: 'normal', done: false, tags: ['a', 'b'] })).toEqual([1, 't', 'normal', false, 'a;b'])
    expect(csvRow({ id: 2, text: 't', priority: 'low', done: true, tags: [] }).at(-1)).toBe('')
    expect(csvRow({ id: 3, text: 't', priority: 'low', done: true }).at(-1)).toBe('')
  })
})
