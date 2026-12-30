import { keepSharedBuildServersIn, stopSharedBuildServers } from '../support/builds'
import { test } from '../support/test'
import { photograph, prepareShot } from './capture'
import { projectsOf, SHOTS, THEMES } from './catalogue'

// scripts/screenshots.sh removes what a killed run leaves there.
keepSharedBuildServersIn('/tmp/reframe-screens-builds-')
test.afterAll(stopSharedBuildServers)

for (const shot of SHOTS) {
  const tag = projectsOf(shot).map((project) => `@${project}`)
  const annotation = { type: 'group', description: shot.group }
  test(shot.id, { tag, annotation }, async ({ page }, info) => {
    const messages = await prepareShot(page)
    await photograph(page, info, shot, shot.themes ?? THEMES, messages)
  })
}
