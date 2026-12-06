/**
 * UNO Show 'Em No Mercy — Zero-dependency Web Audio Synthesizer
 */
(function (global) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    tone(freq, duration, type = 'sine', volume = 0.14, delay = 0, endFreq = null) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playCard() {
      this.tone(360, 0.07, 'triangle', 0.14, 0, 520);
    }

    drawCard() {
      this.tone(240, 0.06, 'sine', 0.1, 0, 170);
    }

    yourTurn() {
      this.tone(523.25, 0.09, 'sine', 0.11, 0);
      this.tone(659.25, 0.12, 'sine', 0.12, 0.07);
    }

    dangerStack() {
      this.tone(180, 0.14, 'sawtooth', 0.12, 0, 130);
      this.tone(220, 0.16, 'sawtooth', 0.12, 0.08, 150);
    }

    unoShout() {
      this.tone(587.33, 0.1, 'triangle', 0.16, 0);
      this.tone(880, 0.22, 'triangle', 0.18, 0.09);
    }

    knockout() {
      this.tone(150, 0.28, 'sawtooth', 0.18, 0, 55);
      this.tone(110, 0.35, 'square', 0.14, 0.12, 42);
    }

    win() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => {
        this.tone(n, 0.22, 'triangle', 0.16, i * 0.09);
      });
    }

    pop() {
      this.tone(620, 0.05, 'sine', 0.08, 0, 820);
    }
  }

  global.UnoNoMercy = global.UnoNoMercy || {};
  global.UnoNoMercy.Audio = new SoundEngine();
})(window);
