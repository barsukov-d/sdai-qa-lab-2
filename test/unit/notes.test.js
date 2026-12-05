import { describe, it, expect } from 'vitest'
import { createStore, pageTitle, ValidationError } from '../../src/notes.js'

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
  it('[AC-1] сохраняет заметку с пустым текстом и возвращает её', () => {
    const store = createStore()
    const note = store.add({ text: '' })
    expect(note.text).toBe('')
    expect(store.list()).toContainEqual(expect.objectContaining({ id: note.id, text: '' }))
  })
  it('[AC-2] пустой текст по-прежнему бросает ValidationError', () => {
    const add = () => createStore().add({ text: '' })
    expect(add).toThrow(ValidationError)
    expect(add).toThrow('Текст заметки не может быть пустым')
  })
})
