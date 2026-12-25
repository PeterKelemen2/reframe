// The page's part of Back, as F-26 could do it: it tells the app when an overlay opens or closes,
// and closes the topmost one when the app asks. The rest (history, leaving) is the app's.
const CLOSE = '.p-dialog-close-button, .p-drawer-close-button'
let open = false
const tell = () => {
  const now = document.querySelector(CLOSE) !== null
  if (now !== open) reframeSpike.postMessage(JSON.stringify({ type: 'overlay', open: (open = now) }))
}
reframeSpike.onmessage = (event) => {
  if (JSON.parse(event.data).type === 'back') [...document.querySelectorAll(CLOSE)].at(-1)?.click()
}
new MutationObserver(tell).observe(document.body, { childList: true, subtree: true })
reframeSpike.postMessage(JSON.stringify({ type: 'hello' }))
return 'ready'
