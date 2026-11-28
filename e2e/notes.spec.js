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
