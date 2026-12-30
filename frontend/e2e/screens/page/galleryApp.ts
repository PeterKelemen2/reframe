/* oxlint-disable unicorn/consistent-function-scoping, oxc/no-map-spread -- the function is copied into the page alone */
import type { PictureRecord, State } from '../types'

/** The script of the gallery page. It is copied into the page, so everything it uses is inside. */
export function galleryApp(): void {
  const state = JSON.parse(document.querySelector('#state')!.textContent) as State
  const PROJECTS = [
    ['desktop', 'Desktop'],
    ['phone', 'Phone'],
    ['tablet', 'Tablet'],
    ['compact', 'Desktop, compact'],
    ['sandbox', 'Components'],
  ] as const
  // The worst first: a screen shows the worst status of its pictures.
  const ORDER = ['failed', 'changed', 'slight', 'new', 'same']
  const parts = {
    header: document.querySelector('header')!,
    nav: document.querySelector('nav')!,
    main: document.querySelector('main')!,
    dialog: document.querySelector('dialog')!,
  }

  function make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Partial<HTMLElementTagNameMap[K]> = {},
    ...children: (Node | string)[]
  ): HTMLElementTagNameMap[K] {
    const element = Object.assign(document.createElement(tag), props)
    element.append(...children)
    return element
  }

  const name = (record: PictureRecord): string =>
    `${record.project}-${record.theme}-${record.id}.png`
  const file = (part: string, record: PictureRecord): string =>
    // The time keeps the browser from showing an older picture of the same name.
    `${part}/${encodeURIComponent(name(record))}?${encodeURIComponent(record.takenAt)}`
  const differs = (record: PictureRecord): boolean => record.status !== 'same'
  const compared = (record: PictureRecord): boolean =>
    record.status === 'changed' || record.status === 'slight'

  interface View {
    q: string
    project: string
    theme: string
    changed: boolean
    at: string
  }

  function readView(): View {
    const params = new URLSearchParams(location.hash.slice(1))
    const some = state.records.some((record) => compared(record) || record.status === 'failed')
    return {
      q: params.get('q') ?? '',
      project: params.get('project') ?? '',
      theme: params.get('theme') ?? '',
      changed: params.has('changed') ? params.get('changed') === '1' : some,
      at: params.get('at') ?? '',
    }
  }

  function hash(view: View): string {
    const params = new URLSearchParams()
    for (const key of ['q', 'project', 'theme', 'at'] as const) {
      if (view[key] !== '') params.set(key, view[key])
    }
    params.set('changed', view.changed ? '1' : '0')
    return `#${params}`
  }

  let view = readView()
  let shown: PictureRecord[] = []

  function go(change: Partial<View>): void {
    view = { ...view, ...change }
    history.replaceState(null, '', hash(view))
    draw()
  }

  function matching(): PictureRecord[] {
    const words = view.q.toLowerCase().split(/\s+/).filter(Boolean)
    return state.records.filter(
      (record) =>
        words.every((word) => `${record.id} ${record.group}`.toLowerCase().includes(word)) &&
        (view.project === '' || record.project === view.project) &&
        (view.theme === '' || record.theme === view.theme) &&
        (!view.changed || differs(record)),
    )
  }

  function worst(records: PictureRecord[]): string {
    return ORDER.find((status) => records.some((record) => record.status === status)) ?? 'same'
  }

  function groupBy(records: PictureRecord[], key: 'group' | 'id'): Map<string, PictureRecord[]> {
    const groups = new Map<string, PictureRecord[]>()
    for (const record of records) {
      groups.set(record[key], [...(groups.get(record[key]) ?? []), record])
    }
    return groups
  }

  function drawHeader(): void {
    const newest = state.records
      .map((record) => record.takenAt)
      .toSorted()
      .at(-1)
    const last = state.records.find((record) => record.takenAt === newest)
    const count = (status: string) =>
      state.records.filter((record) => record.status === status).length
    const info = [
      `${state.records.length} pictures`,
      ...ORDER.filter((status) => count(status) > 0).map((status) => `${count(status)} ${status}`),
      last ? `commit ${last.commit}${last.dirty ? ' with uncommitted changes' : ''}` : '',
      last ? new Date(last.takenAt).toLocaleString() : '',
      last?.browser ?? '',
    ]
    const search = make('input', { type: 'search', value: view.q, placeholder: 'Filter' })
    search.setAttribute('aria-label', 'Filter')
    search.addEventListener('input', () => go({ q: search.value }))
    const select = (label: string, key: 'project' | 'theme', options: (readonly string[])[]) => {
      const box = make(
        'select',
        {},
        make('option', { value: '' }, label),
        ...options.map(([value = '', text = '']) => make('option', { value }, text)),
      )
      box.value = view[key]
      box.setAttribute('aria-label', label)
      box.addEventListener('change', () => go({ [key]: box.value }))
      return box
    }
    const changed = make('input', { type: 'checkbox', checked: view.changed })
    changed.addEventListener('change', () => go({ changed: changed.checked }))
    const form = make(
      'form',
      {},
      search,
      select(
        'Every size',
        'project',
        PROJECTS.filter(([id]) => state.records.some((record) => record.project === id)),
      ),
      select('Light and dark', 'theme', [
        ['light', 'Light'],
        ['dark', 'Dark'],
      ]),
      make('label', {}, changed, ' Only what changed'),
    )
    form.addEventListener('submit', (event) => event.preventDefault())
    parts.header.replaceChildren(
      make('h1', {}, 'Reframe screens'),
      make('span', { className: 'info' }, info.filter(Boolean).join(' · ')),
      form,
    )
  }

  function link(at: string, text: string, status: string): HTMLAnchorElement {
    const item = make('a', { href: hash({ ...view, at }) }, text)
    if (status !== 'same') {
      item.append(make('span', { className: `status ${status}` }, status))
    }
    if (view.at === at) item.setAttribute('aria-current', 'true')
    item.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return
      event.preventDefault()
      go({ at: view.at === at ? '' : at })
      parts.main.scrollTop = 0
    })
    return item
  }

  function drawNav(records: PictureRecord[]): void {
    const items = [...groupBy(records, 'group')].flatMap(([group, inGroup]) => [
      make('h2', {}, link(`group:${group}`, group, 'same')),
      ...[...groupBy(inGroup, 'id')].map(([id, one]) => link(id, id, worst(one))),
    ])
    parts.nav.replaceChildren(...items)
  }

  function image(part: string, record: PictureRecord): HTMLImageElement {
    return make('img', {
      loading: 'lazy',
      width: record.width,
      height: record.height,
      alt: `${record.id}, ${record.project}, ${record.theme}, ${part}`,
      src: file(part, record),
    })
  }

  function figure(record: PictureRecord): HTMLElement {
    const caption = make(
      'figcaption',
      {},
      record.theme === 'light' ? 'Light' : 'Dark',
      make('span', { className: record.status }, record.status),
    )
    if (record.cut) caption.append(make('span', { className: 'changed' }, 'cut: too long'))
    const box = make('figure', {}, caption)
    if (record.width > 0) box.style.maxWidth = `${record.width}px`
    if (record.status === 'failed') {
      box.append(make('pre', {}, record.error ?? 'failed'))
      return box
    }
    const shot = make('button', { className: 'shot', type: 'button' })
    shot.setAttribute('aria-label', `${name(record)} in full size`)
    let part = 'now'
    shot.addEventListener('click', () => open(shown.indexOf(record), part))
    const range = make('input', { type: 'range', min: '0', max: '100', value: '50', hidden: true })
    range.setAttribute('aria-label', 'Before and now')
    range.addEventListener('input', () => shot.style.setProperty('--at', `${range.value}%`))
    const show = (wanted: string): void => {
      part = wanted === 'slider' ? 'now' : wanted
      range.hidden = wanted !== 'slider'
      const picture = image(part, record)
      picture.addEventListener('load', () => {
        shot.classList.toggle('long', shot.scrollHeight > shot.clientHeight + 4)
      })
      shot.replaceChildren(picture)
      if (wanted === 'slider') {
        const over = image('before', record)
        over.className = 'over'
        shot.append(over)
      }
      for (const button of caption.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.value === wanted))
      }
    }
    if (compared(record)) {
      const choices = [
        ['before', 'Before'],
        ['now', 'Now'],
      ]
      if (record.status === 'changed') choices.push(['diff', 'Difference'])
      choices.push(['slider', 'Slider'])
      for (const [value = '', text = ''] of choices) {
        const button = make('button', { type: 'button', value }, text)
        button.addEventListener('click', () => show(value))
        caption.append(button)
      }
    }
    show('now')
    box.append(shot, range)
    return box
  }

  function drawMain(records: PictureRecord[]): void {
    const wanted = records.filter(
      (record) => view.at === '' || record.id === view.at || `group:${record.group}` === view.at,
    )
    shown = []
    const sections = [...groupBy(wanted, 'group').values()]
      .flatMap((inGroup) => [...groupBy(inGroup, 'id')])
      .map(([id, ofScreen]) => {
        const section = make('section', {}, make('h2', {}, id))
        for (const [project, title] of PROJECTS) {
          const pair = ofScreen
            .filter((record) => record.project === project)
            .toSorted((a, b) => b.theme.localeCompare(a.theme))
          if (pair.length === 0) continue
          shown.push(...pair)
          section.append(
            make('h3', {}, title),
            make('div', { className: `pair ${project}` }, ...pair.map(figure)),
          )
        }
        return section
      })
    const none = view.changed ? 'Nothing changed.' : 'No picture matches.'
    parts.main.replaceChildren(...(sections.length > 0 ? sections : [make('p', {}, none)]))
  }

  let current = -1
  function open(index: number, part = 'now'): void {
    const record = shown[index]
    if (record === undefined || record.status === 'failed') return
    current = index
    const picture = image(part, record)
    picture.loading = 'eager'
    const place = `${index + 1} of ${shown.length} · ${record.id} · ${record.project} · ${record.theme} · ${part}`
    parts.dialog.replaceChildren(make('p', {}, `${place} · ← → Esc`), picture)
    if (!parts.dialog.open) parts.dialog.showModal()
    parts.dialog.scrollTop = 0
  }

  parts.dialog.addEventListener('click', () => parts.dialog.close())
  parts.dialog.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (step === undefined) return
    event.preventDefault()
    let next = current + step
    while (shown[next]?.status === 'failed') next += step
    open(next)
  })
  window.addEventListener('hashchange', () => {
    view = readView()
    drawHeader()
    draw()
  })

  function draw(): void {
    const records = matching()
    drawNav(records)
    drawMain(records)
  }
  drawHeader()
  draw()
}
