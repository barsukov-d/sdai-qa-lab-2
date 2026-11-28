// «Сборка»: статическая часть складывается в dist/ — её и выкладывают на стенд.
import { cp, rm } from 'node:fs/promises'
await rm('dist', { recursive: true, force: true })
await cp('public', 'dist', { recursive: true })
// Общий модуль правил нужен странице (заголовок вкладки) — кладём его рядом с app.js.
await cp('src/notes.js', 'dist/notes.js')
console.log('dist/ готов')
