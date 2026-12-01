// Interactive pieces adapted from the team's first draft.
;(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const camOff = window.CLIP_ICONS?.['video-off'] || ''
  const whenSeen = (el, fn, margin = '0px 0px -15% 0px') => {
    if (!el) return
    if (still || !('IntersectionObserver' in window)) return fn()
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); fn() }
    }, { rootMargin: margin, threshold: 0.2 })
    io.observe(el)
  }

  /* ---------- ticker ---------- */
  const track = document.querySelector('.ticker-track')
  if (track) {
    const words = [['presentation', 'Questions from your slides'], ['list-checks', 'Live checkpoints in Teams'],
      ['bell-ring', 'Alerts that say what to revisit'], ['graduation-cap', 'A tutor that knows the lecture'], ['cpu', 'Local AI models'],
      ['scan-eye', 'Indicators worked out on the device'], ['clipboard-check', 'Consent and an audit log'], ['lock-keyhole', 'Private progress for every student']]
    const svg = (name) => `<svg class="tk-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.CLIP_ICONS?.[name] || ''}</svg>`
    track.innerHTML = [...words, ...words].map(([icon, w], i) => `<span${i >= words.length ? ' aria-hidden="true"' : ''}>${svg(icon)}${w}</span>`).join('')
  }

  /* ---------- the class grid ---------- */
  const tilesBox = document.querySelector('#tiles')
  if (tilesBox) {
    // 40 students: 21 mastered, 12 partly there, 7 struggling, in a fixed shuffle.
    const states = Array(21).fill('m').concat(Array(12).fill('p'), Array(7).fill('s'))
    let seed = 11
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = states.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [states[i], states[j]] = [states[j], states[i]] }
    tilesBox.innerHTML = states.map(() => `<div class="ctile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${camOff}</svg></div>`).join('')
    const tiles = [...tilesBox.children]
    const lect = document.querySelector('#view-lecturer')
    const clip = document.querySelector('#view-clip')
    const note = document.querySelector('#class-note')
    const legend = document.querySelector('#class-legend')
    let timers = []
    let clipView = false
    const setView = (on) => {
      clipView = on
      timers.forEach(clearTimeout); timers = []
      lect.setAttribute('aria-pressed', String(!on))
      clip.setAttribute('aria-pressed', String(on))
      note.textContent = on ? 'Checkpoint 3, by student' : 'Most cameras off'
      legend.classList.toggle('dim', !on)
      tiles.forEach((t, i) => {
        const order = (i * 13) % tiles.length
        timers.push(setTimeout(() => { t.className = 'ctile' + (on ? ` ${states[i]}` : '') }, still ? 0 : order * 28))
      })
    }
    lect.addEventListener('click', () => setView(false))
    clip.addEventListener('click', () => setView(true))
    whenSeen(document.querySelector('.class-box'), () => setTimeout(() => { if (!clipView) setView(true) }, still ? 0 : 1100))
  }

  /* ---------- a 60-minute lecture ---------- */
  const timeline = document.querySelector('.timeline')
  whenSeen(timeline, () => {
    timeline.classList.add('in')
    timeline.querySelectorAll('.pin').forEach((p) => setTimeout(() => p.classList.add('hit'), still ? 0 : Number(p.dataset.at) * 4500))
  })

  /* ---------- team cards tilt toward the pointer ---------- */
  if (!still && matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.member').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect()
        const x = (e.clientX - r.left) / r.width - 0.5
        const y = (e.clientY - r.top) / r.height - 0.5
        card.style.transform = `rotateY(${x * 8}deg) rotateX(${-y * 8}deg) translateY(-4px)`
      })
      card.addEventListener('pointerleave', () => { card.style.transform = '' })
    })
  }
})()

// Recorded flows: a player that steps through each flow, and loops that play only on screen.
;(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const video = document.querySelector('#reel-video')
  if (video) {
    const tabs = [...document.querySelectorAll('.reel-tabs [data-clip]')]
    const title = document.querySelector('#reel-title')
    let at = 0
    let visible = false
    const pick = (i, play = true) => {
      at = (i + tabs.length) % tabs.length
      tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === at)); t.style.setProperty('--p', 0) })
      const key = tabs[at].dataset.clip
      video.poster = `assets/clips/${key}.webp`
      video.src = `assets/clips/${key}.webm`
      title.textContent = tabs[at].querySelector('.what').textContent
      if (play && visible && !still) video.play().catch(() => {})
    }
    tabs.forEach((t, i) => t.addEventListener('click', () => { pick(i); if (still) video.controls = true }))
    tabs.forEach((t) => t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); pick(at + 1); tabs[at].focus() }
      if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); pick(at - 1); tabs[at].focus() }
    }))
    video.addEventListener('timeupdate', () => {
      if (video.duration) tabs[at].style.setProperty('--p', String(video.currentTime / video.duration))
    })
    video.addEventListener('ended', () => setTimeout(() => pick(at + 1), 600))
    if (still) video.controls = true
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        visible = entries[0].isIntersecting
        if (still) return
        if (visible) video.play().catch(() => {})
        else video.pause()
      }, { threshold: 0.35 }).observe(video)
    }
  }

  const loops = document.querySelectorAll('video[data-loop]')
  if (loops.length && 'IntersectionObserver' in window && !still) {
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.preload = 'auto'; e.target.play().catch(() => {}) } else e.target.pause()
    }), { threshold: 0.35 })
    loops.forEach((v) => io.observe(v))
  } else loops.forEach((v) => { v.controls = true })
})()

// Team: hover, keyboard focus or a tap opens what each person built.
;(() => {
  const members = document.querySelectorAll('[data-member]')
  const set = (m, on) => { m.classList.toggle('open', on); m.querySelector('.who')?.setAttribute('aria-expanded', String(on)) }
  const hover = matchMedia('(hover: hover)').matches
  members.forEach((m) => {
    const who = m.querySelector('.who')
    if (hover) {
      m.addEventListener('mouseenter', () => set(m, true))
      m.addEventListener('mouseleave', () => set(m, m.contains(document.activeElement)))
    }
    m.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) set(m, true) })
    m.addEventListener('focusout', (e) => { if (!m.contains(e.relatedTarget)) set(m, m.matches(':hover') && hover) })
    who?.addEventListener('click', () => {
      const on = !m.classList.contains('open')
      members.forEach((o) => { if (o !== m) set(o, false) })
      set(m, on)
    })
    m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(m, false); who?.focus() } })
  })
})()
