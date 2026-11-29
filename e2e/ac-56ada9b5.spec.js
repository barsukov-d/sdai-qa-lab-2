import { test, expect } from '@playwright/test'

test('[AC-1] над формой виден заголовок h2 «Новая заметка»', async ({ page }) => {
  await page.goto('./')
  const h2 = page.getByRole('heading', { level: 2, name: 'Новая заметка', exact: true })
  await expect(h2).toHaveCount(1)
  await expect(h2).toBeVisible()
  await expect(h2).toHaveText('Новая заметка')
  expect(await h2.evaluate((el) => el.tagName)).toBe('H2')
  const next = await h2.evaluate((el) => ({
    tag: el.nextElementSibling?.tagName,
    id: el.nextElementSibling?.id,
  }))
  expect(next.tag).toBe('FORM')
  expect(next.id).toBe('form')

  const form = page.locator('#form')
  await expect(form.getByLabel('Текст заметки')).toBeVisible()
  await expect(form.getByRole('button', { name: 'Добавить' })).toBeVisible()
  const h2Box = await h2.boundingBox()
  const formBox = await form.boundingBox()
  expect(h2Box.y + h2Box.height).toBeLessThanOrEqual(formBox.y)

  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toHaveCount(1)
  await expect(h1).toHaveText('Мои заметки')
})

test('[AC-2] под списком заметок видна подпись «Данные учебные»', async ({ page }) => {
  // Заметки могут храниться на общем сервере, куда пишут соседние тесты, —
  // пустой список для шага 1 получаем, отдавая странице пустой ответ GET /api/notes.
  const emptyNotes = (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
      : route.continue()
  await page.route('**/api/notes', emptyNotes)
  await page.goto('./')
  const caption = page.getByText('Данные учебные', { exact: true })
  const list = page.getByRole('list', { name: 'Список заметок' })
  const footer = page.getByRole('contentinfo')

  const check = async () => {
    await expect(caption).toBeVisible()
    await expect(caption).toHaveCount(1)
    await expect(footer).toHaveText('Полигон QA · данные тестовые')

    const listBox = await list.boundingBox()
    const captionBox = await caption.boundingBox()
    const footerBox = await footer.boundingBox()
    expect(captionBox.y).toBeGreaterThanOrEqual(listBox.y + listBox.height)
    const items = list.locator('li')
    if ((await items.count()) > 0) {
      const lastBox = await items.last().boundingBox()
      expect(captionBox.y).toBeGreaterThanOrEqual(lastBox.y + lastBox.height)
    }
    expect(footerBox.y).toBeGreaterThanOrEqual(captionBox.y + captionBox.height)

    const captionHandle = await caption.elementHandle()
    const footerHandle = await footer.elementHandle()
    expect(
      await list.evaluate(
        (l, c) => !!(l.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING),
        captionHandle,
      ),
    ).toBe(true)
    expect(
      await caption.evaluate(
        (c, f) => !!(c.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING),
        footerHandle,
      ),
    ).toBe(true)
  }

  // шаг 1: пустой список
  await expect(list.locator('li')).toHaveCount(0)
  await check()

  // шаг 2: после добавления заметки (уже с настоящим сервером)
  await page.unroute('**/api/notes', emptyNotes)
  const text = `подпись AC-2 ${Date.now()}`
  await page.getByLabel('Текст заметки').fill(text)
  await page.getByRole('button', { name: 'Добавить' }).click()
  await expect(list).toContainText(text)
  await check()
})
