/**
 * The page in the Android app, with a fake of the app's side of the bridge, and in a plain
 * browser. Its own server signs in with a password and sends its push messages to a push service
 * of this file.
 */
import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { expect, test, type APIRequestContext, type Page } from '@playwright/test'

import { startServer, type DevServer } from '../../src/api/testing/devServer.mjs'
import { pinnedTools } from '../../src/editor/testing/tools.mjs'
import { goTo } from '../a11y/steps'
import { openFile } from '../support/app'
import { FakeApp } from '../support/bridge'
import { showPart } from '../support/phone'

const PASSWORD = 'reframe-android-e2e'

interface PushService {
  url: string
  /** The requests of the Reframe server. */
  received: number
  server: Server
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return (server.address() as AddressInfo).port
}

async function freePort(): Promise<number> {
  const probe = createServer()
  const port = await listen(probe)
  await new Promise((resolve) => probe.close(resolve))
  return port
}

async function pushService(): Promise<PushService> {
  const service: PushService = { url: '', received: 0, server: createServer() }
  service.server.on('request', (request, response) => {
    request.resume()
    request.on('end', () => {
      service.received += 1
      response.writeHead(201).end()
    })
  })
  service.url = `http://127.0.0.1:${await listen(service.server)}`
  return service
}

let reframe: DevServer
let push: PushService

test.beforeAll(async () => {
  push = await pushService()
  const tools = pinnedTools()
  reframe = await startServer({
    port: await freePort(),
    page: true,
    args: [
      '--auth',
      'password',
      '--password',
      PASSWORD,
      '--push-host',
      push.url,
      ...(tools === null ? [] : ['--tools-dir', tools]),
    ],
  })
})

test.afterAll(async () => {
  await reframe?.stop()
  push?.server.close()
})

const auth = () => ({ Authorization: `Bearer ${reframe.token}` })

async function devices(request: APIRequestContext): Promise<{ id: string; name: string }[]> {
  const answer = await request.get(`${reframe.url}/api/push`, { headers: auth() })
  expect(answer.ok()).toBe(true)
  return ((await answer.json()) as { devices: { id: string; name: string }[] }).devices
}

async function removeDevices(request: APIRequestContext): Promise<void> {
  for (const { id } of await devices(request)) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one at a time
    await request.delete(`${reframe.url}/api/push/devices/${id}`, { headers: auth() })
  }
}

test.beforeEach(async ({ request }) => {
  await removeDevices(request)
})

async function fakeApp(page: Page): Promise<FakeApp> {
  const app = new FakeApp(page, { pushService: push.url })
  await app.install()
  return app
}

async function signIn(page: Page): Promise<void> {
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).tap()
  await expect(page.locator('.workspace__header')).toBeVisible()
}

async function openNotificationSettings(page: Page): Promise<void> {
  await goTo(page, 'Settings')
  await page.locator('[data-section-link="notifications"]').tap()
  await expect(page.locator('[data-field="phones"]')).toBeVisible()
}

const more = (page: Page) => page.locator('.nav-bar [data-action="more"]')
const sheet = (page: Page) => page.locator('.nav-sheet')
const phoneSwitch = (page: Page) =>
  page.getByRole('switch', { name: 'Notifications on this phone' })

