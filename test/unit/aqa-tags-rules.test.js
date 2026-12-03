import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { normalizeTags, filterByTag, countTags, csvRow, CSV_HEADER } from '../../src/notes.js'

const lastField = (row) => (Array.isArray(row) ? row[row.length - 1] : String(row).split(',').pop())

describe('правила тегов (unit)', () => {
  it('[AC-10] пять правил тегов покрыты автотестами', () => {
    // 1. нормализация
    expect(normalizeTags([' Работа ', 'работа', 'DEV-1'])).toEqual(['работа', 'dev-1'])
    // 2. проверка тега
    expect(() => normalizeTags(['a b'])).toThrow()
    expect(() => normalizeTags(['x_y'])).toThrow()
    expect(() => normalizeTags(['a'.repeat(21)])).toThrow()
    expect(() => normalizeTags(['a', 'b', 'c', 'd', 'e', 'f'])).toThrow()
    // 3. фильтр по тегу
    const notes = [
      { id: 1, text: 'n1', priority: 'normal', done: false, tags: ['work'] },
      { id: 2, text: 'n2', priority: 'normal', done: true, tags: ['work', 'home'] },
      { id: 3, text: 'n3', priority: 'normal', done: false, tags: [] },
    ]
    expect(filterByTag(notes, 'WORK').map((n) => n.id)).toEqual([1, 2])
    // 4. подсчёт тегов
    const counted = [['b', 'a'], ['a'], ['c'], ['b']].map((tags, i) => ({ id: i + 1, text: 't', priority: 'normal', done: false, tags }))
    expect(countTags(counted)).toEqual([{ tag: 'a', count: 2 }, { tag: 'b', count: 2 }, { tag: 'c', count: 1 }])
    // 5. CSV
    expect(CSV_HEADER).toEqual(['id', 'text', 'priority', 'done', 'tags'])
    expect(lastField(csvRow({ id: 1, text: 'x', priority: 'normal', done: false, tags: ['a', 'b'] }))).toBe('a;b')
    expect(lastField(csvRow({ id: 2, text: 'y', priority: 'normal', done: false, tags: [] }))).toBe('')
    // тесты есть в обоих каталогах
    expect(fs.readdirSync('test/unit').length).toBeGreaterThan(0)
    expect(fs.readdirSync('test/api').length).toBeGreaterThan(0)
  })
})
