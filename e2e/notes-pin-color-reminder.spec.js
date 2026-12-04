import { test, expect } from '@playwright/test'
import { createApp } from '../src/server.js'

// Свой сервер на каждый тест: чистый список и подменённое «сейчас» (сутки UTC),
// браузер — тоже в UTC, чтобы поле даты и сервер видели одно время.
const NOW = new Date('2030-06-15T10:00:00Z')
test.use({ timezoneId: 'UTC' })

let server
let base
test.beforeEach(async () => {
  server = createApp({ apiKey: '', now: () => NOW })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}`
})
test.afterEach(() => new Promise((ok) => server.close(ok)))

const api = (method, path, data) =>
  fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) }).then((r) => r.json())
const items = (page) => page.getByRole('list', { name: 'Список заметок' }).locator('li')

test('[AC-13] «Закрепить» поднимает заметку наверх со значком, «Открепить» убирает значок', async ({ page }) => {
  await api('POST', '/api/notes', { text: 'первая' })
  await api('POST', '/api/notes', { text: 'вторая' })
  await page.goto(base + '/')
  await expect(page.locator('#mode')).toHaveText('Хранение: сервер')
  await expect(items(page).first()).toContainText('первая')

  await page.getByRole('button', { name: 'Закрепить: вторая' }).click()
  await expect(items(page).first()).toContainText('вторая')
  await expect(items(page).first().locator('.pin-icon')).toBeVisible()
  await expect(items(page).first().getByRole('button', { name: 'Открепить: вторая' })).toHaveText('Открепить')

  await page.getByRole('button', { name: 'Открепить: вторая' }).click()
  await expect(page.getByRole('button', { name: 'Закрепить: вторая' })).toHaveText('Закрепить')
  await expect(page.locator('.pin-icon')).toHaveCount(0)
})

test('[AC-13] при 5 закреплённых «Закрепить» показывает ошибку сервера', async ({ page }) => {
  for (let i = 1; i <= 6; i++) {
    const n = await api('POST', '/api/notes', { text: `з${i}` })
    if (i <= 5) await api('POST', `/api/notes/${n.id}/pin`)
  }
  await page.goto(base + '/')
  await page.getByRole('button', { name: 'Закрепить: з6' }).click()
  await expect(page.getByRole('alert')).toHaveText('Закрепить можно не больше 5 заметок')
  await expect(page.getByRole('button', { name: 'Закрепить: з6' })).toBeVisible()
})

test('[AC-14] цвет заметки сохраняется, фильтр по цвету оставляет только выбранный', async ({ page }) => {
  await api('POST', '/api/notes', { text: 'жёлтая', color: 'yellow' })
  await api('POST', '/api/notes', { text: 'будет синей' })
  await page.goto(base + '/')
  await page.getByLabel('Цвет: будет синей').selectOption('blue')
  await expect(items(page).filter({ hasText: 'будет синей' })).toHaveAttribute('data-color', 'blue')
  await page.reload()
  await expect(page.getByLabel('Цвет: будет синей')).toHaveValue('blue')

  await page.getByLabel('Цвет', { exact: true }).selectOption('blue')
  await expect(items(page)).toHaveCount(1)
  await expect(items(page).first()).toContainText('будет синей')
  await page.getByLabel('Цвет', { exact: true }).selectOption({ label: 'все' })
  await expect(items(page)).toHaveCount(2)
})

test('[AC-15] напоминание на сегодня попадает в «Сегодня», снятое — пропадает, прошлое — ошибка', async ({ page }) => {
  await api('POST', '/api/notes', { text: 'позвонить' })
  await page.goto(base + '/')
  const today = page.getByRole('list', { name: 'Сегодня' })
  await expect(page.getByRole('heading', { name: 'Сегодня' })).toBeVisible()
  await expect(today.locator('li')).toHaveCount(0)

  await page.getByLabel('Напоминание: позвонить').fill('2030-06-15T12:00')
  await expect(today).toContainText('позвонить')

  await page.getByRole('button', { name: 'Снять напоминание: позвонить' }).click()
  await expect(today.locator('li')).toHaveCount(0)

  await page.getByLabel('Напоминание: позвонить').fill('2030-06-15T09:00')
  await expect(page.getByRole('alert')).toHaveText('Напоминание не может быть в прошлом')
  await expect(today.locator('li')).toHaveCount(0)
})

test('в режиме «Хранение: браузер» новых элементов нет, добавление работает', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ status: 404, body: 'нет' }))
  await page.goto(base + '/')
  await expect(page.locator('#mode')).toHaveText('Хранение: браузер')
  await page.getByLabel('Текст заметки').fill('локальная')
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(items(page)).toContainText('локальная')
  await expect(page.getByRole('button', { name: /Закрепить/ })).toHaveCount(0)
  await expect(page.locator('#today')).toBeHidden()
  await expect(page.locator('#filters')).toBeHidden()
})
