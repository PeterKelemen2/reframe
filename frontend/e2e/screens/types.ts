export type Project = 'desktop' | 'phone' | 'tablet' | 'compact' | 'sandbox'
export type Theme = 'light' | 'dark'
export type Status = 'same' | 'slight' | 'changed' | 'new' | 'failed'

export interface PictureRecord {
  id: string
  group: string
  project: Project
  theme: Theme
  status: Status
  width: number
  height: number
  /** The window reached its limit: the picture does not show everything. */
  cut: boolean
  /** Of a failed screen. */
  error?: string
  takenAt: string
  commit: string
  /** The checkout had changes that are not in `commit`. */
  dirty: boolean
  /** What drew it: the container's image, or `host`. */
  browser: string
}

export interface State {
  version: 1
  /** What drew the pictures in `before/`. */
  beforeBrowser: string | null
  records: PictureRecord[]
}
