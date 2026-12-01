// How it's built diagram, and the live demo button.
;(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ---------- live demo ---------- */
  const live = window.CLIP_SITE?.liveDemo
  document.querySelectorAll('[data-live-demo]').forEach((a) => {
    if (!live?.on || !/^https:\/\//.test(live.url || '')) return
    a.href = live.url
    a.hidden = false
  })

  /* ---------- architecture ---------- */
  const arch = document.querySelector('.arch')
  if (!arch) return
  const svg = arch.querySelector('.arch-lines')
  const NS = 'http://www.w3.org/2000/svg'
  const edges = arch.dataset.edges.split(' ').map((e) => e.split(':'))
  const nodeOf = (key) => arch.querySelector(`[data-node="${key}"]`)
  const detail = document.querySelector('#arch-detail')
  const resting = detail.innerHTML

  function draw() {
    svg.innerHTML = ''
    if (getComputedStyle(svg).display === 'none') return
    const box = arch.getBoundingClientRect()
    edges.forEach(([a, b], i) => {
      const ra = nodeOf(a).getBoundingClientRect()
      const rb = nodeOf(b).getBoundingClientRect()
      const leftToRight = ra.left < rb.left
      const x1 = (leftToRight ? ra.right : ra.left) - box.left
      const y1 = ra.top + ra.height / 2 - box.top
      const x2 = (leftToRight ? rb.left : rb.right) - box.left
      const y2 = rb.top + rb.height / 2 - box.top
      const mx = (x1 + x2) / 2
      const g = document.createElementNS(NS, 'g')
      g.dataset.a = a
      g.dataset.b = b
      const path = document.createElementNS(NS, 'path')
      path.setAttribute('d', `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`)
      path.id = `edge-${i}`
      g.append(path)
      if (!still) {
        // Data moving along the line: toward the server from the classroom, back out to the services.
        for (let k = 0; k < 2; k++) {
          const dot = document.createElementNS(NS, 'circle')
          dot.setAttribute('r', '3.5')
          if (k === 1) dot.setAttribute('class', 'alt')
          const move = document.createElementNS(NS, 'animateMotion')
          move.setAttribute('dur', `${2.6 + (i % 3) * 0.4}s`)
          move.setAttribute('begin', `${k * 1.3 + i * 0.2}s`)
          move.setAttribute('repeatCount', 'indefinite')
          if (k === 1) { move.setAttribute('keyPoints', '1;0'); move.setAttribute('keyTimes', '0;1'); move.setAttribute('calcMode', 'linear') }
          const mpath = document.createElementNS(NS, 'mpath')
          mpath.setAttribute('href', `#edge-${i}`)
          move.append(mpath)
          dot.append(move)
          g.append(dot)
        }
      }
      svg.append(g)
    })
  }

  function focus(key) {
    arch.classList.toggle('focus', Boolean(key))
    arch.querySelectorAll('.arch-node').forEach((n) => n.classList.remove('lit'))
    svg.querySelectorAll('g').forEach((g) => g.classList.remove('lit'))
    if (!key) { detail.innerHTML = resting; return }
    nodeOf(key).classList.add('lit')
    svg.querySelectorAll('g').forEach((g) => {
      if (g.dataset.a === key || g.dataset.b === key) {
        g.classList.add('lit')
        nodeOf(g.dataset.a === key ? g.dataset.b : g.dataset.a).classList.add('lit')
      }
    })
    const n = nodeOf(key)
    detail.innerHTML = `<b>${n.querySelector('b').textContent}</b><span>${n.querySelector('.arch-text').textContent}</span>`
  }

  arch.querySelectorAll('.arch-node').forEach((n) => {
    n.addEventListener('mouseenter', () => focus(n.dataset.node))
    n.addEventListener('focus', () => focus(n.dataset.node))
    n.addEventListener('click', () => focus(n.dataset.node))
  })
  arch.addEventListener('mouseleave', () => { if (!arch.contains(document.activeElement)) focus(null) })
  arch.addEventListener('focusout', (e) => { if (!arch.contains(e.relatedTarget)) focus(null) })

  draw()
  addEventListener('resize', draw)
  document.fonts?.ready.then(draw)
  // Reveals move the nodes; draw again once they have settled.
  setTimeout(draw, 1200)
})()
