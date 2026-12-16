// Tiny synthesized sound effects (no assets). Starts on the first user gesture.
let ac: AudioContext | null = null;
let muted = typeof localStorage !== 'undefined' && localStorage.getItem('legionrun.muted') === '1';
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
  if (ac.state === 'suspended') void ac.resume();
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
  shot() {
    if (throttled('shot', 70)) tone(900 + Math.random() * 300, 0.04, 'square', 0.02, 400);
  },
  hit() {
    if (throttled('hit', 90)) tone(180 + Math.random() * 60, 0.05, 'sawtooth', 0.03, 90);
  },
  crash() {
    tone(110, 0.3, 'sawtooth', 0.12, 40);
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
