import { expect, test, type Page } from '@playwright/test'

import { ING, isoDay, openAs, restock, signUp } from './support'

type Notice = { id: number; title: string; body: string; isExactNotification: boolean; schedule: { at: string }; extra: { path: string } }
type FakePhone = { display: string; pending: Notice[]; asked: number; tap: ((event: unknown) => void) | null }

/** Stand in for the Android side of the notifications plugin. */
async function fakePhone(page: Page, display: 'prompt' | 'granted'): Promise<void> {
  await page.addInitScript((first) => {
    const phone: FakePhone = { display: first, pending: [], asked: 0, tap: null }
    const answers: Record<string, (options: never) => unknown> = {
      checkPermissions: () => ({ display: phone.display }),
      requestPermissions: () => {
        phone.asked += 1
        phone.display = 'granted'
        return { display: phone.display }
      },
      getPending: () => ({ notifications: phone.pending }),
      cancel: ({ notifications }: { notifications: { id: number }[] }) => {
        phone.pending = phone.pending.filter((n) => !notifications.some(({ id }) => id === n.id))
      },
      createChannel: () => undefined,
      schedule: ({ notifications }: { notifications: Notice[] }) => {
        phone.pending.push(...(JSON.parse(JSON.stringify(notifications)) as Notice[]))
        return { notifications }
      },
    }
    Object.assign(window, {
      phone,
      androidBridge: {},
      Capacitor: {
        PluginHeaders: [
          {
            name: 'LocalNotifications',
            methods: [...Object.keys(answers).map((name) => ({ name, rtype: 'promise' })), { name: 'addListener' }, { name: 'removeListener' }],
          },
        ],
        nativePromise: (_plugin: string, method: string, options: never) => Promise.resolve(answers[method](options)),
        nativeCallback: (_plugin: string, method: string, _options: unknown, callback: (event: unknown) => void) => {
          if (method === 'addListener') phone.tap = callback
          return 'listener-1'
        },
      },
    })
  }, display)
}

const phone = (page: Page) => page.evaluate(() => (window as unknown as { phone: FakePhone }).phone.pending)

test('home offers reminders, and allowing them plans one per morning', async ({ page, request }) => {
  const session = await signUp(request)
  await restock(request, session, [
    { ingredient_id: ING.milk, qty: '1000', expires_on: isoDay(5) },
    { ingredient_id: ING.tomato, qty: '500', expires_on: isoDay(5) },
  ])
  await fakePhone(page, 'prompt')
  await openAs(page, session)

  await expect(page.getByRole('button', { name: 'Notify me' })).toBeVisible()
  expect(await phone(page)).toEqual([])
  await page.getByRole('button', { name: 'Notify me' }).click()
  await expect(page.getByRole('button', { name: 'Notify me' })).toHaveCount(0)

  await expect.poll(async () => (await phone(page)).filter((n) => n.title === 'Expiring soon').length).toBe(3)
  const notices = (await phone(page)).filter((n) => n.title === 'Expiring soon')
  expect(notices.map((n) => n.body.split(':')[0])).toEqual(['In 3 days', 'Tomorrow', 'Today'])
  expect(notices.every((n) => n.isExactNotification === false)).toBe(true)
  expect(notices.every((n) => new Date(n.schedule.at).getHours() === 9)).toBe(true)

  // A tap opens the fridge.
  await page.evaluate(() => (window as unknown as { phone: FakePhone }).phone.tap?.({ notification: { extra: { path: '/pantry' } } }))
  await expect(page).toHaveURL(/\/pantry$/)
})

test('the switch in settings and signing out both clear what was planned', async ({ page, request }) => {
  const session = await signUp(request)
  await restock(request, session, [{ ingredient_id: ING.milk, qty: '1000', expires_on: isoDay(5) }])
  await fakePhone(page, 'granted')
  await openAs(page, session, '/settings')
  const planned = async () => (await phone(page)).filter((n) => n.title === 'Expiring soon').length
  await expect.poll(planned).toBe(3)

  await page.getByRole('switch', { name: 'Expiring soon' }).click()
  await expect.poll(planned).toBe(0)
  await page.getByRole('switch', { name: 'Expiring soon' }).click()
  await expect.poll(planned).toBe(3)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect.poll(async () => (await phone(page)).length).toBe(0)
})

test('on the web nothing is offered and settings says why', async ({ page, request }) => {
  const session = await signUp(request)
  await restock(request, session, [{ ingredient_id: ING.milk, qty: '1000', expires_on: isoDay(5) }])
  await openAs(page, session, '/settings')
  await expect(page.getByText('Notifications arrive in the Android app, not on the web.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Notify me' })).toHaveCount(0)
})
