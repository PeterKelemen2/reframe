// What presets/format.ts does: a blob: URL behind a link with a download name.
const url = URL.createObjectURL(new Blob(['{"a":1}'], { type: 'application/json' }))
const link = document.createElement('a')
link.href = url
link.download = 'spike-preset.json'
document.body.append(link)
link.click()
link.remove()
return url
