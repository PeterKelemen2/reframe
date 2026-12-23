import type { vTooltip } from '@/components/base/tooltip'

// `setup.ts` registers the tooltip directive for every component; this types `v-tooltip` in
// templates.
declare module 'vue' {
  interface GlobalDirectives {
    vTooltip: typeof vTooltip
  }
}
