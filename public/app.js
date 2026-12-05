// Страница работает в двух режимах. Есть сервер (/api/health отвечает) — заметки
// хранит он. Сервера нет (страница выложена как статика) — заметки хранит браузер.
import { pageTitle, selectNotes, normalizeNote, MIN_QUERY } from './notes.js'

const LABEL = { low: 'низкая', normal: 'обычная', high: 'высокая' }
const KEY = 'qa-lab-notes'
const SORT_KEY = 'qa-lab-sort'
const SEARCH_DELAY = 300
document.title = pageTitle()

const call = async (url, init) => {
  const r = await fetch(url, init)
  const data = r.status === 204 ? undefined : await r.json()
  if (!r.ok) throw new Error(data.error)
  return data
}
const send = (method, body) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const server = {
  name: 'сервер',
  async list(params) { return call(`/api/notes?${new URLSearchParams(params)}`) },
  async add(note) { return call('/api/notes', send('POST', note)) },
  async setDone(id, done) { await call(`/api/notes/${id}`, send('PATCH', { done })) },
  async remove(id) { await call(`/api/notes/${id}`, { method: 'DELETE' }) },
  async archive(id) { await call(`/api/notes/${id}/archive`, { method: 'POST' }) },
  async unarchive(id) { await call(`/api/notes/${id}/unarchive`, { method: 'POST' }) },
}
// Заметки, сохранённые до архива и сортировки, дополняются полями по умолчанию.
const read = () => JSON.parse(localStorage.getItem(KEY) ?? '[]').map(normalizeNote)
const write = (notes) => localStorage.setItem(KEY, JSON.stringify(notes))
const update = (id, change) => {
  const updatedAt = new Date().toISOString()
  write(read().map((n) => (n.id === id ? { ...n, ...change, updatedAt } : n)))
}
const browser = {
  name: 'браузер',
  async list(params) { return selectNotes(read(), params) },
  async add({ text, priority }) {
    const value = text.trim()
    if (!value) throw new Error('Текст заметки не может быть пустым')
    if (value.length > 200) throw new Error('Текст длиннее 200 знаков')
    const notes = read()
    const now = new Date()
    const note = { id: now.getTime(), text: value, priority, done: false, tags: [], archived: false, createdAt: now.toISOString(), updatedAt: now.toISOString() }
    write([...notes, note])
    return note
  },
  async setDone(id, done) { update(id, { done }) },
  async remove(id) { write(read().filter((n) => n.id !== id)) },
  async archive(id) { update(id, { archived: true }) },
  async unarchive(id) { update(id, { archived: false }) },
}

// Режим выясняется один раз; форма начинает слушать сразу и дожидается ответа сама —
// иначе нажатие «Добавить» до конца проверки перезагрузило бы страницу.
const ready = fetch('/api/health')
  .then((r) => r.ok && r.headers.get('content-type')?.includes('json'))
  .catch(() => false)
  .then((hasServer) => {
    const chosen = hasServer ? server : browser
    document.getElementById('mode').textContent = `Хранение: ${chosen.name}`
    return chosen
  })

const list = document.getElementById('list')
const error = document.getElementById('error')
const search = document.getElementById('search')
const sort = document.getElementById('sort')
const showArchive = document.getElementById('show-archive')
if ([...sort.options].some((o) => o.value === localStorage.getItem(SORT_KEY))) sort.value = localStorage.getItem(SORT_KEY)

// Параметры списка с элементов управления; запрос короче MIN_QUERY знаков не ищет.
function params() {
  const [key, order] = sort.value.split('-')
  const result = { archived: String(showArchive.checked), sort: key, order }
  const q = search.value.trim()
  if (q.length >= MIN_QUERY) result.q = q
  return result
}

const act = (fn) => async () => {
  try {
    await fn()
    error.textContent = ''
  } catch (err) {
    error.textContent = err.message
  }
  render()
}

// Ответ, пришедший после более нового запроса, не перерисовывает список.
let latest = 0
async function render() {
  const turn = ++latest
  const store = await ready
  const query = params()
  const notes = await store.list(query)
  if (turn !== latest) return
  list.innerHTML = ''
  document.getElementById('empty').hidden = notes.length > 0 || 'q' in query
  document.getElementById('not-found').hidden = notes.length > 0 || !('q' in query)
  const done = notes.filter((n) => n.done).length
  document.getElementById('stats').textContent = notes.length ? `Всего: ${notes.length}, сделано: ${done}` : ''
  document.getElementById('total').textContent = `Всего заметок: ${notes.length}`
  document.getElementById('remaining').textContent = `Осталось: ${notes.filter((n) => n.done !== true).length}`
  for (const n of notes) {
    const li = document.createElement('li')
    if (n.done) li.className = 'done'
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: n.done, disabled: n.archived })
    box.setAttribute('aria-label', `Сделано: ${n.text}`)
    box.addEventListener('change', act(() => store.setDone(n.id, box.checked)))
    const text = Object.assign(document.createElement('span'), { className: 'text', textContent: n.text })
    const badge = Object.assign(document.createElement('span'), { className: `badge ${n.priority}`, textContent: LABEL[n.priority] ?? n.priority })
    const button = (label, fn) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label })
      b.setAttribute('aria-label', `${label}: ${n.text}`)
      b.addEventListener('click', act(fn))
      return b
    }
    // Архивную заметку нельзя менять и удалять — только вернуть.
    if (n.archived) li.append(box, text, badge, button('Вернуть', () => store.unarchive(n.id)))
    else li.append(box, text, badge, button('В архив', () => store.archive(n.id)), button('Удалить', () => store.remove(n.id)))
    list.append(li)
  }
}

document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const input = document.getElementById('text')
  try {
    const store = await ready
    await store.add({ text: input.value, priority: document.getElementById('priority').value })
    error.textContent = ''
    input.value = ''
    render()
  } catch (err) {
    error.textContent = err.message
  }
})

// Поиск срабатывает через SEARCH_DELAY мс после последнего ввода, а не на каждое нажатие.
let timer
search.addEventListener('input', () => {
  clearTimeout(timer)
  timer = setTimeout(render, SEARCH_DELAY)
})
sort.addEventListener('change', () => {
  localStorage.setItem(SORT_KEY, sort.value)
  render()
})
showArchive.addEventListener('change', render)
render()
