// Страница работает в двух режимах. Есть сервер (/api/health отвечает) — заметки
// хранит он. Сервера нет (страница выложена как статика) — заметки хранит браузер.
import { pageTitle } from './notes.js'

const LABEL = { low: 'низкая', normal: 'обычная', high: 'высокая' }
const KEY = 'qa-lab-notes'
document.title = pageTitle()

const server = {
  name: 'сервер',
  async list() { return (await fetch('/api/notes')).json() },
  async stats() { return (await fetch('/api/stats')).json() },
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
  // Сроков в браузере нет — просроченных заметок там не бывает.
  async stats() { const notes = read(); return { total: notes.length, done: notes.filter((n) => n.done).length, overdue: 0 } },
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

async function render() {
  const store = await ready
  const [notes, stats] = await Promise.all([store.list(), store.stats()])
  list.innerHTML = ''
  document.getElementById('empty').hidden = notes.length > 0
  document.getElementById('stats').textContent = `Всего: ${stats.total} · Выполнено: ${stats.done} · Просрочено: ${stats.overdue}`
  document.getElementById('total').textContent = `Всего заметок: ${notes.length}`
  document.getElementById('remaining').textContent = `Осталось: ${notes.filter((n) => n.done !== true).length}`
  document.getElementById('important').textContent = `Важных: ${notes.filter((n) => n.priority === 'high').length}`
  for (const n of notes) {
    const li = document.createElement('li')
    if (n.done) li.className = 'done'
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: n.done })
    box.setAttribute('aria-label', `Сделано: ${n.text}`)
    box.addEventListener('change', async () => { await store.setDone(n.id, box.checked); render() })
    const text = Object.assign(document.createElement('span'), { className: 'text', textContent: n.text })
    const badge = Object.assign(document.createElement('span'), { className: `badge ${n.priority}`, textContent: LABEL[n.priority] ?? n.priority })
    const labels = (n.labels ?? []).map((l) => Object.assign(document.createElement('span'), { className: 'label', textContent: l }))
    const del = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Удалить' })
    del.setAttribute('aria-label', `Удалить: ${n.text}`)
    del.addEventListener('click', async () => { await store.remove(n.id); render() })
    li.append(box, text, badge, ...labels, del)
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
