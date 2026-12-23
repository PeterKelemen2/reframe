import Slider from 'primevue/slider'

interface SliderInstance {
  $el: HTMLElement
  $emit(event: 'change', value: unknown): void
  dragging: boolean
  /** The left end of the track on the page, from which a drag works out its value. */
  initX: number
  value: number | number[]
  writeValue(value: unknown, event: Event): void
}

type Handler = (this: SliderInstance, event: Event, index?: number) => void

interface SliderOptions {
  methods: { onDragStart: Handler; onDrag: Handler; onDragEnd: Handler }
  mounted?: (this: SliderInstance) => void
}

/** The finger on a handle. */
interface Grab {
  x: number
  y: number
  value: number | number[]
  /** It went sideways: it moves the value until it is lifted. */
  moving: boolean
}

/** A finger that rests moves by a few px, and its first px say little about where it goes. */
const SLOP = 8

function touchesOf(event: Event): TouchList | null {
  return 'touches' in event ? (event as TouchEvent).touches : null
}

/**
 * Lets a finger scroll the page from the handle of a PrimeVue Slider, whose `touch-action` leaves
 * up and down to the browser (`main.css`): only a sideways drag moves the value, from where it
 * was, and a tap changes nothing. A touch that the browser takes puts the value back. The mouse
 * and the keyboard are left to PrimeVue. For horizontal sliders. Call it before the first Slider
 * is created; returns the function that removes it.
 */
export function installSliderTouch(): () => void {
  const options = Slider as unknown as SliderOptions
  const { methods } = options
  const { onDragStart, onDrag, onDragEnd } = methods
  let grab: Grab | null = null

  function letGo(slider: SliderInstance): void {
    grab = null
    slider.dragging = false
    slider.$el.setAttribute('data-p-sliding', 'false')
  }

  methods.onDragStart = function (event, index) {
    const touches = touchesOf(event)
    if (touches !== null && touches.length > 1) return
    onDragStart.call(this, event, index)
    const touch = touches?.[0]
    if (touch === undefined || !this.dragging) return
    const handle = (event.currentTarget as HTMLElement).getBoundingClientRect()
    // PrimeVue puts the handle's middle under the finger: the track moves by what is between them.
    this.initX += touch.clientX - (handle.left + handle.width / 2)
    grab = { x: touch.clientX, y: touch.clientY, value: this.value, moving: false }
  }

  methods.onDrag = function (event) {
    const touches = touchesOf(event)
    const touch = touches?.[0]
    if (touches === null || touch === undefined) {
      onDrag.call(this, event)
      return
    }
    if (grab === null) return
    if (!grab.moving) {
      const across = Math.abs(touch.clientX - grab.x)
      const along = Math.abs(touch.clientY - grab.y)
      if (touches.length === 1 && Math.max(across, along) < SLOP) return
      // Two fingers zoom the page, one that goes up or down scrolls it.
      if (touches.length > 1 || across <= along) {
        letGo(this)
        return
      }
      grab.moving = true
    }
    onDrag.call(this, event)
  }

  methods.onDragEnd = function (event) {
    if (touchesOf(event) !== null && grab?.moving !== true) {
      letGo(this)
      return
    }
    grab = null
    onDragEnd.call(this, event)
  }

  options.mounted = function () {
    this.$el.addEventListener('touchcancel', (event) => {
      if (grab === null) return
      const { value, moving } = grab
      letGo(this)
      if (!moving) return
      this.writeValue(value, event)
      this.$emit('change', value)
    })
  }

  return () => {
    Object.assign(methods, { onDragStart, onDrag, onDragEnd })
    delete options.mounted
  }
}
