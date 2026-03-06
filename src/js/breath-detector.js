/**
 * Breath Detector — mic-based inhale/exhale/hold recognition.
 *
 * Uses the Web Audio API to analyze microphone input in real time.
 * Breath sounds produce characteristic frequency and amplitude patterns:
 *   - Inhale: rising amplitude with higher-frequency components
 *   - Exhale: falling amplitude with lower-frequency components
 *   - Hold: near-silence (amplitude below threshold)
 */

export const BreathPhase = {
  IDLE: 'idle',
  INHALE: 'inhale',
  EXHALE: 'exhale',
  HOLD: 'hold',
};

export class BreathDetector {
  constructor(options = {}) {
    this.onPhaseChange = options.onPhaseChange || (() => {});
    this.onAmplitude = options.onAmplitude || (() => {});

    // Tuning knobs
    this.silenceThreshold = options.silenceThreshold || 0.02;
    this.breathThreshold = options.breathThreshold || 0.04;
    this.holdTimeMs = options.holdTimeMs || 400; // silence duration to count as "hold"
    this.spectralCutoff = options.spectralCutoff || 0.55; // ratio: high-freq energy / total

    this.phase = BreathPhase.IDLE;
    this.audioCtx = null;
    this.analyser = null;
    this.stream = null;
    this.running = false;

    this._silenceStart = 0;
    this._prevAmplitude = 0;
    this._amplitudeHistory = [];
    this._historySize = 8;
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.audioCtx = new AudioContext();
    const source = this.audioCtx.createMediaStreamSource(this.stream);

    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.8;
    source.connect(this.analyser);

    this.running = true;
    this._loop();
  }

  stop() {
    this.running = false;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
    }
    if (this.audioCtx) {
      this.audioCtx.close();
    }
    this._setPhase(BreathPhase.IDLE);
  }

  _loop() {
    if (!this.running) return;

    const bufferLength = this.analyser.frequencyBinCount;
    const timeData = new Uint8Array(bufferLength);
    const freqData = new Uint8Array(bufferLength);
    this.analyser.getByteTimeDomainData(timeData);
    this.analyser.getByteFrequencyData(freqData);

    // RMS amplitude (0..1)
    let sum = 0;
    for (let i = 0; i < bufferLength; i++) {
      const v = (timeData[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / bufferLength);

    // Spectral centroid ratio — how much energy is in the upper half of the spectrum
    let totalEnergy = 0;
    let highEnergy = 0;
    const midBin = Math.floor(bufferLength / 2);
    for (let i = 0; i < bufferLength; i++) {
      totalEnergy += freqData[i];
      if (i >= midBin) highEnergy += freqData[i];
    }
    const spectralRatio = totalEnergy > 0 ? highEnergy / totalEnergy : 0;

    this.onAmplitude(rms);

    // Track amplitude trend
    this._amplitudeHistory.push(rms);
    if (this._amplitudeHistory.length > this._historySize) {
      this._amplitudeHistory.shift();
    }

    const trend = this._getAmplitudeTrend();
    const now = performance.now();

    if (rms < this.silenceThreshold) {
      // Silence detected
      if (this._silenceStart === 0) this._silenceStart = now;
      if (now - this._silenceStart > this.holdTimeMs) {
        this._setPhase(BreathPhase.HOLD);
      }
    } else if (rms >= this.breathThreshold) {
      this._silenceStart = 0;
      if (trend > 0.001 && spectralRatio > this.spectralCutoff) {
        this._setPhase(BreathPhase.INHALE);
      } else if (trend < -0.001) {
        this._setPhase(BreathPhase.EXHALE);
      }
    }

    this._prevAmplitude = rms;
    requestAnimationFrame(() => this._loop());
  }

  _getAmplitudeTrend() {
    const h = this._amplitudeHistory;
    if (h.length < 3) return 0;
    // Simple linear regression slope
    let sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
    for (let i = 0; i < h.length; i++) {
      sumX += i;
      sumY += h[i];
      sumXY += i * h[i];
      sumXX += i * i;
    }
    const n = h.length;
    return (n * sumXY - sumX * sumY) / (n * sumXX - sumX * sumX);
  }

  _setPhase(newPhase) {
    if (newPhase !== this.phase) {
      const prev = this.phase;
      this.phase = newPhase;
      this.onPhaseChange(newPhase, prev);
    }
  }
}
