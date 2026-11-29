// Motion for the showcase: reveals, the opening sequence, infographics and the
// progress bar. Everything degrades to a still, fully visible page.
;(() => {
  const root = document.documentElement
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ---------- hero headline, word by word ---------- */
  const h1 = document.querySelector('.hero h1')
  if (h1 && !h1.dataset.split) {
    h1.dataset.split = '1'
    // Words rise one by one; a highlighted phrase rises as one piece.
    const pieces = []
    h1.childNodes.forEach((n) => {
      if (n.nodeType === 3) n.textContent.trim().split(/\s+/).filter(Boolean).forEach((w) => pieces.push(w))
      else pieces.push(n.outerHTML)
    })
    h1.setAttribute('aria-label', h1.textContent.trim())
    h1.innerHTML = pieces.map((w, i) => `<span class="w" aria-hidden="true" style="--i:${i}">${w}</span>`).join(' ')
  }

  /* ---------- the highlighter ---------- */
  // In the hero it sweeps once the words are up; elsewhere as it scrolls into view.
  const strokes = [...document.querySelectorAll('.hl')].filter((el) => !el.closest('.intro-overlay'))
  const heroStroke = strokes.filter((el) => el.closest('.hero, .page-head'))
  const startHero = () => setTimeout(() => heroStroke.forEach((el) => el.classList.add('on')), still ? 0 : 1200)
  if (root.classList.contains('intro')) addEventListener('clip:intro-done', startHero, { once: true })
  else startHero()
  const later = strokes.filter((el) => !heroStroke.includes(el))
  if (still || !('IntersectionObserver' in window)) later.forEach((el) => el.classList.add('on'))
  else {
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return
      e.target.style.setProperty('--hl-delay', '.25s')
      e.target.classList.add('on')
      io.unobserve(e.target)
    }), { rootMargin: '0px 0px -15% 0px' })
    later.forEach((el) => io.observe(el))
  }
  document.querySelectorAll('.meeting .tile').forEach((t, i) => t.style.setProperty('--i', i))
  document.querySelectorAll('.lecturer-view .tick').forEach((t, i) => t.style.setProperty('--i', i))
  document.querySelectorAll('.big-strip .tick').forEach((t, i) => t.style.setProperty('--i', i))

  /* ---------- what reveals on scroll ---------- */
  const targets = [
    ['.section-head > *', ''],
    ['.page-head .wrap > *', ''],
    ['.explainer .fact', ''],
    ['.explainer .strip-hint', ''],
    ['.step .step-copy', ''],
    ['.teams-grid > div', ''],
    ['.promises li', ''],
    ['.role', ''],
    ['.number', ''],
    ['.proof-note', ''],
    ['.member', 'rv-zoom'],
    ['.feature .copy', ''],
    ['.role-intro .illo', 'rv-zoom'],
    ['.film', 'rv-zoom'],
    ['.contact .actions', ''],
  ]
  const seen = new Set()
  targets.forEach(([selector, extra]) => {
    document.querySelectorAll(selector).forEach((el) => {
      if (seen.has(el) || el.closest('.hero')) return
      seen.add(el)
      el.classList.add('rv')
      if (extra) el.classList.add(extra)
      const siblings = [...el.parentElement.children].filter((c) => c.matches(selector))
      el.style.setProperty('--i', Math.min(siblings.indexOf(el), 6))
    })
  })
  // Screens come in from the side their step puts them on.
  document.querySelectorAll('.step, .feature').forEach((block) => {
    const shot = block.querySelector('.shot')
    if (!shot) return
    const copyFirst = getComputedStyle(block.querySelector('.step-copy, .copy')).order !== '2'
    shot.classList.add('rv', copyFirst ? 'rv-right' : 'rv-left')
  })

  const show = (el) => {
    el.classList.add('in')
    if (el.matches('.number')) countUp(el.querySelector('b'))
  }
  if (still || !('IntersectionObserver' in window)) {
    document.querySelectorAll('.rv, .big-strip, .step').forEach(show)
  } else {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (!e.isIntersecting) return
        show(e.target)
        io.unobserve(e.target)
      })
    }, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 })
    document.querySelectorAll('.rv, .big-strip').forEach((el) => io.observe(el))

    // A step's number lights while the step is in the middle of the screen.
    const steps = new IntersectionObserver((entries) => {
      entries.forEach((e) => e.target.classList.toggle('in', e.isIntersecting))
    }, { rootMargin: '-35% 0px -35% 0px' })
    document.querySelectorAll('.step').forEach((s) => steps.observe(s))
  }

  /* ---------- numbers count up ---------- */
  function countUp(b) {
    if (!b || b.dataset.counted) return
    b.dataset.counted = '1'
    const final = b.textContent
    const parts = final.split(/(\d+)/)
    if (still || parts.length < 2) return
    const start = performance.now()
    const tick = (now) => {
      const t = Math.min((now - start) / 1100, 1)
      const ease = 1 - Math.pow(1 - t, 3)
      b.textContent = parts.map((p) => (/^\d+$/.test(p) ? Math.round(Number(p) * ease) : p)).join('')
      if (t < 1) requestAnimationFrame(tick)
      else b.textContent = final
    }
    requestAnimationFrame(tick)
  }

  /* ---------- explainer: point at a kind of answer ---------- */
  const strip = document.querySelector('.big-strip')
  document.querySelectorAll('.explainer .fact[data-kind]').forEach((fact) => {
    fact.tabIndex = 0
    const on = () => { strip?.setAttribute('data-focus', fact.dataset.kind); fact.classList.add('on') }
    const off = () => { strip?.removeAttribute('data-focus'); fact.classList.remove('on') }
    fact.addEventListener('mouseenter', on)
    fact.addEventListener('mouseleave', off)
    fact.addEventListener('focus', on)
    fact.addEventListener('blur', off)
  })

  /* ---------- scroll progress ---------- */
  const bar = document.createElement('div')
  bar.className = 'progress'
  bar.setAttribute('aria-hidden', 'true')
  bar.innerHTML = '<i></i><b></b>'
  document.body.prepend(bar)
  const fill = bar.querySelector('i')
  const tip = bar.querySelector('b')
  let queued = false
  const update = () => {
    queued = false
    const max = root.scrollHeight - innerHeight
    const ratio = max > 0 ? Math.min(scrollY / max, 1) : 0
    fill.style.transform = `scaleX(${ratio})`
    tip.style.left = `calc(${ratio * 100}% - 6px)`
    tip.style.opacity = ratio > 0.005 ? '1' : '0'
  }
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update) } }, { passive: true })
  addEventListener('resize', update)
  update()
})()
