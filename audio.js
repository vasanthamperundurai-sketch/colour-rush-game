/**
 * Web Audio API synthesizer for COLOR RUSH arcade sound effects.
 * Generates crisp retro-modern synth sounds without external audio files.
 */
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = this._loadMuteState();
  }

  _loadMuteState() {
    try {
      return localStorage.getItem('color_rush_muted_v1') === 'true';
    } catch {
      return false;
    }
  }

  _saveMuteState() {
    try {
      localStorage.setItem('color_rush_muted_v1', String(this.muted));
    } catch {
      // Ignore storage failures in restricted environments
    }
  }

  _ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    this._saveMuteState();
    return this.muted;
  }

  isMuted() {
    return this.muted;
  }

  _playTone({ freq, endFreq = null, type = 'sine', duration = 0.12, gain = 0.16, delay = 0 }) {
    const ctx = this._ensureContext();
    if (!ctx) return;

    const startTime = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }

    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.exponentialRampToValueAtTime(gain, startTime + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  playStart() {
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      this._playTone({
        freq,
        type: 'triangle',
        duration: 0.11,
        gain: 0.14,
        delay: i * 0.065,
      });
    });
  }

  playCorrect(streak = 1) {
    // Pitch subtly climbs with streak for exciting arcade momentum
    const semitoneBoost = Math.min(streak - 1, 10);
    const baseFreq = 523.25 * Math.pow(2, semitoneBoost / 12);

    this._playTone({
      freq: baseFreq,
      endFreq: baseFreq * 1.25,
      type: 'triangle',
      duration: 0.11,
      gain: 0.18,
    });
    this._playTone({
      freq: baseFreq * 1.5,
      type: 'sine',
      duration: 0.14,
      gain: 0.1,
      delay: 0.035,
    });
  }

  playWrong() {
    this._playTone({
      freq: 210,
      endFreq: 110,
      type: 'sawtooth',
      duration: 0.18,
      gain: 0.12,
    });
  }

  playTick() {
    this._playTone({
      freq: 920,
      type: 'sine',
      duration: 0.05,
      gain: 0.08,
    });
  }

  playGameOver(isNewRecord = false) {
    if (isNewRecord) {
      const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      fanfare.forEach((freq, i) => {
        this._playTone({
          freq,
          type: 'triangle',
          duration: 0.2,
          gain: 0.15,
          delay: i * 0.08,
        });
      });
    } else {
      const endNotes = [587.33, 493.88, 392.0];
      endNotes.forEach((freq, i) => {
        this._playTone({
          freq,
          type: 'sine',
          duration: 0.18,
          gain: 0.14,
          delay: i * 0.09,
        });
      });
    }
  }
}

window.SoundEngine = SoundEngine;
