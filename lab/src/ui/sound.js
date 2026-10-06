// Tiny synthesized sounds, so the lab needs no audio files.

let ctx = null;
let muted = false;

function audio() {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

export function setMuted(v) {
  muted = v;
}

export function isMuted() {
  return muted;
}

// A cartoon quack: a buzzy tone that bends down, through a nasal filter.
export function quack() {
  if (muted) return;
  const a = audio(), t = a.currentTime;
  const osc = a.createOscillator();
  const filter = a.createBiquadFilter();
  const gain = a.createGain();
  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(520 + Math.random() * 60, t);
  osc.frequency.exponentialRampToValueAtTime(300, t + 0.18);
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(1300, t);
  filter.Q.value = 4;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  osc.connect(filter).connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + 0.25);
}

function chime(freqs, step = 0.08, type = "triangle", volume = 0.18) {
  if (muted) return;
  const a = audio(), t0 = a.currentTime;
  freqs.forEach((f, i) => {
    const t = t0 + i * step;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = type;
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + 0.35);
  });
}

export const star = () => chime([880, 1320, 1760]);
export const success = () => chime([523, 659, 784, 1047], 0.09);
export const oops = () => chime([330, 247], 0.12, "square", 0.08);
