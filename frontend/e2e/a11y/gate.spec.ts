import { watchConsole } from '../support/console'
import { stopSharedBuildServers } from '../support/builds'
import { inShard } from '../support/shard'
import { expect, test } from '../support/test'
import { asKnown, checkScreen, compare, preparePage } from './gate'
import { known as pictureKnown } from './known/picture'
import { known as shellKnown } from './known/shell'
import { known as tracksKnown } from './known/tracks'
import { screens as buildScreens } from './screens/builds'
import { screens as phoneScreens } from './screens/phone'
import { screens as pictureScreens } from './screens/picture'
import { screens as shellScreens } from './screens/shell'
import { screens as tracksScreens } from './screens/tracks'
import type { Browser } from './types'

const SCREENS = [
  ...shellScreens,
  ...pictureScreens,
  ...tracksScreens,
  ...phoneScreens,
  ...buildScreens,
]
const KNOWN = [...shellKnown, ...pictureKnown, ...tracksKnown]

test('every screen id is unique and every known entry names a screen', () => {
  const ids = SCREENS.map((screen) => screen.id)
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])
  const areaOf = new Map(SCREENS.map((screen) => [screen.id, screen.area]))
  const lists = { shell: shellKnown, picture: pictureKnown, tracks: tracksKnown }
  const misplaced = Object.entries(lists).flatMap(([area, entries]) =>
    entries.filter((entry) => areaOf.get(entry.screen) !== area).map((entry) => entry.screen),
  )
  expect(misplaced, 'known entries of a screen another area owns, or of no screen').toEqual([])
})

test.afterAll(stopSharedBuildServers)

for (const screen of SCREENS.filter((_, position) => inShard(position))) {
  test(`a11y gate: ${screen.area} ${screen.id}`, async ({ page, isMobile }, info) => {
    test.skip(screen.layout === 'phone' && !isMobile, 'only the phone layout has this screen')
    test.setTimeout(300_000)
    const messages = watchConsole(page)
    await preparePage(page)
    await screen.setup(page)
    const found = await checkScreen(page, screen)
    const { unlisted, gone } = compare(
      found,
      KNOWN.filter((entry) => entry.screen === screen.id),
      info.project.name as Browser,
    )
    expect(unlisted.map(asKnown), `${screen.id}: findings not in known/${screen.area}.ts`).toEqual(
      [],
    )
    expect(
      gone.map((entry) => JSON.stringify(entry)),
      `${screen.id}: known findings that no longer happen (remove them from known/${screen.area}.ts)`,
    ).toEqual([])
    expect(
      messages.filter((message) => !screen.console?.test(message)),
      `${screen.id}: written to the console`,
    ).toEqual([])
  })
}
