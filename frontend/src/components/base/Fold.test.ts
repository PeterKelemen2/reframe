import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { foldsAround, useRowFold } from './fold'
import Section from './Section.vue'

/** jsdom has no animations and no layout: each `animate` waits for the test to finish it. */
function fakeAnimations() {
  const made: { target: Element; frames: Keyframe[]; own: EventTarget }[] = []
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
    const own = Object.assign(new EventTarget(), {
      cancel: () => own.dispatchEvent(new Event('cancel')),
    })
    made.push({ target: this, frames, own })
    return own as unknown as Animation
  } as unknown as typeof HTMLElement.prototype.animate
  return {
    made,
    finish: () => made.splice(0).forEach(({ own }) => own.dispatchEvent(new Event('finish'))),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLElement.prototype, 'animate')
  document.body.replaceChildren()
})

function section() {
  return mount(Section, {
    props: { title: 'Advanced', collapsible: true, collapsed: false },
    slots: { default: '<p>Options</p>' },
    global: { stubs: { transition: false } },
    attachTo: document.body,
  })
}

describe('a section that folds', () => {
  it('stays in sight until its animation ends, then says that it is folded', async () => {
    const { made, finish } = fakeAnimations()
    const wrapper = section()
    expect(made).toHaveLength(0)
    await wrapper.setProps({ collapsed: true })
    const body = wrapper.get<HTMLElement>('.rf-section__body').element
    expect(made.map(({ target, frames }) => [target, frames[1]?.height])).toEqual([[body, '0px']])
    expect(body.style.display).toBe('')
    expect(wrapper.emitted('folded')).toBeUndefined()
    finish()
    await nextTick()
    expect(body.style.display).toBe('none')
    expect(wrapper.emitted('folded')).toHaveLength(1)
  })

  it('is in its place once the folds around it have ended', async () => {
    const { finish } = fakeAnimations()
    const wrapper = section()
    await wrapper.setProps({ collapsed: true })
    await wrapper.setProps({ collapsed: false })
    let settled = false
    const waiting = foldsAround(wrapper.get('p').element).then(() => (settled = true))
    await nextTick()
    expect(settled).toBe(false)
    finish()
    await waiting
    expect(wrapper.get<HTMLElement>('.rf-section__body').element.style.display).toBe('')
  })

  it('folds at once where the user asks for less motion', async () => {
    const { made } = fakeAnimations()
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const wrapper = section()
    await wrapper.setProps({ collapsed: true })
    vi.unstubAllGlobals()
    expect(made).toHaveLength(0)
    expect(wrapper.get<HTMLElement>('.rf-section__body').element.style.display).toBe('none')
  })
})

describe('the rows under a heading', () => {
  it('leave the list after they folded; opened meanwhile, they leave first', () => {
    const { made, finish } = fakeAnimations()
    const rows = [document.createElement('li'), document.createElement('li')]
    const { folding, shut } = useRowFold(() => rows)
    const remove = vi.fn<() => void>()
    shut('Films', remove)
    expect([folding.value, made.length, remove.mock.calls.length]).toEqual(['Films', 2, 0])
    finish()
    expect([folding.value, remove.mock.calls.length]).toEqual([null, 1])
  })

  it('leave at once without animations', () => {
    const remove = vi.fn<() => void>()
    const { folding, shut } = useRowFold(() => [document.createElement('li')])
    shut('Films', remove)
    expect([folding.value, remove.mock.calls.length]).toEqual([null, 1])
  })
})
