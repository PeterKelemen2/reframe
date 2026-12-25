// What of the page works: the API, an image, a frame of a video, a clip's bytes, the live progress.
const out = { url: location.origin }
const wait = (promise, ms = 15000) =>
  Promise.race([promise, new Promise((done) => setTimeout(() => done('timeout'), ms))])
const note = async (name, make) => {
  try {
    out[name] = await wait(make())
  } catch (error) {
    out[name] = String(error)
  }
}
const image = (src) =>
  new Promise((done) => {
    const img = new Image()
    img.onload = () => done(`${img.naturalWidth}x${img.naturalHeight}`)
    img.onerror = () => done('image error')
    img.src = src
  })
await note('fetch', async () => (await fetch('/api/health')).status)
await note('login', async () => {
  const status = await (await fetch('/api/auth/status')).json()
  return status.authenticated
})
await note('icon', () => image(`/favicon.svg?${Math.random()}`))
await note('sources', async () => {
  const answer = await fetch('/api/sources')
  const list = await answer.json()
  out.source = Array.isArray(list) ? list[0]?.id : list.sources?.[0]?.id
  return answer.status
})
if (out.source) {
  await note('frame', async () => {
    const answer = await fetch('/api/preview/frames', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source_id: out.source, timestamps: [1 + Math.random()] }),
    })
    const body = await answer.json()
    return answer.ok ? await image(body.frames[0].url) : answer.status
  })
}
await note(
  'socket',
  () =>
    new Promise((done) => {
      const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/events`)
      socket.onopen = () => socket.send('{"type":"auth"}')
      socket.onmessage = (event) => done(`message ${String(event.data).slice(0, 60)}`)
      socket.onerror = () => done('socket error')
      socket.onclose = (event) => done(`closed ${event.code} ${event.reason}`)
    }),
)
return out
