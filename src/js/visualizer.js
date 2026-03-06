/**
 * Visualizer — renders the breathing guidance orb and waveforms on a canvas.
 *
 * The orb expands on inhale, holds steady, and contracts on exhale.
 * Color shifts reflect autonomic state (blue=calm, warm=stressed).
 * A secondary ring shows breath detection amplitude.
 */

export class Visualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = window.devicePixelRatio || 1;

    this.phase = 'idle';
    this.progress = 0;       // 0..1 through current phase
    this.amplitude = 0;      // mic amplitude 0..1
    this.autonomicBalance = 0; // -1..+1

    this._orbRadius = 0;
    this._targetRadius = 0;
    this._animFrame = null;

    this._resize();
    window.addEventListener('resize', () => this._resize());
  }

  start() {
    this._animate();
  }

  stop() {
    if (this._animFrame) cancelAnimationFrame(this._animFrame);
  }

  setPhase(phase, progress) {
    this.phase = phase;
    this.progress = progress;
  }

  setAmplitude(amp) {
    this.amplitude = amp;
  }

  setAutonomicBalance(balance) {
    this.autonomicBalance = balance;
  }

  _resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    this.canvas.width = rect.width * this.dpr;
    this.canvas.height = rect.height * this.dpr;
    this.canvas.style.width = rect.width + 'px';
    this.canvas.style.height = rect.height + 'px';
    this.ctx.scale(this.dpr, this.dpr);
    this.w = rect.width;
    this.h = rect.height;
  }

  _animate() {
    this._draw();
    this._animFrame = requestAnimationFrame(() => this._animate());
  }

  _draw() {
    const ctx = this.ctx;
    const cx = this.w / 2;
    const cy = this.h / 2;
    const maxRadius = Math.min(this.w, this.h) * 0.35;
    const minRadius = maxRadius * 0.4;

    // Clear
    ctx.clearRect(0, 0, this.w, this.h);

    // Calculate target radius based on phase
    switch (this.phase) {
      case 'inhale':
        this._targetRadius = minRadius + (maxRadius - minRadius) * this._easeInOut(this.progress);
        break;
      case 'exhale':
        this._targetRadius = maxRadius - (maxRadius - minRadius) * this._easeInOut(this.progress);
        break;
      case 'hold':
        // Gentle pulse during hold
        this._targetRadius = this._orbRadius + Math.sin(performance.now() / 300) * 2;
        break;
      default:
        this._targetRadius = minRadius + (maxRadius - minRadius) * 0.3;
    }

    // Smooth interpolation
    this._orbRadius += (this._targetRadius - this._orbRadius) * 0.08;

    // Color based on autonomic balance
    const ab = this.autonomicBalance;
    const hue = ab > 0 ? 200 + ab * 20 : 200 - Math.abs(ab) * 60; // blue→warm
    const sat = 60 + Math.abs(ab) * 20;
    const light = 55 + ab * 10;

    // Outer glow
    const glowGrad = ctx.createRadialGradient(cx, cy, this._orbRadius * 0.8, cx, cy, this._orbRadius * 1.6);
    glowGrad.addColorStop(0, `hsla(${hue}, ${sat}%, ${light}%, 0.15)`);
    glowGrad.addColorStop(1, 'transparent');
    ctx.beginPath();
    ctx.arc(cx, cy, this._orbRadius * 1.6, 0, Math.PI * 2);
    ctx.fillStyle = glowGrad;
    ctx.fill();

    // Main orb
    const orbGrad = ctx.createRadialGradient(
      cx - this._orbRadius * 0.2, cy - this._orbRadius * 0.2, 0,
      cx, cy, this._orbRadius
    );
    orbGrad.addColorStop(0, `hsla(${hue}, ${sat + 10}%, ${light + 15}%, 0.9)`);
    orbGrad.addColorStop(0.7, `hsla(${hue}, ${sat}%, ${light}%, 0.7)`);
    orbGrad.addColorStop(1, `hsla(${hue}, ${sat - 10}%, ${light - 10}%, 0.4)`);

    ctx.beginPath();
    ctx.arc(cx, cy, this._orbRadius, 0, Math.PI * 2);
    ctx.fillStyle = orbGrad;
    ctx.fill();

    // Amplitude ring — shows live mic input
    if (this.amplitude > 0.005) {
      const ampRadius = this._orbRadius + 15 + this.amplitude * 40;
      ctx.beginPath();
      ctx.arc(cx, cy, ampRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `hsla(${hue}, 70%, 70%, ${Math.min(0.6, this.amplitude * 5)})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Particle ring for visual interest
    const time = performance.now() / 1000;
    const particleCount = 24;
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2 + time * 0.3;
      const dist = this._orbRadius + 25 + Math.sin(time * 2 + i) * 8;
      const px = cx + Math.cos(angle) * dist;
      const py = cy + Math.sin(angle) * dist;
      const size = 1.5 + Math.sin(time * 3 + i * 0.5) * 1;

      ctx.beginPath();
      ctx.arc(px, py, size, 0, Math.PI * 2);
      ctx.fillStyle = `hsla(${hue}, ${sat}%, 80%, ${0.3 + Math.sin(time + i) * 0.2})`;
      ctx.fill();
    }
  }

  _easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }
}
