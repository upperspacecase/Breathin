/**
 * Biometrics module — heart rate and HRV from Web Bluetooth (wearable)
 * or simulated for demo/development.
 *
 * Connects to a Bluetooth heart rate monitor (standard HR service 0x180D)
 * and streams beat-to-beat intervals for HRV computation.
 */

export class Biometrics {
  constructor(options = {}) {
    this.onHeartRate = options.onHeartRate || (() => {});
    this.onHRV = options.onHRV || (() => {});
    this.onStateChange = options.onStateChange || (() => {});

    this.hr = 0;
    this.hrv = 0; // RMSSD in ms
    this.rrIntervals = [];
    this.maxRR = 20; // keep last N intervals
    this.device = null;
    this.connected = false;
    this.simulated = false;
    this._simInterval = null;
  }

  /** Attempt real Bluetooth connection, fall back to simulation. */
  async start() {
    if (navigator.bluetooth) {
      try {
        await this._connectBluetooth();
        return;
      } catch (e) {
        console.warn('Bluetooth unavailable or denied, using simulation:', e.message);
      }
    }
    this._startSimulation();
  }

  stop() {
    if (this._simInterval) clearInterval(this._simInterval);
    if (this.device && this.device.gatt.connected) {
      this.device.gatt.disconnect();
    }
    this.connected = false;
    this.simulated = false;
    this.onStateChange('disconnected');
  }

  /** Connect to a standard Bluetooth HR monitor. */
  async _connectBluetooth() {
    this.device = await navigator.bluetooth.requestDevice({
      filters: [{ services: ['heart_rate'] }],
    });
    const server = await this.device.gatt.connect();
    const service = await server.getPrimaryService('heart_rate');
    const char = await service.getCharacteristic('heart_rate_measurement');

    char.addEventListener('characteristicvaluechanged', (event) => {
      this._handleHRData(event.target.value);
    });
    await char.startNotifications();

    this.connected = true;
    this.simulated = false;
    this.onStateChange('connected');
  }

  _handleHRData(dataView) {
    const flags = dataView.getUint8(0);
    const is16Bit = flags & 0x01;
    const hr = is16Bit ? dataView.getUint16(1, true) : dataView.getUint8(1);

    this.hr = hr;
    this.onHeartRate(hr);

    // Extract RR intervals if present
    const hasRR = flags & 0x10;
    if (hasRR) {
      let offset = is16Bit ? 3 : 2;
      // Skip energy expended if present
      if (flags & 0x08) offset += 2;
      while (offset + 1 < dataView.byteLength) {
        const rr = dataView.getUint16(offset, true) / 1024 * 1000; // convert to ms
        this.rrIntervals.push(rr);
        if (this.rrIntervals.length > this.maxRR) this.rrIntervals.shift();
        offset += 2;
      }
      this._computeHRV();
    }
  }

  /** Simulate realistic HR and HRV data for demo/dev. */
  _startSimulation() {
    this.simulated = true;
    this.connected = true;
    this.onStateChange('simulated');

    let baseHR = 72;
    let baseRR = 60000 / baseHR;

    this._simInterval = setInterval(() => {
      // Add realistic variation
      const variation = (Math.random() - 0.5) * 8;
      baseHR = Math.max(55, Math.min(100, baseHR + (Math.random() - 0.5) * 2));
      this.hr = Math.round(baseHR + variation);

      const rrVariation = (Math.random() - 0.5) * 60;
      baseRR = 60000 / this.hr;
      const rr = baseRR + rrVariation;

      this.rrIntervals.push(rr);
      if (this.rrIntervals.length > this.maxRR) this.rrIntervals.shift();

      this.onHeartRate(this.hr);
      this._computeHRV();
    }, 1000);
  }

  /** Compute RMSSD — the gold-standard short-term HRV metric. */
  _computeHRV() {
    if (this.rrIntervals.length < 3) return;
    let sumSqDiff = 0;
    for (let i = 1; i < this.rrIntervals.length; i++) {
      const diff = this.rrIntervals[i] - this.rrIntervals[i - 1];
      sumSqDiff += diff * diff;
    }
    this.hrv = Math.sqrt(sumSqDiff / (this.rrIntervals.length - 1));
    this.onHRV(Math.round(this.hrv));
  }

  /**
   * Estimate autonomic state from current HRV + HR.
   * Returns a value from -1 (highly sympathetic/stressed) to +1 (parasympathetic/calm).
   */
  getAutonomicBalance() {
    if (this.rrIntervals.length < 3) return 0;

    // Higher HRV and lower HR → more parasympathetic
    const hrvScore = Math.min(this.hrv / 80, 1); // normalize: 80ms RMSSD = fully calm
    const hrScore = 1 - Math.min(Math.max((this.hr - 50) / 50, 0), 1); // 50bpm=calm, 100bpm=stressed

    return (hrvScore * 0.7 + hrScore * 0.3) * 2 - 1; // map to -1..+1
  }
}
