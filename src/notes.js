// Правила заметок. Один модуль — и для сервера, и для тестов.
export const PRIORITIES = ['low', 'normal', 'high']
export const MAX_LENGTH = 200

export const MAX_LABELS = 5
export const LABEL_MAX_LENGTH = 20
export const DUE_ERROR = 'Срок — дата в формате YYYY-MM-DD'

export class ValidationError extends Error {}

// Срок: строка YYYY-MM-DD, и такая календарная дата существует (2026-02-30 — нет).
export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

export function checkLabels(labels) {
  if (!Array.isArray(labels) || labels.some((l) => typeof l !== 'string')) throw new ValidationError('Метки — массив строк')
  if (labels.length > MAX_LABELS) throw new ValidationError(`Не больше ${MAX_LABELS} меток`)
  if (labels.some((l) => l.length < 1 || l.length > LABEL_MAX_LENGTH)) throw new ValidationError(`Метка — от 1 до ${LABEL_MAX_LENGTH} знаков`)
  if (new Set(labels).size !== labels.length) throw new ValidationError('Метки не должны повторяться')
  return [...labels]
}

export function checkDue(due) {
  if (!isDate(due)) throw new ValidationError(DUE_ERROR)
  return due
}

// «Сегодня» — текущая дата сервера в UTC.
export const today = () => new Date().toISOString().slice(0, 10)

// Заголовок вкладки браузера: страница берёт его отсюда.
export function pageTitle() {
  return 'Мои заметки — полигон'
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
    add({ text, priority = 'normal', labels = [], due = null } = {}) {
      const value = String(text ?? '').trim().replace(/ {2,}/g, ' ')
      if (!value) throw new ValidationError('Текст заметки не может быть пустым')
      if (value.length > MAX_LENGTH) throw new ValidationError(`Текст длиннее ${MAX_LENGTH} знаков`)
      if (!PRIORITIES.includes(priority)) throw new ValidationError('Неизвестная важность')
      const checkedLabels = checkLabels(labels)
      const checkedDue = due === null ? null : checkDue(due)
      const note = { id: ++seq, text: value, priority, done: false, labels: checkedLabels, due: checkedDue, createdAt: new Date().toISOString() }
      items.set(note.id, note)
      return { ...note }
    },
    setDone(id, done) {
      const note = need(id)
      note.done = Boolean(done)
      return { ...note }
    },
    setDue(id, due) {
      const note = need(id)
      note.due = checkDue(due)
      return { ...note }
    },
    clearDue(id) {
      const note = need(id)
      note.due = null
      return { ...note }
    },
    remove(id) {
      need(id)
      items.delete(Number(id))
    },
    stats() {
      const all = [...items.values()]
      const now = today()
      return {
        total: all.length,
        done: all.filter((n) => n.done).length,
        withDue: all.filter((n) => n.due !== null).length,
        overdue: all.filter((n) => !n.done && n.due !== null && n.due < now).length,
        labels: new Set(all.flatMap((n) => n.labels)).size,
      }
    },
    // Метки с числом заметок: по убыванию числа, при равенстве — по алфавиту.
    labels() {
      const counts = new Map()
      for (const n of items.values()) for (const l of n.labels) counts.set(l, (counts.get(l) ?? 0) + 1)
      return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    },
  }
}
