const probe = document.createElement('div')
probe.style.cssText =
  'position:fixed;top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom);left:env(safe-area-inset-left);right:env(safe-area-inset-right)'
document.body.append(probe)
const s = getComputedStyle(probe)
const safe = [s.top, s.right, s.bottom, s.left]
probe.remove()
return { safe, inner: [innerWidth, innerHeight], visual: Math.round(visualViewport.height), top: Math.round(visualViewport.offsetTop), focus: document.activeElement?.tagName, type: screen.orientation.type }
