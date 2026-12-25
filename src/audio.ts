// Tiny synthesized sound effects (no assets). Starts on the first user gesture.
import { type ProjStyle } from './sim';

let ac: AudioContext | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = false;
try {
  muted = localStorage.getItem('legionrun.muted') === '1';
} catch {
  // storage blocked or absent
}
const last: Record<string, number> = {};

function ctx(): AudioContext | null {
  if (muted) return null;
  if (!ac) {
    try {
      ac = new AudioContext();
    } catch {
      return null;
    }
  }
  // iOS also reports 'interrupted' after a call or a locked screen, and stays silent until resumed.
  if (ac.state !== 'running') ac.resume().catch(() => {});
  return ac;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0) {
  const a = ctx();
  if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise(dur: number, filterType: BiquadFilterType, freq: number, vol: number, delay = 0) {
  const a = ctx();
  if (!a) return;
  if (!noiseBuf) {
    const len = Math.floor(a.sampleRate * 0.4);
    noiseBuf = a.createBuffer(1, len, a.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  const t0 = a.currentTime + delay;
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  const flt = a.createBiquadFilter();
  flt.type = filterType;
  flt.frequency.setValueAtTime(freq, t0);
  const g = a.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(flt).connect(g).connect(a.destination);
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

function throttled(key: string, minMs: number): boolean {
  const n = performance.now();
  if (n - (last[key] ?? 0) < minMs) return false;
  last[key] = n;
  return true;
}

export const sfx = {
  isMuted(): boolean {
    return muted;
  },
  toggleMute(): boolean {
    muted = !muted;
    try {
      localStorage.setItem('legionrun.muted', muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    return muted;
  },
  unlock() {
    ctx();
  },
  gateGood() {
    tone(420, 0.09, 'square', 0.06, 840);
    tone(630, 0.12, 'square', 0.05, 1260, 0.06);
  },
  gateBad() {
    tone(300, 0.25, 'sawtooth', 0.07, 90);
  },
  pickup() {
    tone(660, 0.08, 'triangle', 0.07);
    tone(990, 0.12, 'triangle', 0.07, undefined, 0.07);
  },
  rankUp() {
    [392, 523, 659, 784].forEach((f, i) => tone(f, 0.22, 'triangle', 0.08, undefined, i * 0.08));
    noise(0.2, 'bandpass', 1800, 0.04, 0.24);
  },
  shot(proj: ProjStyle = 'javelin') {
    if (!throttled('shot', 70)) return;
    if (proj === 'stone') {
      noise(0.04, 'bandpass', 1400, 0.025);
      tone(520 + Math.random() * 140, 0.035, 'triangle', 0.025, 240);
    } else if (proj === 'bolt') {
      tone(1100 + Math.random() * 220, 0.035, 'triangle', 0.03, 450);
    } else if (proj === 'arrow') {
      tone(760 + Math.random() * 180, 0.045, 'sine', 0.025, 360);
    } else {
      tone(900 + Math.random() * 300, 0.04, 'square', 0.02, 400);
    }
  },
  hit() {
    if (throttled('hit', 90)) tone(180 + Math.random() * 60, 0.05, 'sawtooth', 0.03, 90);
  },
  crash() {
    tone(110, 0.3, 'sawtooth', 0.12, 40);
    noise(0.22, 'lowpass', 380, 0.1);
  },
  barrelBreak() {
    noise(0.14, 'bandpass', 900, 0.09);
    tone(220, 0.12, 'triangle', 0.06, 95);
  },
  gateFlip() {
    tone(440, 0.08, 'triangle', 0.07, 660);
    tone(660, 0.14, 'triangle', 0.07, 990, 0.06);
  },
  barrageWarn() {
    tone(360, 0.16, 'sawtooth', 0.05, 420);
  },
  barrageHit() {
    noise(0.28, 'lowpass', 520, 0.11);
    tone(95, 0.28, 'sawtooth', 0.09, 42);
  },
  bossHorn() {
    tone(146, 0.35, 'sawtooth', 0.08, 142);
    tone(220, 0.5, 'sawtooth', 0.08, 214, 0.22);
  },
  foeDown() {
    tone(200, 0.18, 'square', 0.07, 60);
    tone(520, 0.1, 'triangle', 0.05, 1040, 0.05);
  },
  skill() {
    tone(300, 0.3, 'sawtooth', 0.06, 900);
  },
  finale() {
    tone(220, 0.22, 'sawtooth', 0.06, 220);
    tone(330, 0.38, 'sawtooth', 0.07, 324, 0.18);
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.18, 'square', 0.06, undefined, i * 0.11));
  },
  lose() {
    [392, 330, 262, 196].forEach((f, i) => tone(f, 0.3, 'sawtooth', 0.06, undefined, i * 0.16));
  },
};
