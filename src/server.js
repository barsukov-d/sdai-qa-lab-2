import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createStore, checkDue, ValidationError } from './notes.js'

const SRC = path.dirname(fileURLToPath(import.meta.url))
const PUBLIC = path.join(SRC, '..', 'public')
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }

const json = (res, code, body) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' })
  res.end(body === undefined ? '' : JSON.stringify(body))
}
// Поле CSV по RFC 4180: запятая, кавычка или перевод строки — в кавычки, кавычки удваиваются.
const csvField = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v))
const csv = (res, code, rows) => {
  res.writeHead(code, { 'content-type': 'text/csv; charset=utf-8' })
  res.end(rows.map((r) => r.map(csvField).join(',')).join('\n') + '\n')
}
const words = (text) => text.split(' ').filter(Boolean)
const body = async (req) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  try { return JSON.parse(raw || '{}') } catch { throw new ValidationError('Тело запроса — не JSON') }
}

// Сервер создаётся функцией, чтобы тесты поднимали свой экземпляр на свободном порту.
export function createApp({ apiKey = process.env.NOTES_API_KEY ?? '' } = {}) {
  const store = createStore()
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const id = url.pathname.match(/^\/api\/notes\/(\d+)$/)?.[1]
    const dueId = url.pathname.match(/^\/api\/notes\/(\d+)\/due$/)?.[1]
    try {
      if (url.pathname === '/api/health') return json(res, 200, { ok: true })
      if (url.pathname === '/api/notes' && req.method === 'GET') {
        // Фильтры складываются по «И»: done, label, due_before, due_after.
        const q = url.searchParams
        let notes = store.list()
        // ?done=true — только выполненные, ?done=false — только невыполненные.
        if (q.get('done') === 'true') notes = notes.filter((n) => n.done === true)
        if (q.get('done') === 'false') notes = notes.filter((n) => n.done === false)
        if (q.has('label')) notes = notes.filter((n) => n.labels.includes(q.get('label')))
        // Сроки сравниваются строго; заметки без срока под эти фильтры не попадают.
        if (q.has('due_before')) { const d = checkDue(q.get('due_before')); notes = notes.filter((n) => n.due !== null && n.due < d) }
        if (q.has('due_after')) { const d = checkDue(q.get('due_after')); notes = notes.filter((n) => n.due !== null && n.due > d) }
        return json(res, 200, notes)
      }
      if (url.pathname === '/api/labels' && req.method === 'GET') return json(res, 200, store.labels())
      // Счётчик всех заметок: параметры запроса не учитываются.
      if (url.pathname === '/api/notes/count' && req.method === 'GET') return json(res, 200, { count: store.list().length })
      // Самая длинная заметка: при равной длине — созданная раньше (первая в списке).
      if (url.pathname === '/api/notes/longest' && req.method === 'GET') {
        const longest = store.list().reduce((best, n) => (best && best.text.length >= n.text.length ? best : n), null)
        return json(res, 200, longest ? { text: longest.text, length: longest.text.length } : { text: null, length: 0 })
      }
      // Поиск по подстроке текста без учёта регистра; q не обрезается по краям.
      if (url.pathname === '/api/notes/search' && req.method === 'GET') {
        const q = url.searchParams.get('q') ?? ''
        if (q === '') return json(res, 400, { error: 'Укажите текст для поиска (q)' })
        if (q.length > 50) return json(res, 400, { error: 'Текст для поиска длиннее 50 знаков' })
        return json(res, 200, store.list().filter((n) => n.text.toLowerCase().includes(q.toLowerCase())))
      }
      // Слово — непустой кусок текста между пробелами; знаки препинания остаются частью слова.
      if (url.pathname === '/api/notes/words' && req.method === 'GET') {
        const notes = store.list()
        return json(res, 200, { words: notes.reduce((sum, n) => sum + words(n.text).length, 0), notes: notes.length })
      }
      // Частые слова в нижнем регистре: по убыванию числа, при равенстве по алфавиту.
      if (url.pathname === '/api/notes/top-words' && req.method === 'GET') {
        const raw = url.searchParams.get('limit')
        const limit = raw === null ? 5 : /^\d+$/.test(raw) ? Number(raw) : 0
        if (limit < 1 || limit > 20) return json(res, 400, { error: 'limit — целое число от 1 до 20' })
        const counts = new Map()
        for (const n of store.list()) for (const w of words(n.text.toLowerCase())) counts.set(w, (counts.get(w) ?? 0) + 1)
        const top = [...counts].map(([word, count]) => ({ word, count })).sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
        return json(res, 200, top.slice(0, limit))
      }
      if (url.pathname === '/api/notes' && req.method === 'POST') return json(res, 201, store.add(await body(req)))
      if (dueId && req.method === 'PATCH') return json(res, 200, store.setDue(dueId, (await body(req)).due))
      if (dueId && req.method === 'DELETE') return json(res, 200, store.clearDue(dueId))
      if (id && req.method === 'GET') return json(res, 200, store.get(id))
      if (id && req.method === 'PATCH') return json(res, 200, store.setDone(id, (await body(req)).done))
      if (id && req.method === 'DELETE') { store.remove(id); return json(res, 204) }
      if (url.pathname === '/api/stats') return json(res, 200, store.stats())
      // Выгрузка закрыта ключом: его значение живёт только в окружении сервера.
      if (url.pathname === '/api/export') {
        if (!apiKey) return json(res, 503, { error: 'Выгрузка не настроена: нет ключа на сервере' })
        if (req.headers['x-api-key'] !== apiKey) return json(res, 401, { error: 'Неверный ключ' })
        if (url.searchParams.get('format') === 'csv') {
          return csv(res, 200, [['id', 'text', 'priority', 'done'], ...store.list().map((n) => [n.id, n.text, n.priority, n.done])])
        }
        const notes = store.list()
        return json(res, 200, { exportedAt: new Date().toISOString(), notes, count: notes.length })
      }
      if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Нет такого адреса' })
      // Общий модуль правил страница грузит как /notes.js — так же, как из dist/ на стенде.
      if (url.pathname === '/notes.js') {
        res.writeHead(200, { 'content-type': TYPES['.js'] })
        return res.end(await readFile(path.join(SRC, 'notes.js')))
      }
      const file = url.pathname === '/' ? '/index.html' : url.pathname
      const full = path.join(PUBLIC, path.normalize(file))
      if (!full.startsWith(PUBLIC)) return json(res, 404, { error: 'Нет такого адреса' })
      const data = await readFile(full)
      res.writeHead(200, { 'content-type': TYPES[path.extname(full)] ?? 'application/octet-stream' })
      res.end(data)
    } catch (e) {
      if (e instanceof ValidationError) return json(res, e.message === 'Заметка не найдена' ? 404 : 400, { error: e.message })
      if (e.code === 'ENOENT') return json(res, 404, { error: 'Нет такого адреса' })
      json(res, 500, { error: 'Внутренняя ошибка' })
    }
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000)
  createApp().listen(port, '0.0.0.0', () => console.log(`notes: http://0.0.0.0:${port}`))
}
