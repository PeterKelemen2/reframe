import type { State } from './types.ts'

// Loaded at run time and never followed by this program's type check: it needs the DOM library.
const APP_MODULE = './page/galleryApp.ts'

const STYLE = `
:root { color-scheme: light dark; --line: light-dark(#d5dae1, #333c49); --soft: light-dark(#f3f5f8, #171c24);
  --text: light-dark(#1b2330, #e6e9ee); --muted: light-dark(#5b6675, #9aa5b4); --mark: light-dark(#1f5fc4, #7fb0ff);
  --changed: light-dark(#b45309, #fbbf24); --failed: light-dark(#c22b2b, #ff8a8a); --new: light-dark(#157347, #5dd39e) }
* { box-sizing: border-box }
body { margin: 0; font: 15px/1.45 system-ui, sans-serif; color: var(--text); background: light-dark(#fff, #0e1218);
  display: grid; grid-template: auto 1fr / 17rem 1fr; height: 100vh }
header { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; align-items: center;
  padding: .6rem 1rem; border-bottom: 1px solid var(--line) }
h1 { font-size: 1rem; margin: 0 } .info { color: var(--muted); font-size: .85rem }
header form { display: flex; flex-wrap: wrap; gap: .5rem .9rem; align-items: center; margin-left: auto }
input[type=search], select, button { font: inherit; color: inherit; background: var(--soft);
  border: 1px solid var(--line); border-radius: 7px; padding: .25rem .6rem }
button { cursor: pointer } button[aria-pressed=true] { border-color: var(--mark); color: var(--mark) }
:focus-visible { outline: 2px solid var(--mark); outline-offset: 2px }
nav { overflow: auto; border-right: 1px solid var(--line); padding: .5rem }
nav h2 { font-size: .8rem; color: var(--muted); margin: .9rem .5rem .2rem }
nav a { display: flex; justify-content: space-between; gap: .5rem; padding: .2rem .5rem; border-radius: 6px;
  color: inherit; text-decoration: none; overflow-wrap: anywhere }
nav a:hover { background: var(--soft) } nav a[aria-current] { background: var(--soft); color: var(--mark) }
.status { font-size: .8rem } .changed { color: var(--changed) } .slight { color: var(--changed); opacity: .8 }
.failed { color: var(--failed) } .new { color: var(--new) } .same { color: var(--muted) }
main { overflow: auto; padding: 1rem } main > section { margin-bottom: 2.5rem }
main h2 { font-size: 1.15rem; margin: 0 0 .5rem } main h3 { font-size: .9rem; color: var(--muted); margin: 1rem 0 .4rem }
.pair { display: flex; flex-wrap: wrap; gap: 1rem; align-items: flex-start }
figure { margin: 0; flex: 1 1 20rem; max-width: 1280px; min-width: 0 }
.phone figure { flex: 0 1 412px } .tablet figure { flex: 0 1 820px }
figcaption { display: flex; flex-wrap: wrap; gap: .4rem .6rem; align-items: center; font-size: .85rem; margin-bottom: .35rem }
figcaption button { padding: .05rem .5rem; font-size: .8rem }
.shot { display: block; position: relative; width: 100%; padding: 0; border-radius: 0; overflow: hidden; background: none;
  max-height: 75vh; cursor: zoom-in }
.shot img { display: block; width: 100%; height: auto }
.shot.long::after { content: 'Longer: click to see all'; position: absolute; inset: auto 0 0; padding: 1.5rem 0 .4rem;
  font-size: .8rem; color: #fff; background: linear-gradient(transparent, #000c) }
.over { position: absolute; inset: 0; clip-path: inset(0 calc(100% - var(--at, 50%)) 0 0) }
input[type=range] { width: 100% }
pre { white-space: pre-wrap; overflow-wrap: anywhere; padding: .7rem; border: 1px solid var(--failed); margin: 0; font-size: .8rem }
dialog { width: 100vw; height: 100vh; max-width: none; max-height: none; border: 0; padding: 0; background: #0b0e13; color: #fff }
dialog img { display: block; margin: 0 auto; max-width: 100% }
dialog p { position: sticky; top: 0; margin: 0; padding: .4rem 1rem; background: #0b0e13e0; font-size: .85rem; z-index: 1 }
@media (width < 50rem) { body { grid-template: auto auto 1fr / 1fr } nav { max-height: 30vh; border-right: 0; border-bottom: 1px solid var(--line) } }
`

/** The page of the pictures: one file that a browser opens from the disk. */
export async function galleryPage(state: State): Promise<string> {
  const { galleryApp } = (await import(APP_MODULE)) as { galleryApp: () => void }
  // In a script element `<` could end it.
  const data = JSON.stringify(state).replaceAll('<', '\\u003c')
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Reframe screens</title>
<style>${STYLE}</style>
<header></header><nav aria-label="Screens"></nav><main tabindex="-1"></main><dialog></dialog>
<script type="application/json" id="state">${data}</script>
<script>(${galleryApp.toString()})()</script>
</html>
`
}
