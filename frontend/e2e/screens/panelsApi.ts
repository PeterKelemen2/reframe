/** What `page/panels.ts` puts into the page, for the tests that call it. */
export interface PanelsApi {
  /**
   * The fewest pixels that a panel hides below its edge, 0 when everything shows. The fewest, so
   * that a panel whose height is limited never makes the window grow too far. `scope`: only the
   * panels of the last element that matches. A panel that did not grow with the window since the
   * last call has a limit of its own and no longer counts.
   */
  hidden(scope: string | null): number
  /** The heights on the page as one text, to see if anything moves. */
  layout(): string
  /** Whether an element is drawn as hovered though the pointer, in the top left corner, is not on it. */
  hovered(): boolean
  /** Every panel to its top; then `target` to the top of its panel. */
  scroll(target: string | null): void
  /** When the fonts and pictures are loaded, no transition runs and two frames are painted. */
  settled(): Promise<void>
}

export const PANELS_GLOBAL = '__reframePanels'
