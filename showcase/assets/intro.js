// The opening, once per visit: the mark grows tick by tick, the highlighter
// sweeps behind the name, then the name flies into the header and the page's
// own opening plays. A click or any key skips it. Loaded in <head>, so the page
// never shows before it.
;(() => {
  const root = document.documentElement
  try {
    if (sessionStorage.getItem('clip-intro')) return
    sessionStorage.setItem('clip-intro', '1')
  } catch (e) { return }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  root.classList.add('intro')

  const HOLD_MS = 1500
  document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.createElement('div')
    overlay.className = 'intro-overlay'
    overlay.setAttribute('role', 'presentation')
    overlay.innerHTML = '<div class="intro-stack"><div class="intro-brand"><span class="mark" aria-hidden="true"><i></i><i></i><i></i><i></i></span>' +
      '<span class="hl" data-ink="C.L.I.P">C.L.I.P</span></div><p class="intro-sub">Cognitive Learning Intelligence Platform</p></div>'
    document.body.append(overlay)
    const brand = overlay.querySelector('.intro-brand')
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.querySelector('.hl').classList.add('on')))

    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      removeEventListener('keydown', finish)
      const target = document.querySelector('.site-header .wordmark')
      overlay.classList.add('leave')
      if (target && target.getBoundingClientRect().width) {
        // Fly the brand onto the header's wordmark: same proportions, so the
        // font sizes give the scale.
        const from = brand.getBoundingClientRect()
        const to = target.getBoundingClientRect()
        const scale = parseFloat(getComputedStyle(target).fontSize) / parseFloat(getComputedStyle(brand).fontSize)
        brand.classList.add('fly')
        const dy = to.top + to.height / 2 - (from.top + (from.height * scale) / 2)
        brand.style.transform = `translate(${to.left - from.left}px, ${dy}px) scale(${scale})`
      }
      setTimeout(() => {
        root.classList.remove('intro')
        root.classList.add('intro-done')
        overlay.remove()
        dispatchEvent(new Event('clip:intro-done'))
      }, 680)
    }
    const timer = setTimeout(finish, HOLD_MS)
    overlay.addEventListener('click', finish)
    addEventListener('keydown', finish)
  })
})()
