// Sends strings and ArrayBuffers of growing size; the app answers with what it got.
const answer = () => new Promise((done) => (reframeSpike.onmessage = (e) => done(e.data)))
const out = []
for (const mb of [1, 5, 10, 20, 50, 100]) {
  for (const kind of ['string', 'buffer']) {
    const size = mb * 1024 * 1024
    const got = answer()
    const start = performance.now()
    try {
      reframeSpike.postMessage(kind === 'string' ? 'a'.repeat(size) : new Uint8Array(size).fill(7).buffer)
    } catch (error) {
      out.push([kind, mb, String(error)])
      continue
    }
    const reply = await Promise.race([got, new Promise((d) => setTimeout(() => d('no answer'), 15000))])
    out.push([kind, mb, reply, Math.round(performance.now() - start)])
  }
}
return out
