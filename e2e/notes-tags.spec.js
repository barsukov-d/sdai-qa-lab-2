import { test, expect } from '@playwright/test'
import { createApp } from '../src/server.js'

// Свой сервер с пустым хранилищем: заметки других сценариев не мешают счёту.
let server
let base
test.beforeEach(async () => {
  server = createApp({ apiKey: '' })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${server.address().port}/`
})
test.afterEach(() => new Promise((ok) => server.close(ok)))

const add = async (page, text, tags) => {
  await page.getByLabel('Текст заметки').fill(text)
  await page.getByLabel('Теги', { exact: true }).fill(tags)
  await page.getByRole('button', { name: 'Добавить' }).click()
}

test('[AC-8] поле «Теги»: теги сохраняются метками, неверный тег — ошибка', async ({ page }) => {
  await page.goto(base)
  await expect(page.locator('#mode')).toHaveText('Хранение: сервер')
  await expect(page.getByLabel('Теги', { exact: true })).toBeVisible()
  const items = page.locator('#list li')

  await add(page, 'с тегами', 'Работа, дом,')
  await expect(items).toHaveCount(1)
  await expect(items.first().locator('.tag')).toHaveText(['работа', 'дом'])

  await add(page, 'плохая', 'a b')
  await expect(page.locator('#error')).toContainText('a b')
  await expect(items).toHaveCount(1)
})

test('[AC-9] клик по метке фильтрует список, «Сбросить фильтр» возвращает весь', async ({ page }) => {
  await page.goto(base)
  await expect(page.locator('#mode')).toHaveText('Хранение: сервер')
  const items = page.locator('#list li')
  const reset = page.getByRole('button', { name: 'Сбросить фильтр' })
  await add(page, 'про работу', 'work')
  await add(page, 'про дом', 'home')
  await add(page, 'без тегов', '')
  await expect(items).toHaveCount(3)
  await expect(items.filter({ hasText: 'без тегов' }).locator('.tag')).toHaveCount(0)
  await expect(reset).toBeHidden()

  await page.getByRole('button', { name: 'Тег: work' }).click()
  await expect(items).toHaveCount(1)
  await expect(items.first()).toContainText('про работу')
  await expect(reset).toBeVisible()

  await reset.click()
  await expect(items).toHaveCount(3)
  await expect(reset).toBeHidden()
})
