// The listener on the audio thread: hears every sample, even when the picture or the UI is busy.
import { Listener } from './listen.js';
import { WEIGHTS } from './listen-weights.js';

class ListenNode extends AudioWorkletProcessor {
  constructor() {
    super();
    this.L = new Listener(sampleRate, WEIGHTS);
    this.port.onmessage = (e) => { if (e.data.sens) Object.assign(this.L.sens, e.data.sens); };
    this.send = (f) => { this.port.postMessage({ hits: f.hits, part: Array.from(f.part), bass: f.bass, mel: f.mel, width: f.width, build: f.build, beat: f.beat }); };
  }
  process(inputs) {
    const i = inputs[0];
    if (i && i[0]) this.L.push(i[0], i[1], this.send);
    return true;
  }
}
registerProcessor('resonance-listen', ListenNode);
