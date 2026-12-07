// Web MIDI: CC / note mapping with MIDI-learn
import { registry } from './params.js';

export class Midi {
  constructor() {
    this.access = null;
    this.learnTarget = null; // Param or {action} handler
    this.onLearned = null;
    this.onActivity = null;
    this.actions = []; // {midi, fn} for buttons (scenes, tap)
    this.status = 'off';
  }

  async init() {
    if (!navigator.requestMIDIAccess) { this.status = 'unsupported'; return; }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      const bind = () => { for (const input of this.access.inputs.values()) input.onmidimessage = (e) => this.handle(e.data); };
      bind();
      this.access.onstatechange = bind;
      this.status = `${this.access.inputs.size} input(s)`;
    } catch (e) {
      this.status = 'denied';
    }
  }

  learn(target) { this.learnTarget = target; }

  handle(data) {
    const [st, num, val] = data;
    const type = st & 0xf0, ch = st & 0x0f;
    let kind, value;
    if (type === 0xb0) { kind = 'cc'; value = val / 127; }
    else if (type === 0x90 && val > 0) { kind = 'note'; value = val / 127; }
    else if (type === 0x80 || (type === 0x90 && val === 0)) { kind = 'noteoff'; value = 0; }
    else return;
    if (this.onActivity) this.onActivity(kind, ch, num, val);

    if (this.learnTarget && kind !== 'noteoff') {
      const map = { type: kind, ch, num };
      if (this.learnTarget.isAction) this.learnTarget.midi = map; else this.learnTarget.midi = map;
      const t = this.learnTarget;
      this.learnTarget = null;
      if (this.onLearned) this.onLearned(t);
      return;
    }
    const matchKind = kind === 'noteoff' ? 'note' : kind;
    for (const p of registry.values()) {
      const m = p.midi;
      if (m && m.type === matchKind && m.ch === ch && m.num === num) {
        if (kind === 'cc') p.setNormalized(value);
        else if (kind === 'note') p.setNormalized(p.normalized > 0.5 && p.max - p.min === 1 && p.int ? 0 : 1);
      }
    }
    if (kind === 'note' || (kind === 'cc' && val > 63)) {
      for (const a of this.actions) {
        const m = a.midi;
        if (m && m.type === kind && m.ch === ch && m.num === num) a.fn();
      }
    }
  }
}