test('in the app: switch the server, export a preset, notifications on and off, sign out', async ({
  page,
  request,
}) => {
  const app = await fakeApp(page)
  await page.goto(reframe.url)

  await test.step('switch the server from the sign-in screen', async () => {
    await page.getByRole('button', { name: 'Switch server' }).tap()
    await expect.poll(() => app.of('switchServer').length).toBe(1)
    await signIn(page)
    await expect.poll(() => app.of('theme').at(-1)?.dark).toBe(false)
  })

  await test.step('Back closes the sheet, and leaves a page without one to the app', async () => {
    await more(page).tap()
    await expect.poll(() => app.of('overlay').at(-1)?.open).toBe(true)
    await app.notice('back')
    await expect(sheet(page)).toHaveCount(0)
    await expect.poll(() => app.of('overlay').at(-1)?.open).toBe(false)
    expect(app.of('backDone').map((message) => message.handled)).toEqual([true])
    await app.notice('back')
    await expect
      .poll(() => app.of('backDone').map((message) => message.handled))
      .toEqual([true, false])
  })

  await test.step('switch the server from the More sheet', async () => {
    await more(page).tap()
    await sheet(page).getByRole('button', { name: 'Switch server' }).tap()
    await expect.poll(() => app.of('switchServer').length).toBe(2)
    await expect(sheet(page)).toHaveCount(0)
  })

  await test.step('export a preset through the app', async () => {
    await goTo(page, 'Presets')
    const exported = page.locator('.preset-details__export')
    await exported.tap()
    await expect.poll(() => app.saved.length).toBe(1)
    const [file] = app.saved
    expect(file!.name).toMatch(/\.json$/)
    expect(file!.mime).toBe('application/json')
    expect(JSON.parse(file!.bytes.toString('utf8'))).toHaveProperty('presets')

    app.nextSave = 'cancelled'
    await exported.tap()
    await expect.poll(() => app.of('saveStart').length).toBe(2)
    await expect(page.locator('.p-toast-message')).toHaveCount(0)
    app.nextSave = 'busy'
    await exported.tap()
    await expect(page.locator('.p-toast-message')).toContainText('was not saved')
  })

  await test.step('turn the notifications on, test them and turn them off', async () => {
    await openNotificationSettings(page)
    await expect(phoneSwitch(page)).toBeEnabled()
    await expect(phoneSwitch(page)).not.toBeChecked()
    await phoneSwitch(page).tap()
    await expect(phoneSwitch(page)).toBeChecked()
    await expect.poll(async () => (await devices(request)).map((d) => d.name)).toEqual(['Redmi 12'])

    const listed = page.locator('[data-phone]')
    await expect(listed).toContainText('Redmi 12')
    await listed.locator('[data-action="phone-test"]').tap()
    await expect(listed.locator('[data-field="last-result"]')).toContainText('Last message sent')
    expect(push.received).toBeGreaterThan(0)

    await phoneSwitch(page).tap()
    await expect(phoneSwitch(page)).not.toBeChecked()
    await expect(listed).toHaveCount(0)
    expect(await devices(request)).toEqual([])
    await expect.poll(() => app.of('pushOff').length).toBe(1)
  })

  await test.step('sign out: the server no longer has the phone, and the app forgets it', async () => {
    await phoneSwitch(page).tap()
    await expect(phoneSwitch(page)).toBeChecked()
    await more(page).tap()
    await sheet(page).locator('[data-action="logout"]').tap()
    await expect(page.locator('.login-screen')).toBeVisible()
    // Removed while the login still allowed it: after the logout the server would answer 401.
    expect(await devices(request)).toEqual([])
    expect(app.of('pushOff')).toHaveLength(2)
    expect(app.on).toBe(false)
  })

  expect(app.violations).toEqual([])
})

