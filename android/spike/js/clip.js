// Encodes a preview clip as H.264 from the request that the page sent (window.clipBody), plays it.
const body = JSON.parse(window.clipBody)
body.job.video = {
  ...body.job.video, encoder: 'libx264', bit_depth: 8, profile: 'high', preset: 'veryfast', advanced: {},
}
const post = await window.of('/api/preview/clip', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
if (!post.ok) return await post.text()
const task = await post.json()
let state
for (let i = 0; i < 40; i++) {
  state = await (await window.of(`/api/tasks/${task.task_id ?? task.id}`)).json()
  if (!['pending', 'running'].includes(state.state)) break
  await new Promise((done) => setTimeout(done, 500))
}
const id = state.result?.id ?? state.result?.clip_id
if (!id) return { task, state }
const link = await (await window.of(`/api/preview/clips/${id}/link`)).json()
const video = document.createElement('video')
video.muted = true
video.src = link.url
document.body.append(video)
await video.play().catch((error) => String(error))
await new Promise((done) => setTimeout(done, 1500))
const seen = [video.videoWidth, video.videoHeight, video.currentTime, video.error?.message ?? null, state.result]
video.remove()
return seen
