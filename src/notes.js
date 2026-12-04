// Правила заметок. Один модуль — и для сервера, и для тестов.
export const PRIORITIES = ['low', 'normal', 'high']
export const MAX_LENGTH = 200
export const COLORS = ['yellow', 'green', 'blue', 'pink', 'none']
export const MAX_PINNED = 5
const DAY_MS = 24 * 60 * 60 * 1000

export class ValidationError extends Error {}
// Отказ из-за лимита закреплённых: сервер отвечает на него 409.
export class LimitError extends ValidationError {}

// Заголовок вкладки браузера: страница берёт его отсюда.
export function pageTitle() {
  return 'Мои заметки — полигон'
}

export function checkColor(color) {
  if (!COLORS.includes(color)) throw new ValidationError('Неизвестный цвет')
  return color
}

// Напоминание: дата и время в ISO; без смещения считается временем UTC. null — напоминания нет.
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/
export function parseReminder(value, now = new Date()) {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string' || !ISO.test(value)) throw new ValidationError('Неверная дата напоминания')
  const time = Date.parse(/(Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + 'Z')
  const [y, m, d] = value.slice(0, 10).split('-').map(Number)
  if (Number.isNaN(time) || new Date(Date.UTC(y, m - 1, d)).getUTCDate() !== d) throw new ValidationError('Неверная дата напоминания')
  if (time < now.getTime()) throw new ValidationError('Напоминание не может быть в прошлом')
  return new Date(time).toISOString()
}

// «Сегодня» — текущие сутки UTC: [00:00:00.000; 00:00:00.000 следующих суток).
export function isToday(remindAt, now = new Date()) {
  if (!remindAt) return false
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const time = Date.parse(remindAt)
  return time >= start && time < start + DAY_MS
}

// Фильтры списка: done и pinned — 'true'/'false' (иное игнорируется), color — из набора, иначе отказ.
export function filterNotes(notes, { done = null, color = null, pinned = null } = {}) {
  if (color !== null) checkColor(color)
  return notes.filter((n) =>
    (done !== 'true' || n.done === true) && (done !== 'false' || n.done === false) &&
    (pinned !== 'true' || n.pinned === true) && (pinned !== 'false' || n.pinned === false) &&
    (color === null || n.color === color))
}

// Закреплённые — первыми; внутри групп порядок прежний (сортировка устойчивая).
export function pinnedFirst(notes) {
  return [...notes].sort((a, b) => Number(b.pinned) - Number(a.pinned))
}

// Колонки CSV-выгрузки: новые — после прежних; пустое напоминание — пустая ячейка.
export const CSV_COLUMNS = ['id', 'text', 'priority', 'done', 'pinned', 'color', 'remind_at']
export function csvRow(n) {
  return [n.id, n.text, n.priority, n.done, n.pinned, n.color, n.remind_at ?? '']
}

export function createStore({ now = () => new Date() } = {}) {
  let seq = 0
  const items = new Map()
  const need = (id) => {
    const note = items.get(Number(id))
    if (!note) throw new ValidationError('Заметка не найдена')
    return note
  }
  return {
    list: (query) => pinnedFirst(filterNotes([...items.values()], query)).map((n) => ({ ...n })),
    // Заметки с напоминанием на сегодня: по возрастанию remind_at, закреплённые первыми.
    today(query) {
      const found = filterNotes([...items.values()], query).filter((n) => isToday(n.remind_at, now()))
      return pinnedFirst(found.sort((a, b) => Date.parse(a.remind_at) - Date.parse(b.remind_at))).map((n) => ({ ...n }))
    },
    get: (id) => ({ ...need(id) }),
    add({ text, priority = 'normal', color = 'none', remind_at = null } = {}) {
      const value = String(text ?? '').trim().replace(/ {2,}/g, ' ')
      if (!value) throw new ValidationError('Текст заметки не может быть пустым')
      if (value.length > MAX_LENGTH) throw new ValidationError(`Текст длиннее ${MAX_LENGTH} знаков`)
      if (!PRIORITIES.includes(priority)) throw new ValidationError('Неизвестная важность')
      checkColor(color)
      const reminder = parseReminder(remind_at, now())
      const note = { id: ++seq, text: value, priority, done: false, pinned: false, color, remind_at: reminder, createdAt: new Date().toISOString() }
      items.set(note.id, note)
      return { ...note }
    },
    setDone(id, done) {
      const note = need(id)
      note.done = Boolean(done)
      return { ...note }
    },
    // Меняет только переданные поля; при любой ошибке заметка остаётся прежней.
    update(id, patch) {
      const note = need(id)
      if (typeof patch !== 'object' || patch === null) patch = {}
      const next = {}
      if ('done' in patch) next.done = Boolean(patch.done)
      if ('color' in patch) next.color = checkColor(patch.color)
      if ('remind_at' in patch) next.remind_at = parseReminder(patch.remind_at, now())
      Object.assign(note, next)
      return { ...note }
    },
    pin(id) {
      const note = need(id)
      if (note.pinned) return { ...note }
      const pinned = [...items.values()].filter((n) => n.pinned).length
      if (pinned >= MAX_PINNED) throw new LimitError(`Закрепить можно не больше ${MAX_PINNED} заметок`)
      note.pinned = true
      return { ...note }
    },
    unpin(id) {
      const note = need(id)
      note.pinned = false
      return { ...note }
    },
    clearReminder(id) {
      const note = need(id)
      note.remind_at = null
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
