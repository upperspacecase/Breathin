/**
 * Breathin App — main controller.
 * Wires together breath detection, biometrics, adaptive pacer, and visualizer.
 */

import { BreathDetector, BreathPhase } from './breath-detector.js';
import { Biometrics } from './biometrics.js';
import { AdaptivePacer, SessionGoal } from './adaptive-pacer.js';
import { Visualizer } from './visualizer.js';

class BreathinApp {
  constructor() {
    this.detector = null;
    this.biometrics = null;
    this.pacer = null;
    this.visualizer = null;
    this.isRunning = false;

    this._initDOM();
    this._initVisualizer();
  }

  _initDOM() {
    // Controls
    this.startBtn = document.getElementById('start-btn');
    this.stopBtn = document.getElementById('stop-btn');
    this.goalSelect = document.getElementById('goal-select');

    // Displays
    this.cueLabel = document.getElementById('cue-label');
    this.cueInstruction = document.getElementById('cue-instruction');
    this.hrDisplay = document.getElementById('hr-value');
    this.hrvDisplay = document.getElementById('hrv-value');
    this.cycleDisplay = document.getElementById('cycle-count');
    this.cadenceDisplay = document.getElementById('cadence-display');
    this.bioStatus = document.getElementById('bio-status');
    this.phaseTimer = document.getElementById('phase-timer');

    // Events
    this.startBtn.addEventListener('click', () => this.start());
    this.stopBtn.addEventListener('click', () => this.stop());
    this.goalSelect.addEventListener('change', (e) => {
      if (this.pacer) this.pacer.setGoal(e.target.value);
    });
  }

  _initVisualizer() {
    const canvas = document.getElementById('breath-canvas');
    this.visualizer = new Visualizer(canvas);
    this.visualizer.start();
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;

    this.startBtn.classList.add('hidden');
    this.stopBtn.classList.remove('hidden');
    document.getElementById('session-stats').classList.remove('hidden');

    const goal = this.goalSelect.value;

    // Initialize biometrics
    this.biometrics = new Biometrics({
      onHeartRate: (hr) => {
        this.hrDisplay.textContent = hr;
        if (this.pacer) {
          this.pacer.reportAutonomicBalance(this.biometrics.getAutonomicBalance());
        }
        this.visualizer.setAutonomicBalance(this.biometrics.getAutonomicBalance());
      },
      onHRV: (hrv) => {
        this.hrvDisplay.textContent = hrv;
      },
      onStateChange: (state) => {
        this.bioStatus.textContent = state === 'simulated' ? 'Simulated' : state === 'connected' ? 'Connected' : 'Off';
        this.bioStatus.className = 'bio-status ' + state;
      },
    });

    // Initialize adaptive pacer
    this.pacer = new AdaptivePacer({
      goal,
      onCueChange: (phase, duration) => {
        this._updateCue(phase, duration);
      },
      onCadenceUpdate: (cadence, cycle) => {
        this.cycleDisplay.textContent = cycle;
        this.cadenceDisplay.textContent =
          `${cadence.inhale.toFixed(1)}s / ${cadence.hold1.toFixed(1)}s / ${cadence.exhale.toFixed(1)}s / ${cadence.hold2.toFixed(1)}s`;
      },
    });

    // Initialize breath detector
    this.detector = new BreathDetector({
      onPhaseChange: (phase) => {
        if (this.pacer) this.pacer.reportBreathPhase(phase);
      },
      onAmplitude: (amp) => {
        this.visualizer.setAmplitude(amp);
      },
    });

    try {
      await this.detector.start();
    } catch (e) {
      console.warn('Mic access denied:', e.message);
      // App still works with biometrics-only
    }

    await this.biometrics.start();
    this.pacer.start();

    this._updateLoop();
  }

  stop() {
    this.isRunning = false;
    if (this.detector) this.detector.stop();
    if (this.biometrics) this.biometrics.stop();
    if (this.pacer) this.pacer.stop();

    this.startBtn.classList.remove('hidden');
    this.stopBtn.classList.add('hidden');
    this.cueLabel.textContent = 'Ready';
    this.cueInstruction.textContent = 'Choose a goal and press Start';
    this.cueLabel.className = 'cue-label';
  }

  _updateCue(phase, duration) {
    const labels = {
      inhale: 'Breathe In',
      exhale: 'Breathe Out',
      hold: 'Hold',
      idle: 'Ready',
    };
    const instructions = {
      inhale: 'Slowly fill your lungs',
      exhale: 'Let it all go',
      hold: 'Be still',
      idle: '',
    };

    this.cueLabel.textContent = labels[phase] || phase;
    this.cueLabel.className = 'cue-label phase-' + phase;
    this.cueInstruction.textContent = instructions[phase] || '';
  }

  _updateLoop() {
    if (!this.isRunning) return;

    const progress = this.pacer.getPhaseProgress();
    this.visualizer.setPhase(this.pacer.currentCue, progress);

    // Update phase timer countdown
    const duration = this.pacer._currentPhaseDuration();
    const remaining = Math.max(0, duration * (1 - progress));
    this.phaseTimer.textContent = remaining.toFixed(1) + 's';

    requestAnimationFrame(() => this._updateLoop());
  }
}

// Boot
document.addEventListener('DOMContentLoaded', () => {
  new BreathinApp();
});
