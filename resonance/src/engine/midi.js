// Web MIDI input: parses messages and hands them to the app (which owns the MIDI MAP)

export class Midi {
  constructor() {
    this.access = null;
    this.onActivity = null;
    this.onMessage = null; // (kind 'cc'|'note'|'noteoff', ch, num, value 0..1) - the app routes it (MIDI MAP)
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

  handle(data) {
    const [st, num, val] = data;
    const type = st & 0xf0, ch = st & 0x0f;
    let kind, value;
    if (type === 0xb0) { kind = 'cc'; value = val / 127; }
    else if (type === 0x90 && val > 0) { kind = 'note'; value = val / 127; }
    else if (type === 0x80 || (type === 0x90 && val === 0)) { kind = 'noteoff'; value = 0; }
    else return;
    if (this.onActivity) this.onActivity(kind, ch, num, val);
    if (this.onMessage) this.onMessage(kind, ch, num, value);
  }
}
