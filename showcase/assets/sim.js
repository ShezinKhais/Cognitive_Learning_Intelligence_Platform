// Run a checkpoint as the lecturer: the visitor picks how well the class knows
// the topic, sends the question, and watches thirty made-up students answer.
// When the timer ends the panel says what the real app would: how many got it,
// and whether to go over it again. Nothing leaves the page.
;(() => {
  const root = document.querySelector('#sim')
  if (!root) return
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches

  const STUDENTS = 30
  const SECONDS = 20
  const TICK_MS = still ? 0 : 240 // one second of the checkpoint, sped up
  const CLASSES = {
    ready: { right: 0.86, answer: 0.96 },
    mixed: { right: 0.6, answer: 0.92 },
    lost: { right: 0.3, answer: 0.88 },
  }
  // The wrong answers students actually pick, most tempting first.
  const WRONG = [['A', 'A larger problem', 0.6], ['C', 'A different problem', 0.25], ['D', 'A random problem', 0.15]]

  const camOff = window.CLIP_ICONS?.['video-off'] || ''
  const tilesBox = root.querySelector('.tiles')
  tilesBox.innerHTML = Array.from({ length: STUDENTS }, () =>
    `<div class="ctile"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${camOff}</svg></div>`).join('')
  const tiles = [...tilesBox.children]
  const send = root.querySelector('#sim-send')
  const again = root.querySelector('#sim-again')
  const status = root.querySelector('#sim-status')
  const clock = root.querySelector('#sim-clock')
  const bar = root.querySelector('.sim-bar')
  const counts = { r: root.querySelector('#sim-r'), w: root.querySelector('#sim-w'), n: root.querySelector('#sim-n') }
  const result = root.querySelector('#sim-result')
  const choices = [...root.querySelectorAll('input[name="sim-class"]')]

  let timers = []
  const later = (fn, ms) => timers.push(setTimeout(fn, ms))
  const pick = (list) => {
    let x = Math.random()
    for (const item of list) { if ((x -= item[2]) <= 0) return item }
    return list[0]
  }

  function reset() {
    timers.forEach(clearTimeout); timers = []
    tiles.forEach((t) => { t.className = 'ctile' })
    Object.values(counts).forEach((c) => { c.textContent = '0' })
    counts.n.textContent = String(STUDENTS)
    bar.style.setProperty('--r', 0); bar.style.setProperty('--w', 0)
    clock.textContent = `${SECONDS}s`
    root.classList.remove('running', 'closed')
    result.hidden = true
    status.textContent = 'Waiting for you to send a checkpoint'
    send.disabled = false
    choices.forEach((c) => { c.disabled = false })
  }

  function run() {
    reset()
    send.disabled = true
    choices.forEach((c) => { c.disabled = true })
    root.classList.add('running')
    const kind = CLASSES[choices.find((c) => c.checked)?.value || 'mixed']
    const tally = { r: 0, w: 0 }
    const picked = {}
    const order = tiles.map((t, i) => i).sort(() => Math.random() - 0.5)
    status.textContent = 'Checkpoint sent. Answers are coming in.'

    order.forEach((i) => {
      if (Math.random() > kind.answer) return // never answers
      const right = Math.random() < kind.right
      // Most answers come in early; a few near the end.
      const at = Math.min(SECONDS - 0.5, SECONDS * Math.pow(Math.random(), 1.6))
      later(() => {
        tiles[i].className = `ctile ${right ? 'm' : 's'}`
        tally[right ? 'r' : 'w'] += 1
        if (!right) { const [letter] = pick(WRONG); picked[letter] = (picked[letter] || 0) + 1 }
        counts.r.textContent = tally.r; counts.w.textContent = tally.w
        counts.n.textContent = STUDENTS - tally.r - tally.w
        bar.style.setProperty('--r', tally.r / STUDENTS); bar.style.setProperty('--w', tally.w / STUDENTS)
      }, at * TICK_MS)
    })
    for (let s = 1; s <= SECONDS; s += 1) later(() => { clock.textContent = `${SECONDS - s}s` }, s * TICK_MS)
    later(() => close(tally, picked), SECONDS * TICK_MS + 60)
  }

  function close(tally, picked) {
    root.classList.remove('running'); root.classList.add('closed')
    const missing = STUDENTS - tally.r - tally.w
    tiles.forEach((t) => { if (t.className === 'ctile') t.className = 'ctile none' })
    const answered = tally.r + tally.w
    status.textContent = `Closed. ${answered} of ${STUDENTS} answered.`
    const [letter, text] = WRONG.find(([l]) => l === Object.entries(picked).sort((a, b) => b[1] - a[1])[0]?.[0]) || WRONG[0]
    const revisit = tally.w >= Math.max(3, answered * 0.3)
    result.className = revisit ? 'alert sim-result' : 'sim-result ok'
    result.innerHTML = revisit
      ? `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.CLIP_ICONS?.['triangle-alert'] || ''}</svg>` +
        `<div><b>${tally.w} of ${answered} chose a wrong answer.</b>Most picked ${letter}, “${text}”. Slide 7 covers how each call works on a smaller part of the problem; go over it before moving on.${missing ? ` ${missing === 1 ? 'One student didn’t answer, and is' : `${missing} didn’t answer, and are`} counted apart from the wrong answers.` : ''}</div>`
      : `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.CLIP_ICONS?.['circle-check'] || ''}</svg>` +
        `<div><b>${tally.r} of ${answered} got it right.</b>The class has this one. Carry on with the lesson.${missing ? ` ${missing === 1 ? 'One student didn’t answer' : `${missing} didn’t answer`}; the question is in their review afterwards.` : ''}</div>`
    result.hidden = false
    send.disabled = false
    choices.forEach((c) => { c.disabled = false })
    send.textContent = 'Send it again'
  }

  send.addEventListener('click', run)
  again?.addEventListener('click', reset)
  reset()
})()
