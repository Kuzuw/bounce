/** Mikrofonu ses iş parçacığında toplar; sayfa takılsa da kayıtta boşluk olmaz. */
class Kayit extends AudioWorkletProcessor {
  constructor() {
    super();
    this.part = new Float32Array(2048);
    this.at = 0;
  }
  process([input]) {
    const sound = input[0];
    if (!sound) return true;
    for (const value of sound) {
      this.part[this.at++] = value;
      if (this.at === this.part.length) {
        this.port.postMessage(this.part.slice());
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor('kayit', Kayit);
