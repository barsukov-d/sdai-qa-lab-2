import { describe, it, expect } from 'vitest'
import { sortByImportance } from './notes.js'

describe('sortByImportance', () => {
  it('упорядочивает high → normal → low, сохраняет порядок равных и не меняет вход', () => {
    const notes = [
      { id: 1, priority: 'low' },
      { id: 2, priority: 'high' },
      { id: 3, priority: 'normal' },
      { id: 4, priority: 'high' },
      { id: 5, priority: 'low' },
      { id: 6, priority: 'normal' },
    ]
    const before = [...notes]
    const sorted = sortByImportance(notes)
    expect(sorted.map((n) => n.id)).toEqual([2, 4, 3, 6, 1, 5])
    expect(sorted).not.toBe(notes)
    expect(notes.map((n) => n.id)).toEqual([1, 2, 3, 4, 5, 6])
    notes.forEach((note, i) => {
      expect(note).toBe(before[i])
      expect(note.priority).toBe(['low', 'high', 'normal', 'high', 'low', 'normal'][i])
    })
  })
  it('возвращает новый массив и для пустого входа', () => {
    const empty = []
    const sorted = sortByImportance(empty)
    expect(sorted).toEqual([])
    expect(sorted).not.toBe(empty)
  })
})
