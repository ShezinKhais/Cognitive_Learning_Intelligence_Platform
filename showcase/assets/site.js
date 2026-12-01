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
      const base = `assets/screens/${img.dataset.shot}-${theme}`
      if (img.getAttribute('src') === `${base}-1200.webp`) return
      img.setAttribute('srcset', `${base}-1200.webp 1200w, ${base}.webp 2880w`)
      img.setAttribute('src', `${base}-1200.webp`)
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
    const again = document.querySelector('#checkpoint-again')
    let left = 30
    let done = false

    form.addEventListener('change', () => { submit.disabled = done })

    setInterval(() => {
      if (done) return
      left = left > 1 ? left - 1 : 30
      clock.textContent = `${left}s`
      bar.style.transform = `scaleX(${left / 30})`
    }, 1000)

    again?.addEventListener('click', () => {
      done = false
      left = 30
      form.reset()
      submit.disabled = true
      form.querySelectorAll('.option').forEach((o) => {
        o.classList.remove('right', 'wrong')
        o.querySelector('input').disabled = false
      })
      feedback.hidden = true
      alert.hidden = true
      current.classList.add('waiting')
      current.querySelectorAll('i').forEach((i) => { i.style.height = '0' })
      status.textContent = 'Question 4 is open'
      form.querySelector('input').focus()
    })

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

  /* ---------- films: each plays in place; the tabs switch between them ---------- */
  const films = [...document.querySelectorAll('.film')]
  films.forEach((film) => {
    const video = film.querySelector('video')
    const play = film.querySelector('.play')
    const src = video.querySelector('source')?.getAttribute('src')
    fetch(src, { method: 'HEAD' }).then((res) => {
      if (res.ok && (res.headers.get('content-type') || '').startsWith('video')) return
      throw new Error('no film yet')
    }).catch(() => {
      film.classList.add('pending')
      play.disabled = true
      play.innerHTML = '<span class="soon">This film is on its way. Until then, the <a href="product.html">product tour</a> shows every screen.</span>'
    })
    play?.addEventListener('click', () => {
      film.classList.add('playing')
      video.controls = true
      video.play().catch(() => film.classList.remove('playing'))
    })
  })
  const filmTabs = [...document.querySelectorAll('.film-picker [role="tab"]')]
  const chooseFilm = (tab) => {
    filmTabs.forEach((t) => {
      const on = t === tab
      t.setAttribute('aria-selected', String(on))
      t.tabIndex = on ? 0 : -1
      const panel = document.getElementById(t.getAttribute('aria-controls'))
      panel.hidden = !on
      if (!on) panel.querySelector('video')?.pause()
    })
  }
  filmTabs.forEach((tab, i) => {
    tab.addEventListener('click', () => chooseFilm(tab))
    tab.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
      if (!step) return
      const next = filmTabs[(i + step + filmTabs.length) % filmTabs.length]
      chooseFilm(next)
      next.focus()
    })
  })

  /* ---------- team photos: shown when assets/team/<name>.webp or .jpg exists ---------- */
  document.querySelectorAll('.face[data-photo]').forEach((face) => {
    const name = face.dataset.photo
    const tryLoad = (ext, next) => {
      const img = new Image()
      img.alt = ''
      img.onload = () => { face.textContent = ''; face.append(img) }
      img.onerror = next
      img.src = `assets/team/${name}.${ext}`
    }
    tryLoad('webp', () => tryLoad('jpg', () => {}))
  })

  /* ---------- screenshot viewer ---------- */
  const shots = [...document.querySelectorAll('.shot img')]
  if (shots.length) {
    const viewer = document.createElement('dialog')
    viewer.className = 'viewer'
    viewer.setAttribute('aria-label', 'Screenshot')
    viewer.innerHTML = `
      <div class="viewer-bar"><span class="viewer-title"></span><span class="viewer-count"></span>
        <button type="button" class="btn btn-quiet" data-step="-1" aria-label="Previous screenshot">Previous</button>
        <button type="button" class="btn btn-quiet" data-step="1" aria-label="Next screenshot">Next</button>
        <button type="button" class="btn btn-quiet viewer-close" aria-label="Close"><svg data-i="x"></svg></button></div>
      <img alt="">
      <p class="viewer-caption"></p>`
    document.body.append(viewer)
    paintIcons(viewer)
    let at = 0
    const show = (i) => {
      at = (i + shots.length) % shots.length
      const img = shots[at]
      const big = viewer.querySelector('img')
      big.src = `assets/screens/${img.dataset.shot}-${effectiveTheme()}.webp`
      big.alt = img.alt
      viewer.querySelector('.viewer-title').textContent = img.closest('.shot').querySelector('.shot-bar span')?.textContent || ''
      viewer.querySelector('.viewer-count').textContent = `${at + 1} of ${shots.length}`
      viewer.querySelector('.viewer-caption').textContent = img.alt
    }
    shots.forEach((img, i) => {
      const frame = img.closest('.shot')
      frame.tabIndex = 0
      frame.setAttribute('role', 'button')
      frame.setAttribute('aria-label', `Enlarge: ${img.alt}`)
      const open = () => { show(i); viewer.showModal() }
      frame.addEventListener('click', open)
      frame.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } })
    })
    viewer.addEventListener('click', (e) => {
      const step = e.target.closest('[data-step]')?.dataset.step
      if (step) show(at + Number(step))
      else if (e.target.closest('.viewer-close') || e.target === viewer) viewer.close()
    })
    viewer.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') show(at + 1)
      if (e.key === 'ArrowLeft') show(at - 1)
    })
  }

  /* ---------- Go to (Ctrl K), as in the app ---------- */
  const places = [
    ['Overview', 'index.html'], ['Try a checkpoint', 'index.html#main'], ['Before, during and after', 'index.html#how'],
    ['The real app, in motion', 'index.html#reel'], ['Demo film', 'index.html#film'], ['Product tour: lecturers', 'product.html#lecturers'],
    ['Product tour: students', 'product.html#students'], ['Product tour: administrators', 'product.html#administrators'],
    ['How it’s built', 'built.html'], ['Guides', 'guides.html'], ['Guide for students', 'guides.html#students'], ['Guide for lecturers', 'guides.html#lecturers'], ['Guide for administrators', 'guides.html#administrators'], ['Troubleshooting', 'guides.html#troubleshooting'], ['Questions people ask', 'index.html#faq'], ['Privacy', 'privacy.html'], ['Team', 'team.html'], ['Try it: run a checkpoint', 'try-it.html'], ['Try the camera demo', 'try/'], ['Request a demo', 'team.html#contact'],
  ]
  const palette = document.createElement('dialog')
  palette.className = 'palette'
  palette.setAttribute('aria-label', 'Go to')
  palette.innerHTML = `<form method="dialog"><label class="palette-field"><svg data-i="search"></svg><span class="sr-only">Go to</span>
    <input type="search" placeholder="Go to a page or section" autocomplete="off" role="combobox" aria-expanded="true" aria-controls="palette-list"></label>
    <ul id="palette-list" role="listbox"></ul></form>`
  document.body.append(palette)
  paintIcons(palette)
  const field = palette.querySelector('input')
  const list = palette.querySelector('ul')
  let picked = 0
  const render = () => {
    const q = field.value.trim().toLowerCase()
    const found = places.filter(([label]) => label.toLowerCase().includes(q))
    picked = Math.min(picked, Math.max(found.length - 1, 0))
    list.innerHTML = found.length
      ? found.map(([label, href], i) => `<li role="option" aria-selected="${i === picked}"><a href="${href}">${label}</a></li>`).join('')
      : '<li class="none">Nothing matches. Try “tour” or “privacy”.</li>'
  }
  const openPalette = () => { field.value = ''; picked = 0; render(); palette.showModal(); field.focus() }
  field.addEventListener('input', () => { picked = 0; render() })
  field.addEventListener('keydown', (e) => {
    const options = list.querySelectorAll('[role=option]')
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(options.length, 1)
      render()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const link = options[picked]?.querySelector('a')
      if (link) { palette.close(); location.href = link.href }
    }
  })
  palette.addEventListener('click', (e) => { if (e.target === palette) palette.close() })
  document.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', openPalette))
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette.open ? palette.close() : openPalette() }
  })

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
