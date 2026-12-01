// The opening, once per visit: a checkpoint's answers land in the mark's four
// bars, right, partly right and wrong, then settle into the logo; the
// highlighter sweeps behind the name, and the name flies into the header so the
// page's own opening plays. A click or any key skips it. Loaded in <head>, so
// the page never shows before it.
;(() => {
  const root = document.documentElement
  try {
    if (sessionStorage.getItem('clip-intro')) return
    sessionStorage.setItem('clip-intro', '1')
  } catch (e) { return }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  root.classList.add('intro')

  const HOLD_MS = 1750
  const SETTLE_MS = 880
  // One column per bar, bottom first: r right, p partly right, w wrong. The
  // number is when the answer lands, in the order a class would answer.
  const ANSWERS = [
    [['r', 0], ['p', 5]],
    [['r', 2], ['r', 6], ['w', 9]],
    [['r', 1], ['p', 4], ['r', 8]],
    [['r', 3], ['r', 7], ['p', 10], ['r', 11]],
  ]
  document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.createElement('div')
    overlay.className = 'intro-overlay'
    overlay.setAttribute('role', 'presentation')
    const bars = ANSWERS.map((col) => '<i>' + col.map(([kind, n]) => `<b class="${kind}" style="--n:${n}"></b>`).join('') + '</i>').join('')
    overlay.innerHTML = `<div class="intro-stack"><div class="intro-brand"><span class="mark" aria-hidden="true">${bars}</span>` +
      '<span class="hl" data-ink="C.L.I.P">C.L.I.P</span></div><p class="intro-sub">Cognitive Learning Intelligence Platform</p></div>'
    document.body.append(overlay)
    const brand = overlay.querySelector('.intro-brand')
    requestAnimationFrame(() => requestAnimationFrame(() => overlay.querySelector('.hl').classList.add('on')))
    const settle = setTimeout(() => overlay.querySelector('.mark').classList.add('settled'), SETTLE_MS)

    let done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(settle)
      overlay.querySelector('.mark').classList.add('settled')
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
