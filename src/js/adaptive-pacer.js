/**
 * Adaptive Pacer — the feedback loop core.
 *
 * Takes real-time breath phase + biometric autonomic balance and dynamically
 * adjusts the guided breathing cadence. This is the "brain" of Breathin.
 *
 * Cadence model:
 *   Each cycle = inhale(I) + hold(H1) + exhale(E) + hold(H2)
 *   Durations in seconds, adjusted every cycle based on:
 *     - How well the user followed the previous cue
 *     - Their current autonomic state (sympathetic vs parasympathetic)
 *     - The target state the session is aiming for (calm, energize, balance)
 */

import { BreathPhase } from './breath-detector.js';

export const SessionGoal = {
  CALM: 'calm',       // extend exhales, slow everything down
  ENERGIZE: 'energize', // shorter cycles, emphasize inhales
  BALANCE: 'balance',  // equal ratios, moderate pace
};

// Preset starting cadences per goal (inhale, hold1, exhale, hold2) in seconds
const BASE_CADENCES = {
  [SessionGoal.CALM]:     { inhale: 4, hold1: 2, exhale: 6, hold2: 2 },
  [SessionGoal.ENERGIZE]: { inhale: 3, hold1: 1, exhale: 2, hold2: 1 },
  [SessionGoal.BALANCE]:  { inhale: 4, hold1: 4, exhale: 4, hold2: 4 },
};

// How aggressively to adapt (0 = fixed, 1 = fully reactive)
const ADAPTATION_RATE = 0.15;

export class AdaptivePacer {
  constructor(options = {}) {
    this.goal = options.goal || SessionGoal.CALM;
    this.onCueChange = options.onCueChange || (() => {});
    this.onCadenceUpdate = options.onCadenceUpdate || (() => {});

    this.cadence = { ...BASE_CADENCES[this.goal] };
    this.currentCue = BreathPhase.IDLE;
    this.cycleCount = 0;
    this.running = false;
    this._timer = null;
    this._phaseStart = 0;
    this._elapsed = 0;

    // Track how well user follows cues
    this._compliance = 1.0; // 0..1
    this._autonomicBalance = 0; // -1..+1
  }

  start() {
    this.running = true;
    this.cycleCount = 0;
    this._nextPhase('inhale');
  }

  stop() {
    this.running = false;
    if (this._timer) clearTimeout(this._timer);
    this.currentCue = BreathPhase.IDLE;
    this.onCueChange(BreathPhase.IDLE, 0);
  }

  setGoal(goal) {
    this.goal = goal;
    // Blend toward new goal's base cadence
    const target = BASE_CADENCES[goal];
    for (const key in this.cadence) {
      this.cadence[key] = this.cadence[key] * 0.5 + target[key] * 0.5;
    }
  }

  /** Called by the app each time the breath detector reports a phase. */
  reportBreathPhase(detectedPhase) {
    if (!this.running) return;

    // Measure compliance: is the user following the cue?
    const cuePhase = this.currentCue;
    if (detectedPhase === cuePhase) {
      this._compliance = Math.min(1, this._compliance + 0.05);
    } else if (detectedPhase !== BreathPhase.IDLE) {
      this._compliance = Math.max(0, this._compliance - 0.08);
    }
  }

  /** Called by the app when biometrics update. */
  reportAutonomicBalance(balance) {
    this._autonomicBalance = balance;
  }

  /** Get progress through current phase (0..1). */
  getPhaseProgress() {
    if (!this.running) return 0;
    const duration = this._currentPhaseDuration();
    if (duration === 0) return 0;
    return Math.min(1, (performance.now() - this._phaseStart) / (duration * 1000));
  }

  _currentPhaseDuration() {
    switch (this.currentCue) {
      case 'inhale': return this.cadence.inhale;
      case 'hold':
        // Determine which hold we're in
        return this._isFirstHold ? this.cadence.hold1 : this.cadence.hold2;
      case 'exhale': return this.cadence.exhale;
      default: return 0;
    }
  }

  _nextPhase(phase) {
    if (!this.running) return;

    this.currentCue = phase;
    this._phaseStart = performance.now();
    this._isFirstHold = false;

    let duration;
    switch (phase) {
      case 'inhale':
        duration = this.cadence.inhale;
        this.onCueChange('inhale', duration);
        this._timer = setTimeout(() => this._nextPhase('hold1'), duration * 1000);
        break;
      case 'hold1':
        this.currentCue = 'hold';
        this._isFirstHold = true;
        duration = this.cadence.hold1;
        this.onCueChange('hold', duration);
        this._timer = setTimeout(() => this._nextPhase('exhale'), duration * 1000);
        break;
      case 'exhale':
        duration = this.cadence.exhale;
        this.onCueChange('exhale', duration);
        this._timer = setTimeout(() => this._nextPhase('hold2'), duration * 1000);
        break;
      case 'hold2':
        this.currentCue = 'hold';
        this._isFirstHold = false;
        duration = this.cadence.hold2;
        this.onCueChange('hold', duration);
        this._timer = setTimeout(() => {
          this.cycleCount++;
          this._adaptCadence();
          this._nextPhase('inhale');
        }, duration * 1000);
        break;
    }

    this.onCadenceUpdate({ ...this.cadence }, this.cycleCount);
  }

  /** The core adaptation logic — runs after each full breath cycle. */
  _adaptCadence() {
    const ab = this._autonomicBalance; // -1 (stressed) to +1 (calm)
    const comp = this._compliance;
    const rate = ADAPTATION_RATE;

    const target = BASE_CADENCES[this.goal];

    if (this.goal === SessionGoal.CALM) {
      // If user is stressed (ab < 0), slow down and extend exhale
      // If already calm (ab > 0), gently maintain
      const stressFactor = Math.max(0, -ab); // 0..1 how stressed
      const calmFactor = Math.max(0, ab);

      this.cadence.exhale += rate * (stressFactor * 1.5 - calmFactor * 0.3);
      this.cadence.inhale += rate * (stressFactor * 0.5 - calmFactor * 0.2);
      this.cadence.hold1 += rate * stressFactor * 0.3;
      this.cadence.hold2 += rate * stressFactor * 0.3;
    } else if (this.goal === SessionGoal.ENERGIZE) {
      // Gradually shorten cycle if user is keeping up
      if (comp > 0.7) {
        this.cadence.inhale = Math.max(2, this.cadence.inhale - rate * 0.2);
        this.cadence.exhale = Math.max(1.5, this.cadence.exhale - rate * 0.2);
      }
    } else {
      // Balance: converge toward equal ratios
      const avg = (this.cadence.inhale + this.cadence.exhale) / 2;
      this.cadence.inhale += (avg - this.cadence.inhale) * rate;
      this.cadence.exhale += (avg - this.cadence.exhale) * rate;
    }

    // If compliance is low, user is struggling — slow everything down
    if (comp < 0.4) {
      for (const key in this.cadence) {
        this.cadence[key] *= 1 + rate * 0.5;
      }
    }

    // Clamp to reasonable bounds
    for (const key in this.cadence) {
      this.cadence[key] = Math.max(1, Math.min(12, this.cadence[key]));
    }
  }
}
