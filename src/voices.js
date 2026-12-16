/**
 * Voices: residents read their lines aloud with the browser's own speech
 * synthesis. Off by default, switched on from the Overheard header, and
 * remembered per browser. Each person keeps one voice, pitch and pace for the
 * night, picked from their name. Lines are dropped rather than queued when
 * speech falls behind, so the voices never lag far behind the bubbles.
 */

const KEY = 'usds-city:voices';
const MAX_PENDING = 2;

/** A stable small number from a string, so a name always gets the same voice. */
export function hash(s) {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}

/** Pitch and rate for a name: in [0.8, 1.25] and [0.92, 1.1], away from the robotic extremes. */
export function voiceShape(name) {
  const h = hash(name);
  return { pitch: 0.8 + ((h % 1000) / 1000) * 0.45, rate: 0.92 + (((h >>> 10) % 1000) / 1000) * 0.18 };
}

export class Voices {
  constructor() {
    this.synth = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined' ? speechSynthesis : null;
    this.supported = !!this.synth;
    let saved = null;
    try {
      saved = localStorage.getItem(KEY);
    } catch {
      // Storage blocked: voices start off.
    }
    this.on = this.supported && saved === 'on';
    this.pending = 0;
    this.list = [];
    if (this.synth) {
      const load = () => {
        const all = this.synth.getVoices();
        const en = all.filter((v) => /^en(-|_|$)/i.test(v.lang));
        this.list = en.length ? en : all;
      };
      load();
      this.synth.addEventListener?.('voiceschanged', load);
    }
    // A hidden tab should not keep talking.
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.hidden && this.stop());
  }

  set(on) {
    this.on = this.supported && !!on;
    try {
      localStorage.setItem(KEY, this.on ? 'on' : 'off');
    } catch {
      // Storage blocked: the choice lasts until the page closes.
    }
    if (!this.on) this.stop();
  }

  stop() {
    this.synth?.cancel();
    this.pending = 0;
  }

  /** Say a line as this person. Silently skipped when off, hidden, or speech is behind. */
  speak(name, text) {
    if (!this.on || !this.synth || !text) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (this.pending >= MAX_PENDING) return;
    const u = new SpeechSynthesisUtterance(String(text).slice(0, 220));
    const { pitch, rate } = voiceShape(name);
    if (this.list.length) u.voice = this.list[hash(`${name}:voice`) % this.list.length];
    u.lang = u.voice?.lang || 'en-GB';
    u.pitch = pitch;
    u.rate = rate;
    u.volume = 0.9;
    this.pending++;
    const done = () => (this.pending = Math.max(0, this.pending - 1));
    u.onend = done;
    u.onerror = done;
    this.synth.speak(u);
  }
}
