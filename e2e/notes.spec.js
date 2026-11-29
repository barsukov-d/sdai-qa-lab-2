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

test('под формой видна серая подпись про хранение в браузере', async ({ page }) => {
  await page.goto('./')
  const note = page.getByText('Заметки хранятся только в этом браузере', { exact: true })
  await expect(note).toBeVisible()
  const formBox = await page.locator('#form').boundingBox()
  const noteBox = await note.boundingBox()
  expect(noteBox.y).toBeGreaterThanOrEqual(formBox.y + formBox.height)
  expect(await note.evaluate((el) => el.previousElementSibling?.id)).toBe('form')
  const color = await note.evaluate((el) => getComputedStyle(el).color)
  const [r, g, b] = color.match(/\d+/g).map(Number)
  expect(r).toBe(g)
  expect(g).toBe(b)
  expect(r).toBeGreaterThanOrEqual(64)
  expect(r).toBeLessThanOrEqual(191)
})

test('внизу страницы виден подвал «Полигон QA · данные тестовые»', async ({ page }) => {
  await page.goto('./')
  const footer = page.getByRole('contentinfo')
  await expect(footer).toHaveText('Полигон QA · данные тестовые')
  await expect(footer).toBeVisible()
  const listBox = await page.locator('#list').boundingBox()
  const footerBox = await footer.boundingBox()
  expect(footerBox.y).toBeGreaterThanOrEqual(listBox.y + listBox.height)
})

// Очищает хранилище заметок: и серверное (API), и браузерное (localStorage).
async function clearNotes(page, request) {
  const res = await request.get('api/notes')
  if (res.ok()) {
    const notes = await res.json()
    for (const n of Array.isArray(notes) ? notes : []) await request.delete(`api/notes/${n.id}`)
  }
  await page.goto('./')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
}

test('[AC-1] при пустом списке виден текст «Пока пусто — добавьте первую заметку», старого текста нет, после добавления сообщение скрыто', async ({ page, request }) => {
  await clearNotes(page, request)
  await expect(page.getByRole('list', { name: 'Список заметок' }).getByRole('listitem')).toHaveCount(0)
  const empty = page.getByText('Пока пусто — добавьте первую заметку', { exact: true })
  await expect(empty).toBeVisible()
  await expect(page.getByText('Заметок пока нет.')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('Заметок пока нет')
  // сообщение — под формой
  const formBox = await page.locator('#form').boundingBox()
  const emptyBox = await empty.boundingBox()
  expect(emptyBox.y).toBeGreaterThanOrEqual(formBox.y + formBox.height)

  await page.getByLabel('Текст заметки').fill(`ac1 ${Date.now()}`)
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(page.getByRole('list', { name: 'Список заметок' }).getByRole('listitem')).toHaveCount(1)
  await expect(empty).toBeHidden()
  await expect(page.getByText('Заметок пока нет.')).toHaveCount(0)
})
