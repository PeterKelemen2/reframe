// From a page without a CSP: each way to reach another server. BASE is replaced by cdp's caller.
const base = 'BASE'
const image = await new Promise((done) => {
  const img = new Image()
  img.onload = () => done('loaded')
  img.onerror = () => done('error')
  img.src = `${base}/favicon.svg?${Math.random()}`
})
const fetched = await fetch(`${base}/api/health`, { mode: 'no-cors' }).then(
  () => 'answered',
  (error) => String(error),
)
const socket = await new Promise((done) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/api/events`)
  ws.onopen = () => done('open')
  ws.onerror = () => done('error')
  ws.onclose = (event) => done(`closed ${event.code}`)
})
return { base, image, fetched, socket }