test('the switch says what the server does, also after a load', async ({ page, request }) => {
  const app = await fakeApp(page)
  await page.goto(reframe.url)
  await signIn(page)
  await openNotificationSettings(page)
  await phoneSwitch(page).tap()
  await expect(phoneSwitch(page)).toBeChecked()

  await test.step('a new address goes to the server', async () => {
    app.pending = true
    // Loaded at the workspace: Settings checks the phone too.
    await page.goto(reframe.url)
    await expect.poll(() => app.of('pushRegistered').length).toBe(2)
    expect(await devices(request)).toHaveLength(1)
    await openNotificationSettings(page)
    await expect(phoneSwitch(page)).toBeChecked()
  })

  await test.step('a phone that was removed in Settings elsewhere is switched off', async () => {
    await removeDevices(request)
    await page.goto(reframe.url)
    await expect.poll(() => app.of('pushOff').length).toBe(1)
    await openNotificationSettings(page)
    await expect(phoneSwitch(page)).not.toBeChecked()
    expect(await devices(request)).toEqual([])
  })

  await test.step('Remove of this phone switches it off', async () => {
    await phoneSwitch(page).tap()
    await expect(phoneSwitch(page)).toBeChecked()
    await page.locator('[data-action="phone-remove"]').tap()
    await expect(phoneSwitch(page)).not.toBeChecked()
    await expect.poll(() => app.of('pushOff').length).toBe(2)
    await expect(page.locator('[data-phone]')).toHaveCount(0)
  })

  await test.step('the help for a lost phone opens at its heading', async () => {
    await phoneSwitch(page).tap()
    await page.locator('[data-action="lost-phone"]').tap()
    const heading = page.locator('.help-panel__article [data-anchor="a-lost-phone"]')
    await expect(heading).toBeFocused()
    await expect(heading).toBeInViewport()
    await app.notice('back')
    await expect(page.locator('.help-panel')).toHaveCount(0)
  })

  await test.step('a tapped notification shows the queue', async () => {
    await app.notice('open', { path: '/elsewhere' })
    await expect(page.locator('main[data-view="settings"]')).toBeVisible()
    await app.notice('open', { path: '/queue' })
    await expect(page.locator('main[data-view="queue"]')).toBeVisible()
  })

  expect(app.violations).toEqual([])
})

test('the keyboard keeps its place in the switch and in the list', async ({ page, request }) => {
  const app = await fakeApp(page)
  await page.goto(reframe.url)
  await signIn(page)
  await openNotificationSettings(page)
  const toggle = phoneSwitch(page)

  await test.step('Space on the switch, on and off', async () => {
    await expect(toggle).toBeEnabled()
    await toggle.focus()
    for (const on of [true, false, true]) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one press after the other
      await page.keyboard.press('Space')
      // oxlint-disable-next-line eslint/no-await-in-loop -- one press after the other
      await expect(toggle).toBeChecked({ checked: on })
      // Enabled again: the work is over.
      // oxlint-disable-next-line eslint/no-await-in-loop -- one press after the other
      await expect(toggle).toBeEnabled()
      // oxlint-disable-next-line eslint/no-await-in-loop -- one press after the other
      await expect(toggle).toBeFocused()
    }
  })

  await test.step('the list of ways', async () => {
    const way = page.getByRole('combobox', { name: 'Sent through' })
    await way.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect.poll(() => app.of('pushOn').at(-1)?.way).toBe('io.heckel.ntfy')
    await expect.poll(() => app.of('pushRegistered').length).toBe(3)
    await expect(way).toBeEnabled()
    await expect(way).toBeFocused()
  })

  // A second phone, so that there is a next one.
  const info = await request.get(`${reframe.url}/api/push`, { headers: auth() })
  const { public_key: key } = (await info.json()) as { public_key: string }
  const registered = await request.post(`${reframe.url}/api/push/devices`, {
    headers: auth(),
    data: {
      name: 'Other phone',
      endpoint: `${push.url}/send/other`,
      p256dh: key,
      auth: 'AAAAAAAAAAAAAAAAAAAAAA',
    },
  })
  expect(registered.status()).toBe(201)
  await page.reload()
  await openNotificationSettings(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })

  await test.step('Send a test', async () => {
    const send = button('Send a test to Other phone')
    await send.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-phone]').nth(1)).toContainText('Last message sent')
    await expect(send).toBeEnabled()
    await expect(send).toBeFocused()
  })

  await test.step('Remove, to the next phone and then to the heading', async () => {
    await button('Remove Redmi 12').focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-phone]')).toHaveCount(1)
    await expect(button('Remove Other phone')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-phone]')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Phones that get notifications' })).toBeFocused()
  })

  expect(app.violations).toEqual([])
})

