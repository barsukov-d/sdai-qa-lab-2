import { test, expect } from '@playwright/test'

test('заметка появляется в списке после «Добавить»', async ({ page }) => {
  await page.goto('./')
  const text = `проверка ${Date.now()}`
  await page.getByLabel('Текст заметки').fill(text)
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(page.getByRole('list', { name: 'Список заметок' })).toContainText(text)
})

test('пустая заметка не добавляется, причина видна', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(page.getByRole('alert')).toHaveText('Текст заметки не может быть пустым')
})

test('заголовок страницы и вкладки — «Мои заметки»', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Мои заметки')
  await expect(page).toHaveTitle('Мои заметки — полигон')
})
