// Правила заметок. Один модуль — и для сервера, и для тестов.
export const PRIORITIES = ['low', 'normal', 'high']
export const MAX_LENGTH = 200

export class ValidationError extends Error {}

// Заголовок вкладки браузера: страница берёт его отсюда.
export function pageTitle() {
  return 'Мои заметки — полигон'
}

// Новый массив заметок по убыванию важности: high → normal → low.
// Равные по важности остаются в исходном порядке; вход не меняется.
export function sortByImportance(notes) {
  const rank = (note) => PRIORITIES.indexOf(note.priority)
  return [...notes].sort((a, b) => rank(b) - rank(a))
}

export function createStore() {
  let seq = 0
  const items = new Map()
  const need = (id) => {
    const note = items.get(Number(id))
    if (!note) throw new ValidationError('Заметка не найдена')
    return note
  }
  return {
    list: () => [...items.values()],
    get: (id) => ({ ...need(id) }),
    add({ text, priority = 'normal' } = {}) {
      const value = String(text ?? '').trim()
      if (!value) throw new ValidationError('Текст заметки не может быть пустым')
      if (value.length > MAX_LENGTH) throw new ValidationError(`Текст длиннее ${MAX_LENGTH} знаков`)
      if (!PRIORITIES.includes(priority)) throw new ValidationError('Неизвестная важность')
      const note = { id: ++seq, text: value, priority, done: false, createdAt: new Date().toISOString() }
      items.set(note.id, note)
      return { ...note }
    },
    setDone(id, done) {
      const note = need(id)
      note.done = Boolean(done)
      return { ...note }
    },
    remove(id) {
      need(id)
      items.delete(Number(id))
    },
    stats() {
      const all = [...items.values()]
      return { total: all.length, done: all.filter((n) => n.done).length, open: all.filter((n) => !n.done).length }
    },
  }
}
