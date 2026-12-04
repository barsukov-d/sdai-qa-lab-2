// Страница работает в двух режимах. Есть сервер (/api/health отвечает) — заметки
// хранит он. Сервера нет (страница выложена как статика) — заметки хранит браузер.
import { pageTitle } from './notes.js'

const LABEL = { low: 'низкая', normal: 'обычная', high: 'высокая' }
const COLOR_LABEL = { yellow: 'жёлтый', green: 'зелёный', blue: 'синий', pink: 'розовый', none: 'без цвета' }
const KEY = 'qa-lab-notes'
document.title = pageTitle()

// Запрос к API с разбором ошибки: при отказе бросает текст ошибки от сервера.
const send = async (method, url, data) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) })
  const res = await r.json()
  if (!r.ok) throw new Error(res.error)
  return res
}
const server = {
  name: 'сервер',
  // Закрепление, цвет и напоминания есть только у сервера.
  extras: true,
  async list(color) { return (await fetch(color ? `/api/notes?color=${encodeURIComponent(color)}` : '/api/notes')).json() },
  async today() { return (await fetch('/api/notes/today')).json() },
  pin: (id) => send('POST', `/api/notes/${id}/pin`),
  unpin: (id) => send('POST', `/api/notes/${id}/unpin`),
  update: (id, patch) => send('PATCH', `/api/notes/${id}`, patch),
  clearReminder: (id) => send('DELETE', `/api/notes/${id}/reminder`),
  async add(note) {
    const r = await fetch('/api/notes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(note) })
    const data = await r.json()
    if (!r.ok) throw new Error(data.error)
    return data
  },
  async setDone(id, done) { await fetch(`/api/notes/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ done }) }) },
  async remove(id) { await fetch(`/api/notes/${id}`, { method: 'DELETE' }) },
}
const read = () => JSON.parse(localStorage.getItem(KEY) ?? '[]')
const write = (notes) => localStorage.setItem(KEY, JSON.stringify(notes))
const browser = {
  name: 'браузер',
  async list() { return read() },
  async add({ text, priority }) {
    const value = text.trim()
    if (!value) throw new Error('Текст заметки не может быть пустым')
    if (value.length > 200) throw new Error('Текст длиннее 200 знаков')
    const notes = read()
    const note = { id: Date.now(), text: value, priority, done: false }
    write([...notes, note])
    return note
  },
  async setDone(id, done) { write(read().map((n) => (n.id === id ? { ...n, done } : n))) },
  async remove(id) { write(read().filter((n) => n.id !== id)) },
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
const colorFilter = document.getElementById('color-filter')
colorFilter.addEventListener('change', () => render())

// Действие над заметкой: ошибку сервера показываем под формой, список перерисовываем в любом случае.
const act = async (fn) => {
  try {
    await fn()
    error.textContent = ''
  } catch (err) {
    error.textContent = err.message
  }
  render()
}
const pad = (v) => String(v).padStart(2, '0')
// ISO из API → значение поля datetime-local (местное время браузера).
const toLocal = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function extras(store, n, li) {
  li.classList.add(`color-${n.color}`)
  li.dataset.color = n.color
  const nodes = []
  if (n.pinned) {
    const icon = Object.assign(document.createElement('span'), { className: 'pin-icon', textContent: '📌', title: 'Закреплена' })
    icon.setAttribute('aria-label', 'Закреплена')
    nodes.push(icon)
  }
  const pin = Object.assign(document.createElement('button'), { type: 'button', className: 'pin', textContent: n.pinned ? 'Открепить' : 'Закрепить' })
  pin.setAttribute('aria-label', `${pin.textContent}: ${n.text}`)
  pin.addEventListener('click', () => act(() => (n.pinned ? store.unpin(n.id) : store.pin(n.id))))
  const color = document.createElement('select')
  color.className = 'color'
  color.setAttribute('aria-label', `Цвет: ${n.text}`)
  for (const [value, label] of Object.entries(COLOR_LABEL)) color.append(new Option(label, value, false, value === n.color))
  color.addEventListener('change', () => act(() => store.update(n.id, { color: color.value })))
  const remind = Object.assign(document.createElement('input'), { type: 'datetime-local', className: 'remind', value: toLocal(n.remind_at) })
  remind.setAttribute('aria-label', `Напоминание: ${n.text}`)
  remind.addEventListener('change', () => act(() => (remind.value
    ? store.update(n.id, { remind_at: new Date(remind.value).toISOString() })
    : store.clearReminder(n.id))))
  nodes.push(pin, color, remind)
  if (n.remind_at) {
    const clear = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Снять напоминание' })
    clear.setAttribute('aria-label', `Снять напоминание: ${n.text}`)
    clear.addEventListener('click', () => act(() => store.clearReminder(n.id)))
    nodes.push(clear)
  }
  return nodes
}

async function renderToday(store) {
  const items = await store.today()
  const today = document.getElementById('today-list')
  today.innerHTML = ''
  document.getElementById('today-empty').hidden = items.length > 0
  for (const n of items) {
    const li = document.createElement('li')
    if (n.pinned) li.className = 'pinned'
    const time = new Date(n.remind_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    li.append(Object.assign(document.createElement('span'), { className: 'text', textContent: n.text }), Object.assign(document.createElement('span'), { className: 'time', textContent: time }))
    today.append(li)
  }
}

async function render() {
  const store = await ready
  const notes = await store.list()
  // Фильтр по цвету спрашивает сервер; счётчики считаются по всем заметкам.
  const shown = store.extras && colorFilter.value ? await store.list(colorFilter.value) : notes
  document.getElementById('today').hidden = !store.extras
  document.getElementById('filters').hidden = !store.extras
  if (store.extras) await renderToday(store)
  list.innerHTML = ''
  document.getElementById('empty').hidden = notes.length > 0
  const done = notes.filter((n) => n.done).length
  document.getElementById('stats').textContent = notes.length ? `Всего: ${notes.length}, сделано: ${done}` : ''
  document.getElementById('remaining').textContent = `Осталось: ${notes.filter((n) => n.done !== true).length}`
  for (const n of shown) {
    const li = document.createElement('li')
    if (n.done) li.className = 'done'
    if (n.pinned) li.classList.add('pinned')
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: n.done })
    box.setAttribute('aria-label', `Сделано: ${n.text}`)
    box.addEventListener('change', async () => { await store.setDone(n.id, box.checked); render() })
    const text = Object.assign(document.createElement('span'), { className: 'text', textContent: n.text })
    const badge = Object.assign(document.createElement('span'), { className: `badge ${n.priority}`, textContent: LABEL[n.priority] ?? n.priority })
    const del = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Удалить' })
    del.setAttribute('aria-label', `Удалить: ${n.text}`)
    del.addEventListener('click', async () => { await store.remove(n.id); render() })
    li.append(box, text, badge, ...(store.extras ? extras(store, n, li) : []), del)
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
render()
