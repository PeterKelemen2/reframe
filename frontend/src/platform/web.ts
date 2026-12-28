import { text } from '@/api/text'
import { browse } from '@/components/sources/fileBrowser'

import { createAndroidApp, nativeBridge } from './android'
import { download } from './download'
import type { Platform } from './types'

/**
 * Browser implementation, also of the page in the Android app. The server serves the UI, so the
 * backend is the page's origin.
 */
export function createWebPlatform(): Platform {
  let baseTitle: string | null = null
  const native = nativeBridge()
  const app = native === null ? null : createAndroidApp(native)

  return {
    kind: 'web',

    backend() {
      return Promise.resolve({ baseUrl: window.location.origin })
    },

    async pickFiles({ multiple, filters }) {
      return (await browse({ mode: 'files', multiple, filters })) ?? []
    },

    async pickFolder(options) {
      const chosen = await browse({ mode: 'folder', title: options?.title })
      return chosen?.[0] ?? null
    },

    async pickSavePath({ defaultPath }) {
      const chosen = await browse({ mode: 'save', defaultPath })
      return chosen?.[0] ?? null
    },

    onFilesDropped() {
      // Browsers do not expose real file paths on drop.
      return () => {}
    },

    revealInFolder() {
      return null
    },

    openExternal(target) {
      window.open(target, '_blank', 'noopener,noreferrer')
      return Promise.resolve()
    },

    canPlayVideo() {
      return Promise.resolve(true)
    },

    async notify(title, body) {
      // The app shows the server's push messages itself.
      if (app !== null || typeof Notification === 'undefined') return
      const permission =
        Notification.permission === 'default'
          ? await Notification.requestPermission()
          : Notification.permission
      if (permission !== 'granted') return
      const notification = new Notification(title, { body })
      notification.addEventListener('click', () => window.focus())
    },

    setTaskbarProgress(value, label) {
      baseTitle ??= document.title
      document.title =
        value === null || label === null
          ? baseTitle
          : text('app.progressTitle', { progress: label, title: baseTitle })
    },

    async saveFile(blob, name) {
      if (app?.has('save')) return app.save(blob, name)
      download(blob, name)
      return 'saved'
    },

    desktop: null,
    app,
  }
}
