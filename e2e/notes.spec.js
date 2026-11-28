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

test('[AC-1] внизу страницы виден подвал «Полигон QA · данные тестовые» — и до, и после добавления заметки', async ({ page }) => {
  const footer = page.getByRole('contentinfo')
  const list = page.locator('#list')
  const check = async () => {
    await expect(footer).toHaveText('Полигон QA · данные тестовые')  // toHaveText строки = точное совпадение после нормализации пробелов
    await expect(footer).toBeVisible()
    await footer.scrollIntoViewIfNeeded()
    const listBox = await list.boundingBox()
    const footerBox = await footer.boundingBox()
    expect(footerBox.y).toBeGreaterThanOrEqual(listBox.y + listBox.height)
    // последний видимый блок body: после footer нет видимых элементов (кроме script)
    expect(await footer.evaluate((el) => { let n = el.nextElementSibling; while (n) { if (n.tagName !== 'SCRIPT' && n.getBoundingClientRect().height > 0) return false; n = n.nextElementSibling } return true })).toBe(true)
  }
  await page.goto('./')
  await check()
  const text = `тест подвала ${Date.now()}`
  await page.getByLabel('Текст заметки').fill(text)
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(page.getByRole('list', { name: 'Список заметок' })).toContainText(text)
  await check()
})
