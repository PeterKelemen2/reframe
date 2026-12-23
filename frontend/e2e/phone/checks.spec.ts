import { openApp } from '../support/app'
import { sidewaysFindings } from '../support/phone'
import { expect, test } from '../support/test'

// The check of the other phone tests, against a page that breaks its rule on purpose.
const BROKEN = {
  'a box that pushes the page out': '.nav-bar__items { min-width: 700px }',
  'a box that scrolls inside a page that fits':
    '.app-shell__main { overflow-x: auto } .app-shell__main > main { min-width: 700px !important }',
  'content cut off by the page':
    'html, body, #app, .app-shell { overflow-x: hidden !important } .nav-bar__items { min-width: 700px }',
}

for (const [name, content] of Object.entries(BROKEN)) {
  test(`the sideways check finds ${name}`, async ({ page }) => {
    await openApp(page)
    await expect.poll(() => sidewaysFindings(page)).toEqual([])
    await page.addStyleTag({ content })
    await expect.poll(async () => (await sidewaysFindings(page)).length).toBeGreaterThan(0)
  })
}
