/**
 * UNO Show 'Em No Mercy — Zero-dependency Web Audio SFX & Groove Music Engine
 */
(function (global) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      this.musicEnabled = localStorage.getItem('uno_music') !== 'off';
      this.musicTimer = null;
      this.musicStep = 0;
      this.musicGain = null;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.musicGain && this.ctx) {
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.muted || !this.musicEnabled ? 0 : 0.14;
        this.musicGain.connect(this.ctx.destination);
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
      if (this.musicGain && this.ctx) {
        this.musicGain.gain.setTargetAtTime(
          this.muted || !this.musicEnabled ? 0 : 0.14,
          this.ctx.currentTime,
          0.06
        );
      }
    }

    setMusicEnabled(enabled) {
      this.musicEnabled = Boolean(enabled);
      localStorage.setItem('uno_music', this.musicEnabled ? 'on' : 'off');
      if (this.musicEnabled) {
        this.startMusic();
      } else {
        this.stopMusic();
      }
      if (this.musicGain && this.ctx) {
        this.musicGain.gain.setTargetAtTime(
          this.muted || !this.musicEnabled ? 0 : 0.14,
          this.ctx.currentTime,
          0.08
        );
      }
    }

    startMusic() {
      if (!this.musicEnabled || this.musicTimer) return;
      const ctx = this.ensureContext();
      if (!ctx) return;

      // Upbeat chill arcade chord loop (Am9 -> Fmaj7 -> Dm9 -> E7sus4/E7) at ~104 BPM
      const chords = [
        [220.0, 261.63, 329.63, 493.88], // Am9
        [174.61, 220.0, 261.63, 329.63], // Fmaj7
        [146.83, 174.61, 220.0, 329.63], // Dm9
        [164.81, 207.65, 246.94, 293.66], // E7
      ];
      const bassNotes = [110.0, 87.31, 73.42, 82.41];
      const melodyPattern = [
        523.25, 0, 659.25, 587.33, 523.25, 0, 440.0, 0,
        440.0, 0, 523.25, 659.25, 587.33, 0, 523.25, 0,
        349.23, 0, 440.0, 523.25, 493.88, 0, 440.0, 0,
        329.63, 392.0, 440.0, 0, 493.88, 0, 392.0, 0,
      ];

      const stepMs = 144; // 16th-ish groove pulse (~104 BPM 8th notes)

      this.musicTimer = setInterval(() => {
        if (this.muted || !this.musicEnabled) return;
        const c = this.ensureContext();
        if (!c || c.state !== 'running' || !this.musicGain) return;

        const step = this.musicStep % 32;
        const bar = Math.floor(step / 8);
        const beatInBar = step % 8;
        const now = c.currentTime;

        // Soft pad chord on beat 0 & syncopated beat 3
        if (beatInBar === 0 || beatInBar === 3) {
          const chord = chords[bar];
          const dur = beatInBar === 0 ? 0.38 : 0.24;
          for (const freq of chord) {
            this.musicNote(freq, dur, 'triangle', 0.12, now);
          }
        }

        // Warm groovy bass on 0, 2, 4, 6
        if (beatInBar % 2 === 0) {
          const bassFreq = bassNotes[bar] * (beatInBar === 4 ? 1.5 : 1);
          this.musicNote(bassFreq, 0.22, 'sine', 0.34, now);
        }

        // Light bell/pluck melody
        const mel = melodyPattern[step];
        if (mel > 0) {
          this.musicNote(mel, 0.18, 'sine', 0.16, now);
        }

        // Subtle soft hi-hat tick on odd steps
        if (beatInBar % 2 === 1) {
          this.musicHiHat(now);
        }

        this.musicStep = (this.musicStep + 1) % 32;
      }, stepMs);
    }

    stopMusic() {
      if (this.musicTimer) {
        clearInterval(this.musicTimer);
        this.musicTimer = null;
      }
    }

    musicNote(freq, duration, type, vol, startTime) {
      const ctx = this.ctx;
      if (!ctx || !this.musicGain) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);
      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.linearRampToValueAtTime(vol, startTime + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);
      osc.connect(gain);
      gain.connect(this.musicGain);
      osc.start(startTime);
      osc.stop(startTime + duration + 0.02);
    }

    musicHiHat(startTime) {
      const ctx = this.ctx;
      if (!ctx || !this.musicGain) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(6400, startTime);
      gain.gain.setValueAtTime(0.022, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.03);
      osc.connect(gain);
      gain.connect(this.musicGain);
      osc.start(startTime);
      osc.stop(startTime + 0.04);
    }

    tone(freq, duration, type = 'sine', volume = 0.14, delay = 0, endFreq = null) {
      if (this.muted) return;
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

    playerLeft() {
      this.tone(340, 0.12, 'triangle', 0.14, 0, 220);
      this.tone(220, 0.18, 'triangle', 0.12, 0.1, 160);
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
