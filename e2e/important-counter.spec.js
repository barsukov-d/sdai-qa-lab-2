import { test, expect } from '@playwright/test'

test('[AC-1] над списком видна строка «Важных: N», растёт только при добавлении важной заметки', async ({ page }) => {
  // Без сервера страница хранит заметки в браузере — хранилище начинается пустым.
  await page.route('**/api/health', (route) => route.abort())
  await page.goto('./')

  const important = page.getByText(/^Важных: \d+$/)
  await expect(important).toHaveText('Важных: 0')

  const add = async (text, priority) => {
    await page.getByLabel('Текст заметки').fill(text)
    await page.getByLabel('Важность').selectOption(priority)
    await page.getByRole('button', { name: 'Добавить' }).click()
    await expect(page.getByRole('list', { name: 'Список заметок' })).toContainText(text)
  }

  await add('А', 'normal')
  await expect(important).toHaveText('Важных: 0')
  await add('Б', 'high')
  await expect(important).toHaveText('Важных: 1')
  await add('В', 'high')
  await expect(important).toHaveText('Важных: 2')

  const list = page.getByRole('list', { name: 'Список заметок' })
  const firstItem = list.getByRole('listitem').first()
  await expect(firstItem).toContainText('А')

  const importantBox = await important.boundingBox()
  const firstBox = await firstItem.boundingBox()
  expect(importantBox.y + importantBox.height).toBeLessThanOrEqual(firstBox.y)
})
