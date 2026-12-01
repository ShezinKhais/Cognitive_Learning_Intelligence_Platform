// Same-origin worklet. Collects mono float samples in memory, never plays them.
class LectureCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.samples = new Float32Array(160000)
    this.offset = 0
    this.started = null
    this.inputSum = 0
    this.inputCount = 0
    this.outputPhase = 0
  }
  process(inputs) {
    const input = inputs[0]?.[0]
    if (!input) return true
    if (this.started === null) this.started = currentTime
    for (let i = 0; i < input.length; i++) {
      this.inputSum += input[i]
      this.inputCount++
      this.outputPhase += 16000
      if (this.outputPhase < sampleRate) continue
      this.outputPhase -= sampleRate
      this.samples[this.offset++] = this.inputSum / this.inputCount
      this.inputSum = 0
      this.inputCount = 0
      if (this.offset === this.samples.length) {
        this.port.postMessage({ samples: this.samples, started: this.started }, [this.samples.buffer])
        this.samples = new Float32Array(160000)
        this.offset = 0
        this.started = currentTime + (i + 1) / sampleRate
      }
    }
    return true
  }
}
registerProcessor('lecture-capture', LectureCapture)
