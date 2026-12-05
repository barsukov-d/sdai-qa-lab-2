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

test('над списком видна строка «Важных: N», растёт при добавлении важной заметки', async ({ page }) => {
  // Без сервера страница хранит заметки в браузере — хранилище начинается пустым.
  await page.route('**/api/health', (route) => route.abort())
  await page.goto('./')
  const important = page.locator('#important')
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
  const importantBox = await important.boundingBox()
  const firstBox = await page.getByRole('listitem').first().boundingBox()
  expect(await page.getByRole('listitem').first().locator('.text').textContent()).toBe('А')
  expect(importantBox.y + importantBox.height).toBeLessThanOrEqual(firstBox.y)
})

test('над формой виден заголовок h2 «Новая заметка»', async ({ page }) => {
  await page.goto('./')
  const heading = page.getByRole('heading', { level: 2 })
  await expect(heading).toHaveText('Новая заметка')
  await expect(heading).toBeVisible()
  expect(await heading.evaluate((el) => el.nextElementSibling?.id)).toBe('form')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
})

test('под списком видна подпись «Данные учебные»', async ({ page }) => {
  await page.goto('./')
  const note = page.locator('#data-note')
  const expectBelowList = async () => {
    await expect(note).toBeVisible()
    await expect(note).toHaveText('Данные учебные')
    expect(await note.evaluate((el) => el.previousElementSibling?.id)).toBe('list')
    const listBox = await page.locator('#list').boundingBox()
    const noteBox = await note.boundingBox()
    const footerBox = await page.getByRole('contentinfo').boundingBox()
    expect(noteBox.y).toBeGreaterThanOrEqual(listBox.y + listBox.height)
    expect(footerBox.y).toBeGreaterThanOrEqual(noteBox.y + noteBox.height)
  }
  await expectBelowList()
  await page.getByLabel('Текст заметки').fill(`подпись ${Date.now()}`)
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(page.locator('#list li')).not.toHaveCount(0)
  await expectBelowList()
})

test('под заголовком страницы видна подпись «Учебный полигон»', async ({ page }) => {
  await page.goto('./')
  const subtitle = page.locator('#subtitle')
  await expect(subtitle).toBeVisible()
  await expect(subtitle).toHaveText('Учебный полигон')
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toHaveCount(1)
  await expect(h1).toHaveText('Мои заметки')
  const h1Box = await h1.boundingBox()
  const subBox = await subtitle.boundingBox()
  const h2Box = await page.getByRole('heading', { level: 2 }).boundingBox()
  expect(subBox.y).toBeGreaterThanOrEqual(h1Box.y + h1Box.height)
  expect(subBox.y + subBox.height).toBeLessThanOrEqual(h2Box.y)
  await expect(page.locator('#mode')).toBeVisible()
})

test('у поля «Текст заметки» подсказка «Что нужно сделать?»', async ({ page }) => {
  await page.goto('./')
  const input = page.getByLabel('Текст заметки')
  await expect(input).toHaveAttribute('placeholder', 'Что нужно сделать?')
  await expect(page.getByPlaceholder('Что нужно сделать?', { exact: true })).toBeVisible()
})

test('под формой видна строка «Подсказка: важные заметки помечены цветом»', async ({ page }) => {
  await page.goto('./')
  const hint = page.getByText('Подсказка: важные заметки помечены цветом', { exact: true })
  const expectBelowForm = async () => {
    await expect(hint).toBeVisible()
    await expect(hint).toHaveText('Подсказка: важные заметки помечены цветом')
    expect(await hint.evaluate((el) => el.previousElementSibling?.id)).toBe('storage-note')
    const formBox = await page.locator('#form').boundingBox()
    const hintBox = await hint.boundingBox()
    const listBox = await page.locator('#list').boundingBox()
    expect(hintBox.y).toBeGreaterThanOrEqual(formBox.y + formBox.height)
    expect(listBox.y).toBeGreaterThanOrEqual(hintBox.y + hintBox.height)
  }
  await expectBelowForm()
  await page.getByLabel('Текст заметки').fill(`подсказка ${Date.now()}`)
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(page.locator('#list li')).not.toHaveCount(0)
  await expectBelowForm()
})

test('под списком строка «Всего заметок: N», после добавления N растёт на 1', async ({ page }) => {
  await page.goto('./')
  const total = page.locator('#total')
  await expect(total).toBeVisible()
  await expect(page.locator('#list ~ #total')).toHaveCount(1)
  await expect(total).toHaveText(/^Всего заметок: \d+$/)
  // Ждём первой отрисовки списка, чтобы прочитать настоящее число.
  await page.waitForLoadState('networkidle')
  const n = Number((await total.textContent()).match(/\d+$/)[0])
  await page.getByLabel('Текст заметки').fill(`счётчик ${Date.now()}`)
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(total).toHaveText(`Всего заметок: ${n + 1}`)
})
