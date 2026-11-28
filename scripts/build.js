// «Сборка»: статическая часть складывается в dist/ — её и выкладывают на стенд.
import { cp, rm } from 'node:fs/promises'
await rm('dist', { recursive: true, force: true })
await cp('public', 'dist', { recursive: true })
console.log('dist/ готов')
