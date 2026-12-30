/** The parts of scripts/screenshots.sh that read or change the folder of the pictures. */
import { FOLDER, keep, otherBrowser, readState } from './records.ts'

const [command, ...rest] = process.argv.slice(2)

if (command === 'keep') {
  const { kept, failed, problem } = keep(FOLDER, rest)
  if (problem !== null) {
    console.error(problem)
    process.exit(2)
  }
  const { galleryPage } = await import('./galleryPage.ts')
  const { writeFileSync } = await import('node:fs')
  writeFileSync(`${FOLDER}index.html`, await galleryPage(readState(FOLDER)))
  console.warn(`${kept} pictures kept to compare with`)
  if (failed.length > 0) {
    console.error(`Not kept, because the screen failed:\n${failed.join('\n')}`)
    process.exit(1)
  }
} else if (command === 'check-browser') {
  const problem = otherBrowser(FOLDER, rest[0] ?? '')
  if (problem !== null) {
    console.error(problem)
    process.exit(2)
  }
} else {
  console.error('cli.ts keep [ID…] | check-browser NAME')
  process.exit(2)
}
