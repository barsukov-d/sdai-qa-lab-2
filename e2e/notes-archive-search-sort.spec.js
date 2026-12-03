import { test, expect } from '@playwright/test'

const list = (page) => page.getByRole('list', { name: 'Список заметок' })
const item = (page, text) => list(page).locator('li', { hasText: text })
const texts = (page) => list(page).locator('li .text').allTextContents()

// Заметки браузера: две старого вида (без createdAt, archived и tags) и две новые.
const SEEDED = [
  { id: Date.UTC(2026, 0, 1), text: 'Купить молоко', priority: 'normal', done: false },
  { id: Date.UTC(2026, 0, 2), text: 'арбуз', priority: 'normal', done: false },
  { id: Date.UTC(2026, 0, 3), text: 'звонок', priority: 'high', done: false, tags: ['Молочный'], archived: false, createdAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z' },
  { id: Date.UTC(2026, 0, 4), text: 'Банан', priority: 'low', done: true, tags: [], archived: false, createdAt: '2026-01-04T00:00:00.000Z', updatedAt: '2026-01-04T00:00:00.000Z' },
]

// Режим «браузер»: /api/health отвечает не JSON (как статика на стенде), заметки лежат в localStorage.
async function openBrowserMode(page) {
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/api/health', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '' }))
  await page.goto('./')
  await page.evaluate((notes) => localStorage.setItem('qa-lab-notes', JSON.stringify(notes)), SEEDED)
  await page.reload()
  await expect(page.locator('#mode')).toHaveText('Хранение: браузер')
  await expect(list(page).locator('li')).toHaveCount(4)
  return errors
}

// Общая проверка архива: «В архив», «Показать архив», «Вернуть».
async function checkArchive(page, text) {
  await item(page, text).getByRole('button', { name: 'В архив' }).click()
  await expect(item(page, text)).toHaveCount(0)
  await page.getByLabel('Показать архив').check()
  const archived = item(page, text)
  await expect(archived).toBeVisible()
  await expect(archived.getByRole('button', { name: 'Вернуть' })).toBeVisible()
  await expect(archived.getByRole('button', { name: 'Удалить' })).toHaveCount(0)
  await expect(archived.getByRole('checkbox')).toBeDisabled()
  await archived.getByRole('button', { name: 'Вернуть' }).click()
  await expect(item(page, text)).toHaveCount(0)
  await page.getByLabel('Показать архив').uncheck()
  await expect(item(page, text)).toBeVisible()
  await expect(item(page, text).getByRole('button', { name: 'В архив' })).toBeVisible()
}

test.describe('режим «сервер»', () => {
  test('[AC-12] «В архив» убирает заметку, «Показать архив» и «Вернуть» возвращают её', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('#mode')).toHaveText('Хранение: сервер')
    const text = `архив ${Date.now()}`
    await page.getByLabel('Текст заметки').fill(text)
    await page.getByRole('button', { name: 'Добавить' }).click()
    await expect(item(page, text)).toBeVisible()
    await checkArchive(page, text)
  })

  test('[AC-13][AC-14] поиск сужает список, сортировка меняет порядок и запоминается', async ({ page }) => {
    await page.goto('./')
    await expect(page.locator('#mode')).toHaveText('Хранение: сервер')
    const prefix = `сорт${Date.now()}`
    for (const letter of ['в', 'а', 'б']) {
      await page.getByLabel('Текст заметки').fill(`${prefix} ${letter}`)
      await page.getByRole('button', { name: 'Добавить' }).click()
      await expect(item(page, `${prefix} ${letter}`)).toBeVisible()
    }
    await page.getByLabel('Поиск').fill(prefix)
    await expect(list(page).locator('li')).toHaveCount(3)
    await expect(page.locator('#sort option:checked')).toHaveText('Сначала новые')
    expect(await texts(page)).toEqual([`${prefix} б`, `${prefix} а`, `${prefix} в`])
    await page.getByLabel('Сортировка').selectOption({ label: 'По алфавиту' })
    await expect(list(page).locator('li .text').first()).toHaveText(`${prefix} а`)
    expect(await texts(page)).toEqual([`${prefix} а`, `${prefix} б`, `${prefix} в`])
    await page.getByLabel('Поиск').fill(`${prefix}zzz`)
    await expect(page.getByText('Ничего не найдено', { exact: true })).toBeVisible()
    await expect(list(page).locator('li')).toHaveCount(0)
    await page.reload()
    await expect(page.locator('#sort option:checked')).toHaveText('По алфавиту')
    await page.getByLabel('Поиск').fill(prefix)
    await expect(list(page).locator('li')).toHaveCount(3)
    expect(await texts(page)).toEqual([`${prefix} а`, `${prefix} б`, `${prefix} в`])
  })
})

test.describe('режим «браузер»', () => {
  test('[AC-15] старые заметки показываются, архив работает по localStorage', async ({ page }) => {
    const errors = await openBrowserMode(page)
    await checkArchive(page, 'Купить молоко')
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('qa-lab-notes')))
    expect(stored.find((n) => n.text === 'Купить молоко')).toMatchObject({ archived: false, tags: [] })
    expect(errors).toEqual([])
  })

  test('[AC-13][AC-15] поиск срабатывает через 300 мс, «Ничего не найдено», короткий запрос не ищет', async ({ page }) => {
    await page.clock.install()
    const errors = await openBrowserMode(page)
    await page.clock.pauseAt(new Date(Date.now() + 60_000))
    const rows = list(page).locator('li')
    const search = page.getByLabel('Поиск')
    const notFound = page.getByText('Ничего не найдено', { exact: true })

    await search.fill('мол')
    await page.clock.runFor(299)
    await expect(rows).toHaveCount(4)
    await page.clock.runFor(1)
    // «мол» — в тексте одной заметки и в теге другой.
    await expect(rows).toHaveCount(2)
    expect((await texts(page)).sort()).toEqual(['Купить молоко', 'звонок'].sort())
    await expect(notFound).toBeHidden()

    await search.fill('zzz')
    await page.clock.runFor(300)
    await expect(rows).toHaveCount(0)
    await expect(notFound).toBeVisible()

    await search.fill('м')
    await page.clock.runFor(300)
    await expect(rows).toHaveCount(4)
    await expect(notFound).toBeHidden()
    await expect(page.getByRole('alert')).toHaveText('')
    expect(errors).toEqual([])
  })

  test('[AC-14][AC-15] сортировка по умолчанию «Сначала новые», «По алфавиту» сохраняется после перезагрузки', async ({ page }) => {
    const errors = await openBrowserMode(page)
    await expect(page.locator('#sort option:checked')).toHaveText('Сначала новые')
    expect(await texts(page)).toEqual(['Банан', 'звонок', 'арбуз', 'Купить молоко'])
    await page.getByLabel('Сортировка').selectOption({ label: 'Сначала старые' })
    await expect(list(page).locator('li .text').first()).toHaveText('Купить молоко')
    await page.getByLabel('Сортировка').selectOption({ label: 'По алфавиту' })
    await expect(list(page).locator('li .text').first()).toHaveText('арбуз')
    expect(await texts(page)).toEqual(['арбуз', 'Банан', 'звонок', 'Купить молоко'])
    await page.reload()
    await expect(page.locator('#sort option:checked')).toHaveText('По алфавиту')
    await expect(list(page).locator('li')).toHaveCount(4)
    expect(await texts(page)).toEqual(['арбуз', 'Банан', 'звонок', 'Купить молоко'])
    expect(errors).toEqual([])
  })
})
