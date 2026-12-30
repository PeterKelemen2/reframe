/** The only place where the web and desktop builds differ. */
export type PlatformKind = 'web' | 'desktop'

export interface Platform {
  kind: PlatformKind
  backend(): Promise<{ baseUrl: string; token?: string }>
  /** Web: the server file-browser dialog. Desktop: the native dialog. */
  pickFiles(opts: { multiple: boolean; filters?: string[] }): Promise<string[]>
  pickFolder(opts?: { title?: string }): Promise<string | null>
  pickSavePath(opts: { defaultPath: string }): Promise<string | null>
  /** Web: no-op. Returns an unsubscribe function. */
  onFilesDropped(cb: (paths: string[]) => void): () => void
  /** Web: `null` (the action is hidden). */
  revealInFolder(path: string): Promise<void> | null
  openExternal(target: string): Promise<void>
  /**
   * `false`: a `<video>` would crash this window instead of reporting an error (a webview
   * without its media framework). Web: `true`.
   */
  canPlayVideo(): Promise<boolean>
  /** Web: the Notification API. */
  notify(title: string, body: string): Promise<void>
  /**
   * `value` is 0…1, or `null` to clear; `label` is it as the user reads it (`42%`). Web: the
   * label is shown in `document.title`.
   */
  setTaskbarProgress(value: number | null, label: string | null): void
  /** A download in the browser and on the desktop; the *Save* screen in the Android app. */
  saveFile(blob: Blob, name: string): Promise<SaveOutcome>
  /** What only the desktop shell has. Web: `null`. */
  desktop: DesktopShell | null
  /** The Android app that shows the page; `null` in a browser and on the desktop. */
  app: AppShell | null
}

/** `saved` in a browser means that its download started. */
export type SaveOutcome = 'saved' | 'cancelled' | 'busy' | 'failed'

/** What an app can offer; a message is sent only when its feature is offered. */
export type AppFeature = 'back' | 'push' | 'save' | 'servers' | 'theme'

export interface AppShell {
  /** Reactive. `false` until the app has said what it offers, which can take a while. */
  has(feature: AppFeature): boolean
  /** Shows the app's list of servers; `false`: it did not. */
  switchServer(): Promise<boolean>
  /** The app colours the icons of its bars for the theme. */
  setDark(dark: boolean): void
  /** Whether a dialog, drawer, menu or list is open: what the app's Back closes first. */
  setOverlayOpen(open: boolean): void
  /** The app's Back. `close` closes the topmost overlay and says whether there was one. */
  onBack(close: () => boolean): () => void
  /** A path that the app asks the page to show. */
  onOpen(cb: (path: string) => void): () => void
  /** The phone's push state may have changed. */
  onPushChanged(cb: () => void): () => void
  push: AppPush
}

export interface PushWay {
  id: string
  /** `null` for Google, which the page names itself. */
  name: string | null
}

export interface PushRegistration {
  name: string
  endpoint: string
  p256dh: string
  auth: string
}

/** What the app knows about notifications of the server that the page is from. */
export interface PhoneState {
  on: boolean
  device: string | null
  publicKey: string | null
  /** The one in use, for every server of the app; `null` before the first. */
  way: string | null
  /** Empty: the phone has no way to get notifications. */
  ways: PushWay[]
  /** A new address that the server does not have yet. */
  registration: PushRegistration | null
}

export type PushError =
  | 'permission_denied'
  | 'permission_blocked'
  | 'no_service'
  | 'no_answer'
  | 'failed'
  | 'busy'
  /** The user said no to another way for every server. */
  | 'cancelled'

export type PushTurnedOn =
  | { ok: true; registration: PushRegistration; device: string | null }
  | { ok: false; error: PushError }

export interface AppPush {
  /** `null`: the app did not answer. */
  state(): Promise<PhoneState | null>
  /** Asks for Android's permission first, so it can take as long as the user does. */
  turnOn(publicKey: string, way: string): Promise<PushTurnedOn>
  /** The server has the registration: from now on the phone is on. */
  registered(device: string): Promise<boolean>
  /** Forgets the registration; `true` also when it was off. */
  off(): Promise<boolean>
  openSettings(): Promise<boolean>
}

/** The server the desktop app talks to (`backend_info`). */
export interface DesktopBackend {
  baseUrl: string
  token: string
  /** `GET /api/health`'s `instance`. */
  instance: string
  /** The app started this server (its sidecar); else it is another front end's owner. */
  owned: boolean
  /** Set when the app's sidecar runs on a queue of its own: not saved, not shared. */
  privateQueue: DesktopPrivateQueue | null
}

/** Why the shared queue could not be used. */
export interface DesktopPrivateQueue {
  reason: 'otherVersion' | 'webServer' | 'lockHeld' | 'unusableToken'
  /** English text from the shell: who owns the shared queue (version, pid). */
  detail: string
}

export interface DesktopBackendError {
  message: string
  /** The sidecar log, when there is one to read. */
  log: string | null
}

/** The `backend-state` event. */
export type DesktopBackendState =
  | { state: 'starting' }
  | { state: 'ready'; info: DesktopBackend }
  | { state: 'failed'; error: DesktopBackendError }

export interface DesktopSettings {
  /** The tray icon; closing the window can then keep the app running. */
  tray: boolean
}

/** The AppImage's entry in the user's application menu (`Reframe.desktop`). */
export interface DesktopMenuEntry {
  /** The AppImage the app runs from; `null` outside one (no entry is offered). */
  appimage: string | null
  /** The app's own entry is there. */
  added: boolean
  /** Another entry of the name (an installed package's): the app adds none. */
  other: string | null
  /** The AppImage's path has a `%`, which GNOME, Xfce and Cinnamon cannot start: no entry. */
  percentInPath: boolean
}

export interface DesktopShell {
  /** Waits while the backend starts; rejects with a `DesktopBackendError`. */
  backendInfo(): Promise<DesktopBackend>
  /** Every later change: a restarted sidecar, a new owner, a failure. */
  onBackendState(cb: (state: DesktopBackendState) => void): () => void
  /** Runs the start order again after a failure. */
  retryBackend(): Promise<void>
  /** A close of the main window (or the tray's Quit); answer with `quit()` or nothing. */
  onQuitRequested(cb: () => void): () => void
  /** The page answers `onQuitRequested` from now on; before this a close quits at once. */
  quitReady(): Promise<void>
  /** Stops the app's own sidecar (its jobs end interrupted), then exits. */
  quit(): Promise<void>
  /** Keep running in the tray. */
  hideMainWindow(): Promise<void>
  /** Paths from the command line or a second launch, each once. */
  onOpenPaths(cb: (paths: string[]) => void): () => void
  settings(): Promise<DesktopSettings>
  setSettings(settings: DesktopSettings): Promise<DesktopSettings>
  /** Opens (or focuses) the detached preview window of a source. */
  openPreviewWindow(sourceId: string): Promise<void>
  menuEntry(): Promise<DesktopMenuEntry>
  /** Adds or removes the app's own entry; rejects with the shell's reason (a string). */
  setMenuEntry(add: boolean): Promise<DesktopMenuEntry>
}
