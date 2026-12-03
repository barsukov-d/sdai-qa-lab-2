// Правила заметок. Один модуль — и для сервера, и для тестов.
export const PRIORITIES = ['low', 'normal', 'high']
export const MAX_LENGTH = 200

export const MAX_TAGS = 5
export const MAX_TAG_LENGTH = 20

export class ValidationError extends Error {}

// Теги: обрезка пробелов, только буквы, цифры и дефис (1–20 знаков), нижний регистр,
// без повторов в порядке первого появления, не больше MAX_TAGS. Нет поля — пустой список.
export function normalizeTags(tags) {
  if (tags === undefined) return []
  if (!Array.isArray(tags)) throw new ValidationError('Теги передаются списком строк')
  const result = []
  for (const raw of tags) {
    if (typeof raw !== 'string') throw new ValidationError('Каждый тег должен быть строкой')
    const tag = raw.trim().toLowerCase()
    if (!new RegExp(`^[\\p{L}\\p{N}-]{1,${MAX_TAG_LENGTH}}$`, 'u').test(tag)) {
      throw new ValidationError(`Неверный тег «${raw.trim()}»: нужны только буквы, цифры и дефис, от 1 до ${MAX_TAG_LENGTH} знаков`)
    }
    if (!result.includes(tag)) result.push(tag)
  }
  if (result.length > MAX_TAGS) throw new ValidationError(`У заметки может быть не больше ${MAX_TAGS} тегов`)
  return result
}

// Строка поля «Теги» на странице: через запятую, пустые куски отбрасываются.
export function parseTagInput(value) {
  return String(value ?? '').split(',').map((t) => t.trim()).filter(Boolean)
}

// Заметки с тегом; пустой тег — без фильтра. Старые заметки без поля tags считаются без тегов.
export function filterByTag(notes, tag) {
  const wanted = String(tag ?? '').trim().toLowerCase()
  if (!wanted) return notes
  return notes.filter((n) => (n.tags ?? []).includes(wanted))
}

// Сводка тегов: [{ tag, count }] по убыванию count, при равном count — по алфавиту.
export function countTags(notes) {
  const counts = new Map()
  for (const n of notes) for (const tag of n.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1)
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
}

// Строки CSV-выгрузки: теги — через точку с запятой, без тегов — пустое поле.
export const CSV_HEADER = ['id', 'text', 'priority', 'done', 'tags']
export function csvRow(note) {
  return [note.id, note.text, note.priority, note.done, (note.tags ?? []).join(';')]
}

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
    add({ text, priority = 'normal', tags } = {}) {
      const value = String(text ?? '').trim().replace(/ {2,}/g, ' ')
      if (!value) throw new ValidationError('Текст заметки не может быть пустым')
      if (value.length > MAX_LENGTH) throw new ValidationError(`Текст длиннее ${MAX_LENGTH} знаков`)
      if (!PRIORITIES.includes(priority)) throw new ValidationError('Неизвестная важность')
      const tagList = normalizeTags(tags)
      const note = { id: ++seq, text: value, priority, done: false, tags: tagList, createdAt: new Date().toISOString() }
      items.set(note.id, note)
      return { ...note }
    },
    setDone(id, done) {
      const note = need(id)
      note.done = Boolean(done)
      return { ...note }
    },
    // Правка: меняются только переданные поля; теги проверяются до любых изменений.
    update(id, { done, tags } = {}) {
      const note = need(id)
      const tagList = tags === undefined ? undefined : normalizeTags(tags)
      if (done !== undefined) note.done = Boolean(done)
      if (tagList !== undefined) note.tags = tagList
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
