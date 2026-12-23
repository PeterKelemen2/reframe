import { preparePage } from '../a11y/gate'
import { screens as phoneScreens } from '../a11y/screens/phone'
import { screens as pictureScreens } from '../a11y/screens/picture'
import { screens as shellScreens } from '../a11y/screens/shell'
import { screens as tracksScreens } from '../a11y/screens/tracks'
import { sidewaysFindings } from '../support/phone'
import { inShard } from '../support/shard'
import { expect, test } from '../support/test'

// Every screen of the accessibility gate, opened once and resized: none scrolls sideways.

const SCREENS = [...shellScreens, ...pictureScreens, ...tracksScreens, ...phoneScreens]

// Two common phones, the narrowest width of WCAG 1.4.10, and a tablet, which has the rail.
const SIZES = [
  { width: 412, height: 839 },
  { width: 360, height: 800 },
  { width: 320, height: 640 },
  { width: 820, height: 1180 },
]

/** The tablet has no bar, and so no *More* sheet, and shows a filter's help beside the list. */
const NOT_ON_A_TABLET = new Set(['nav-more', 'filter-help'])

/** What lies over the page. One that a resize closed would leave nothing of it to check. */
const OVERLAYS = '.p-dialog, .p-drawer, .p-popover, .p-menu-overlay, .p-contextmenu'

const soft = expect.configure({ soft: true })

for (const screen of SCREENS.filter((_, position) => inShard(position))) {
  test(`no sideways scroll: ${screen.id}`, async ({ page }) => {
    test.setTimeout(300_000)
    await preparePage(page)
    await screen.setup(page)
    // The menu that opened the screen can still be fading out.
    await expect(page.locator('body > [class*="-leave-active"]')).toHaveCount(0)
    const open = await page.locator(OVERLAYS).count()
    for (const size of SIZES) {
      if (size.width >= 768 && NOT_ON_A_TABLET.has(screen.id)) continue
      const where = `${screen.id} at ${size.width} px`
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await page.setViewportSize(size)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await screen.reopen?.(page)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await soft(page.locator(OVERLAYS), `${where}: closed`).toHaveCount(open)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await soft.poll(() => sidewaysFindings(page), { message: `${where}: too wide` }).toEqual([])
    }
  })
}
