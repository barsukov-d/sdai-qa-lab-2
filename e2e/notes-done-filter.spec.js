import { test, expect } from '@playwright/test'
import { createApp } from '../src/server.js'

test('[AC-1] GET /api/notes?done=true отдаёт только выполненные, ?done=false — только невыполненные', async () => {
  const server = createApp({ apiKey: '' })
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`

    const post = (text) =>
      fetch(`${base}/api/notes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
      }).then((r) => r.json())

    const first = await post('первая')
    const second = await post('вторая')

    const patched = await fetch(`${base}/api/notes/${first.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ done: true }),
    })
    expect(patched.ok).toBe(true)

    const doneRes = await fetch(`${base}/api/notes?done=true`)
    expect(doneRes.status).toBe(200)
    const done = await doneRes.json()
    expect(Array.isArray(done)).toBe(true)
    expect(done).toHaveLength(1)
    expect(done[0].id).toBe(first.id)
    expect(done[0].done).toBe(true)

    const openRes = await fetch(`${base}/api/notes?done=false`)
    expect(openRes.status).toBe(200)
    const open = await openRes.json()
    expect(Array.isArray(open)).toBe(true)
    expect(open).toHaveLength(1)
    expect(open[0].id).toBe(second.id)
    expect(open[0].done).toBe(false)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})