test('the field stays in sight above the keyboard in the large preview', async ({ page }) => {
  const app = await fakeApp(page)
  // The test's browser cannot resize a window that is in full screen.
  await page.addInitScript(() => {
    const { prototype } = Reflect.get(globalThis, 'Element') as { prototype: object }
    Reflect.set(prototype, 'requestFullscreen', undefined)
  })
  await page.goto(reframe.url)
  await signIn(page)
  await openFile(page, 'multitrack.mkv')
  await showPart(page, 'preview')
  // The file browser was an overlay before this one.
  const before = app.of('overlay').length
  await page.locator('.preview-panel [data-action="enlarge"]').tap()
  // The app turns the screen for the large preview.
  await page.setViewportSize({ width: 839, height: 412 })
  const dialog = page.locator('.preview-dialog')
  const field = dialog.getByLabel('Go to a time (seconds)')
  await field.tap()
  await expect(field).toBeFocused()

  // What is left of a phone on its side above its keyboard.
  await page.setViewportSize({ width: 839, height: 180 })
  await expect(field).toBeInViewport({ ratio: 1 })

  await app.notice('back')
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(() =>
      app
        .of('overlay')
        .slice(before)
        .map((message) => message.open),
    )
    .toEqual([true, false])

  await test.step('also on a page that scrolls', async () => {
    await page.setViewportSize({ width: 412, height: 839 })
    await goTo(page, 'Settings')
    await page.locator('[data-section-link="queue"]').tap()
    const input = page.locator('[data-field="parallel-jobs"] input')
    await input.evaluate((node) => node.scrollIntoView({ block: 'end' }))
    await input.tap()
    await expect(input).toBeFocused()
    await page.setViewportSize({ width: 412, height: 200 })
    // Less than 1: the scroll can leave a fraction of a pixel.
    await expect(input).toBeInViewport({ ratio: 0.95 })
  })
  expect(app.violations).toEqual([])
})

test('in a browser there is nothing of the app but the list of phones', async ({
  page,
  request,
}) => {
  await page.goto(reframe.url)
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(page.locator('[data-action="switch-server"]')).toHaveCount(0)
  await signIn(page)
  await more(page).tap()
  await expect(sheet(page).locator('[data-action="help"]')).toBeVisible()
  await expect(page.locator('[data-action="switch-server"]')).toHaveCount(0)
  await sheet(page).getByRole('button', { name: 'Close' }).tap()

  await goTo(page, 'Presets')
  const downloaded = page.waitForEvent('download')
  await page.locator('.preset-details__export').tap()
  const download = await downloaded
  expect(download.suggestedFilename()).toMatch(/\.json$/)
  expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toHaveProperty('presets')

  await openNotificationSettings(page)
  await expect(page.locator('[data-field="phone-notifications"]')).toHaveCount(0)
  await expect(page.locator('[data-field="phones"]')).toContainText(
    'No phone gets notifications from this server. Turn them on in the Reframe app for Android.',
  )

  // A phone that registered itself elsewhere.
  const info = await request.get(`${reframe.url}/api/push`, { headers: auth() })
  const { public_key: key } = (await info.json()) as { public_key: string }
  const registered = await request.post(`${reframe.url}/api/push/devices`, {
    headers: auth(),
    data: {
      name: 'Other phone',
      endpoint: `${push.url}/send/other`,
      p256dh: key,
      auth: 'AAAAAAAAAAAAAAAAAAAAAA',
    },
  })
  expect(registered.status()).toBe(201)
  await page.reload()
  const listed = page.locator('[data-phone]')
  await expect(listed).toContainText('Other phone')
  await listed.getByRole('button', { name: 'Send a test to Other phone' }).tap()
  await expect(listed).toContainText('Last message sent')
  await listed.getByRole('button', { name: 'Remove Other phone' }).tap()
  await expect(listed).toHaveCount(0)
  expect(await devices(request)).toEqual([])
})
