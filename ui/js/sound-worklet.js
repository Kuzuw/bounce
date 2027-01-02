/** sound.js'teki zinciri çalan sesin arasına koyar. */
import { Chain } from './sound.js';

class Sound extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super();
    this.chain = new Chain(sampleRate, 2).set(processorOptions.sound);
    this.silence = new Float32Array(128);
    this.alive = true;
    this.port.onmessage = ({ data }) => {
      if (data.end) this.alive = false;
      else this.chain.set(data.sound);
    };
  }

  process([input], [output]) {
    output.forEach((side, c) => side.set(input[c] ?? input[0] ?? this.silence.subarray(0, side.length)));
    this.chain.process(output);
    return this.alive;
  }
}
registerProcessor('bounce-sound', Sound);
