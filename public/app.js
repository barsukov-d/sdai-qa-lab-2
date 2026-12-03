// Страница работает в двух режимах. Есть сервер (/api/health отвечает) — заметки
// хранит он. Сервера нет (страница выложена как статика) — заметки хранит браузер.
import { pageTitle, normalizeTags, parseTagInput, filterByTag } from './notes.js'

const LABEL = { low: 'низкая', normal: 'обычная', high: 'высокая' }
const KEY = 'qa-lab-notes'
document.title = pageTitle()

const server = {
  name: 'сервер',
  async list() { return (await fetch('/api/notes')).json() },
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
  async add({ text, priority, tags }) {
    const value = text.trim()
    if (!value) throw new Error('Текст заметки не может быть пустым')
    if (value.length > 200) throw new Error('Текст длиннее 200 знаков')
    const tagList = normalizeTags(tags)
    const notes = read()
    const note = { id: Date.now(), text: value, priority, done: false, tags: tagList }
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
// Активный фильтр по тегу: '' — показываются все заметки.
let activeTag = ''
document.getElementById('reset-filter').addEventListener('click', () => { activeTag = ''; render() })

async function render() {
  const store = await ready
  const notes = await store.list()
  list.innerHTML = ''
  document.getElementById('empty').hidden = notes.length > 0
  const done = notes.filter((n) => n.done).length
  document.getElementById('stats').textContent = notes.length ? `Всего: ${notes.length}, сделано: ${done}` : ''
  document.getElementById('remaining').textContent = `Осталось: ${notes.filter((n) => n.done !== true).length}`
  document.getElementById('filter').hidden = !activeTag
  document.getElementById('filter-tag').textContent = activeTag ? `Тег: ${activeTag}` : ''
  for (const n of filterByTag(notes, activeTag)) {
    const li = document.createElement('li')
    if (n.done) li.className = 'done'
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: n.done })
    box.setAttribute('aria-label', `Сделано: ${n.text}`)
    box.addEventListener('change', async () => { await store.setDone(n.id, box.checked); render() })
    const text = Object.assign(document.createElement('span'), { className: 'text', textContent: n.text })
    const badge = Object.assign(document.createElement('span'), { className: `badge ${n.priority}`, textContent: LABEL[n.priority] ?? n.priority })
    const del = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Удалить' })
    del.setAttribute('aria-label', `Удалить: ${n.text}`)
    del.addEventListener('click', async () => { await store.remove(n.id); render() })
    const tags = (n.tags ?? []).map((tag) => {
      const label = Object.assign(document.createElement('button'), { type: 'button', className: 'tag', textContent: tag })
      label.setAttribute('aria-label', `Тег: ${tag}`)
      label.addEventListener('click', () => { activeTag = tag; render() })
      return label
    })
    li.append(box, text, ...tags, badge, del)
    list.append(li)
  }
}

document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const input = document.getElementById('text')
  try {
    const store = await ready
    const tagsInput = document.getElementById('tags')
    await store.add({ text: input.value, priority: document.getElementById('priority').value, tags: parseTagInput(tagsInput.value) })
    error.textContent = ''
    input.value = ''
    tagsInput.value = ''
    render()
  } catch (err) {
    error.textContent = err.message
  }
})
render()
