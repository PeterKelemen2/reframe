export interface HelpPage {
  /** The file's name without `.md`. */
  id: string
  title: string
  /** The heading of the page's group in the page list. */
  group: string
  html: string
}

/** A heading and the text up to the next one: what the search finds. */
export interface HelpSection {
  id: string
  page: string
  /** Empty for the start of the page. */
  anchor: string
  /** The page's title. */
  title: string
  heading: string
  text: string
}

export interface HelpContent {
  pages: HelpPage[]
  sections: HelpSection[]
}
