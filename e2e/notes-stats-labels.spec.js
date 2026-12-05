import { test, expect } from '@playwright/test'
import { createApp } from '../src/server.js'

// Каждый тест поднимает свой сервер: блок статистики проверяется на заведомо пустых данных.
const start = async () => {
  const server = createApp({ apiKey: '' })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const create = (note) =>
    fetch(`${base}/api/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(note),
    }).then((r) => r.json())
  // Браузер держит keep-alive соединения открытыми: без closeAllConnections() close() ждёт их до таймаута теста.
  const close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections() })
  return { base, create, close }
}
const yesterday = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10)

test('[AC-19] на пустом сервере #stats стоит после #list и показывает нули', async ({ page }) => {
  const s = await start()
  try {
    await page.goto(s.base + '/')
    await expect(page.locator('#mode')).toHaveText('Хранение: сервер')
    const stats = page.locator('#stats')
    await expect(stats).toBeVisible()
    await expect(stats).toHaveText('Всего: 0 · Выполнено: 0 · Просрочено: 0')
    const after = await page.evaluate(() =>
      Boolean(document.getElementById('list').compareDocumentPosition(document.getElementById('stats')) & Node.DOCUMENT_POSITION_FOLLOWING))
    expect(after).toBe(true)
  } finally {
    await s.close()
  }
})

test('[AC-20] после добавления заметки через форму #stats обновляется без перезагрузки', async ({ page }) => {
  const s = await start()
  try {
    await page.goto(s.base + '/')
    await expect(page.locator('#mode')).toHaveText('Хранение: сервер')
    const stats = page.locator('#stats')
    await expect(stats).toHaveText('Всего: 0 · Выполнено: 0 · Просрочено: 0')
    await page.locator('#text').fill('новая заметка')
    await page.getByRole('button', { name: 'Добавить' }).click()
    await expect(stats).toHaveText('Всего: 1 · Выполнено: 0 · Просрочено: 0')
  } finally {
    await s.close()
  }
})

test('[AC-21] после отметки «выполнено» #stats обновляет и «Выполнено», и «Просрочено»', async ({ page }) => {
  const s = await start()
  try {
    await s.create({ text: 'просрочена', due: yesterday() })
    await page.goto(s.base + '/')
    const stats = page.locator('#stats')
    await expect(stats).toHaveText('Всего: 1 · Выполнено: 0 · Просрочено: 1')
    await page.getByRole('checkbox', { name: 'Сделано: просрочена' }).check()
    await expect(stats).toHaveText('Всего: 1 · Выполнено: 1 · Просрочено: 0')
  } finally {
    await s.close()
  }
})

test('[AC-22] метки заметки показаны значками span.label, у заметки без меток значков нет', async ({ page }) => {
  const s = await start()
  try {
    await s.create({ text: 'с метками', labels: ['дом', 'срочно'] })
    await s.create({ text: 'без меток' })
    await page.goto(s.base + '/')
    const withLabels = page.locator('#list li', { hasText: 'с метками' })
    const without = page.locator('#list li', { hasText: 'без меток' })
    await expect(withLabels).toHaveCount(1)
    await expect(without).toHaveCount(1)
    await expect(withLabels.locator('span.label')).toHaveText(['дом', 'срочно'])
    await expect(without.locator('span.label')).toHaveCount(0)
  } finally {
    await s.close()
  }
})
