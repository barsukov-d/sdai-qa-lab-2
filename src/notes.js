// Правила заметок. Один модуль — и для сервера, и для тестов.
export const PRIORITIES = ['low', 'normal', 'high']
export const MAX_LENGTH = 200
export const SORTS = ['created', 'updated', 'text']
export const ORDERS = ['asc', 'desc']
export const MIN_QUERY = 2

export class ValidationError extends Error {}
// Действие над архивной заметкой: сервер отвечает на неё 409.
export class ArchivedError extends Error {
  constructor() { super('Заметка в архиве: сначала верните её из архива') }
}

// Заголовок вкладки браузера: страница берёт его отсюда.
export function pageTitle() {
  return 'Мои заметки — полигон'
}

// Теги: каждый обрезается, пустые выбрасываются, повторы без учёта регистра убираются.
export function normalizeTags(tags = []) {
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== 'string')) throw new ValidationError('Теги — это список строк')
  const seen = new Set()
  const result = []
  for (const tag of tags.map((t) => t.trim())) {
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    result.push(tag)
  }
  return result
}

// Заметка старого вида (сохранённая браузером до архива и сортировки) получает поля по умолчанию.
export function normalizeNote(note) {
  const fallback = new Date(Number.isFinite(note.id) ? note.id : 0).toISOString()
  const createdAt = note.createdAt ?? fallback
  return {
    ...note,
    done: Boolean(note.done),
    tags: Array.isArray(note.tags) ? note.tags : [],
    archived: note.archived === true,
    createdAt,
    updatedAt: note.updatedAt ?? createdAt,
  }
}

// Выборка списка: фильтр архива, сделанных, тега, поиск и сортировка — всё вместе.
// params — значения параметров запроса (строки; отсутствующий — undefined или null).
export function selectNotes(notes, params = {}) {
  const { archived = null, done = null, tag = null, q = null, sort = null, order = null } = params
  if (archived != null && archived !== 'true' && archived !== 'false') throw new ValidationError('Параметр archived: допустимо true или false')
  const query = q == null ? null : String(q).trim().toLowerCase()
  if (query != null && query.length < MIN_QUERY) throw new ValidationError(`Запрос поиска короче ${MIN_QUERY} символов`)
  if (sort != null && !SORTS.includes(sort)) throw new ValidationError('Неизвестная сортировка: допустимо created, updated, text')
  if (order != null && !ORDERS.includes(order)) throw new ValidationError('Неизвестный порядок: допустимо asc, desc')

  const key = sort ?? 'created'
  const dir = (order ?? (key === 'text' ? 'asc' : 'desc')) === 'asc' ? 1 : -1
  const wantArchived = archived === 'true'
  const wantTag = tag ? String(tag).toLowerCase() : null
  const compare = {
    created: (a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0),
    updated: (a, b) => (a.updatedAt < b.updatedAt ? -1 : a.updatedAt > b.updatedAt ? 1 : 0),
    text: (a, b) => a.text.toLowerCase().localeCompare(b.text.toLowerCase(), 'ru'),
  }[key]

  return notes
    .map(normalizeNote)
    .filter((n) => n.archived === wantArchived)
    .filter((n) => (done === 'true' ? n.done : done === 'false' ? !n.done : true))
    .filter((n) => !wantTag || n.tags.some((t) => t.toLowerCase() === wantTag))
    .filter((n) => !query || n.text.toLowerCase().includes(query) || n.tags.some((t) => t.toLowerCase().includes(query)))
    .sort((a, b) => dir * (compare(a, b) || a.id - b.id))
}

// Строки выгрузки CSV: заголовок и по строке на заметку.
export const CSV_HEADER = ['id', 'text', 'priority', 'done', 'archived', 'updated_at']
export function csvRows(notes) {
  return [CSV_HEADER, ...notes.map((n) => [n.id, n.text, n.priority, n.done, n.archived, n.updatedAt])]
}

export function createStore() {
  let seq = 0
  const items = new Map()
  const copy = (note) => ({ ...note, tags: [...note.tags] })
  const need = (id) => {
    const note = items.get(Number(id))
    if (!note) throw new ValidationError('Заметка не найдена')
    return note
  }
  const active = (id) => {
    const note = need(id)
    if (note.archived) throw new ArchivedError()
    return note
  }
  const setArchived = (id, archived) => {
    const note = need(id)
    if (note.archived !== archived) {
      note.archived = archived
      note.updatedAt = new Date().toISOString()
    }
    return copy(note)
  }
  return {
    list: () => [...items.values()].map(copy),
    get: (id) => copy(need(id)),
    add({ text, priority = 'normal', tags } = {}) {
      const value = String(text ?? '').trim().replace(/ {2,}/g, ' ')
      if (!value) throw new ValidationError('Текст заметки не может быть пустым')
      if (value.length > MAX_LENGTH) throw new ValidationError(`Текст длиннее ${MAX_LENGTH} знаков`)
      if (!PRIORITIES.includes(priority)) throw new ValidationError('Неизвестная важность')
      const now = new Date().toISOString()
      const note = { id: ++seq, text: value, priority, done: false, tags: normalizeTags(tags), archived: false, createdAt: now, updatedAt: now }
      items.set(note.id, note)
      return copy(note)
    },
    setDone(id, done) {
      const note = active(id)
      if (note.done !== Boolean(done)) {
        note.done = Boolean(done)
        note.updatedAt = new Date().toISOString()
      }
      return copy(note)
    },
    archive: (id) => setArchived(id, true),
    unarchive: (id) => setArchived(id, false),
    remove(id) {
      active(id)
      items.delete(Number(id))
    },
    stats() {
      const all = [...items.values()]
      return { total: all.length, done: all.filter((n) => n.done).length, open: all.filter((n) => !n.done).length }
    },
  }
}
