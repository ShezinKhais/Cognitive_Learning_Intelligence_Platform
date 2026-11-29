// C.L.I.P showcase: theme, navigation, icons, real screens and the hero checkpoint.
;(() => {
  const root = document.documentElement
  const store = {
    get(key) { try { return localStorage.getItem(key) } catch { return null } },
    set(key, value) { try { localStorage.setItem(key, value) } catch { /* private mode */ } },
  }

  /* ---------- icons ---------- */
  function paintIcons(scope = document) {
    scope.querySelectorAll('svg[data-i]').forEach((svg) => {
      const body = window.CLIP_ICONS?.[svg.dataset.i]
      if (!body || svg.dataset.painted) return
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('aria-hidden', 'true')
      svg.classList.add('icon')
      svg.innerHTML = body
      svg.dataset.painted = '1'
    })
  }

  /* ---------- theme: device, light, dark (as in the app) ---------- */
  function effectiveTheme() {
    const chosen = root.dataset.theme
    if (chosen === 'light' || chosen === 'dark') return chosen
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  function swapScreens() {
    const theme = effectiveTheme()
    document.querySelectorAll('img[data-shot]').forEach((img) => {
      const src = `assets/screens/${img.dataset.shot}-${theme}.webp`
      if (img.getAttribute('src') !== src) img.setAttribute('src', src)
    })
  }
  function setTheme(choice) {
    if (choice === 'light' || choice === 'dark') root.dataset.theme = choice
    else delete root.dataset.theme
    store.set('clip-theme', choice)
    document.querySelectorAll('.theme-switch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === choice)))
    swapScreens()
  }
  setTheme(store.get('clip-theme') || 'device')
  document.querySelectorAll('.theme-switch button').forEach((b) => b.addEventListener('click', () => setTheme(b.dataset.theme)))
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', swapScreens)

  /* ---------- header ---------- */
  const header = document.querySelector('.site-header')
  const onScroll = () => header?.classList.toggle('scrolled', scrollY > 8)
  addEventListener('scroll', onScroll, { passive: true })
  onScroll()
  const toggle = document.querySelector('.menu-toggle')
  const nav = document.querySelector('.nav')
  toggle?.addEventListener('click', () => {
    const open = nav.classList.toggle('open')
    toggle.setAttribute('aria-expanded', String(open))
  })

  /* ---------- the app's own illustrations, inlined so they take the theme ---------- */
  document.querySelectorAll('[data-illo]').forEach(async (el) => {
    try {
      const res = await fetch(`assets/illustrations/${el.dataset.illo}.svg`)
      if (res.ok) el.innerHTML = await res.text()
    } catch { /* decorative */ }
  })

  /* ---------- hero: answer a checkpoint, watch the lecturer's strip ---------- */
  const form = document.querySelector('#checkpoint-form')
  if (form) {
    const submit = form.querySelector('button[type=submit]')
    const feedback = document.querySelector('#checkpoint-feedback')
    const current = document.querySelector('#tick-now')
    const status = document.querySelector('#strip-status')
    const alert = document.querySelector('#class-alert')
    const clock = document.querySelector('#cp-clock')
    const bar = document.querySelector('#cp-timer')
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    let left = 30
    let done = false

    form.addEventListener('change', () => { submit.disabled = done })

    const countdown = setInterval(() => {
      if (done) return clearInterval(countdown)
      left = left > 1 ? left - 1 : 30
      clock.textContent = `${left}s`
      bar.style.transform = `scaleX(${left / 30})`
    }, 1000)

    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const picked = form.querySelector('input:checked')
      if (!picked || done) return
      done = true
      submit.disabled = true
      const right = picked.value === 'base'
      form.querySelectorAll('.option').forEach((o) => {
        const input = o.querySelector('input')
        input.disabled = true
        if (input.value === 'base') o.classList.add('right')
        else if (input === picked) o.classList.add('wrong')
      })
      feedback.hidden = false
      feedback.querySelector('b').textContent = right ? 'Correct' : 'Not quite'
      feedback.querySelector('span').textContent = right
        ? 'A base case is where the calls stop. Section 2 of the lecture covers it.'
        : 'The base case is where the calls stop. Section 2 of the lecture covers it.'

      // You plus 37 simulated classmates: the tick fills as answers arrive.
      const share = right ? { r: 64, p: 0, w: 36 } : { r: 61, p: 0, w: 39 }
      current.classList.remove('waiting')
      const fill = () => {
        current.querySelector('.r').style.height = `${share.r}%`
        current.querySelector('.w').style.height = `${share.w}%`
      }
      reduce ? fill() : requestAnimationFrame(() => requestAnimationFrame(fill))
      status.textContent = '38 of 40 answered'
      setTimeout(() => { alert.hidden = false }, reduce ? 0 : 1000)
    })
  }

  /* ---------- demo film ---------- */
  const film = document.querySelector('.film')
  if (film) {
    const video = film.querySelector('video')
    film.querySelector('.play')?.addEventListener('click', () => {
      film.classList.add('playing')
      video.controls = true
      video.play().catch(() => film.classList.remove('playing'))
    })
  }

  /* ---------- contact ---------- */
  document.querySelectorAll('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const note = document.querySelector('.copied')
      try {
        await navigator.clipboard.writeText(button.dataset.copy)
        if (note) note.textContent = 'Email address copied.'
      } catch {
        if (note) note.textContent = button.dataset.copy
      }
    })
  })

  /* ---------- product page: the role tab follows the scroll ---------- */
  const tabs = [...document.querySelectorAll('.role-tabs a')]
  if (tabs.length && 'IntersectionObserver' in window) {
    const watch = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return
        tabs.forEach((t) => t.classList.toggle('active', t.hash === `#${entry.target.id}`))
      })
    }, { rootMargin: '-45% 0px -50% 0px' })
    document.querySelectorAll('.role-section').forEach((s) => watch.observe(s))
  }

  paintIcons()
  swapScreens()
})()
