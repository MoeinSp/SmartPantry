import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({
  get: vi.fn(async (key: string) => store.get(key)),
  set: vi.fn(async (key: string, value: unknown) => void store.set(key, value)),
  del: vi.fn(async (key: string) => void store.delete(key)),
}))

const sendJson = vi.fn<(path: string, body: unknown) => Promise<void>>()
vi.mock('./api', () => ({
  SESSION_ERROR: 'وارد حساب شو',
  sendJson: (path: string, body: unknown) => sendJson(path, body),
}))

import { onlineManager } from '@tanstack/react-query'
import { clearOutbox, enqueue, flush, sendOrQueue } from './outbox'

beforeEach(async () => {
  store.clear()
  sendJson.mockReset()
  onlineManager.setOnline(true)
  await clearOutbox()
})

describe('outbox', () => {
  it('queues a write while offline and sends it once flushed', async () => {
    onlineManager.setOnline(false)
    expect(await sendOrQueue('/api/a', { n: 1 }, 'A')).toBe('queued')
    expect(sendJson).not.toHaveBeenCalled()

    onlineManager.setOnline(true)
    sendJson.mockResolvedValue()
    const result = await flush()
    expect(result.sent).toBe(1)
    expect(sendJson).toHaveBeenCalledWith('/api/a', { n: 1 })
  })

  it('queues when the network fails mid-request', async () => {
    sendJson.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await sendOrQueue('/api/a', {}, 'A')).toBe('queued')
  })

  it('rethrows a server rejection instead of queueing it', async () => {
    sendJson.mockRejectedValueOnce(new Error('not enough stock'))
    await expect(sendOrQueue('/api/a', {}, 'A')).rejects.toThrow('not enough stock')
  })

  it('sends oldest first, drops rejected writes and stops on a network failure', async () => {
    await enqueue('/api/1', {}, 'one')
    await enqueue('/api/2', {}, 'two')
    await enqueue('/api/3', {}, 'three')
    sendJson
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('rejected'))
      .mockRejectedValueOnce(new TypeError('offline'))

    const result = await flush()
    expect(sendJson.mock.calls.map((call) => call[0])).toEqual(['/api/1', '/api/2', '/api/3'])
    expect(result.sent).toBe(1)
    expect(result.dropped.map((item) => item.label)).toEqual(['two'])

    // The third write is still queued and goes out on the next flush.
    sendJson.mockResolvedValueOnce()
    expect((await flush()).sent).toBe(1)
  })
})
