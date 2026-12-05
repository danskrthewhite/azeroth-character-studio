// Independent material/particle timeline; adapters will consume native effect data.
export class EffectClock {
  constructor() { this.time = 0; this.playing = true; this.speed = 1; }
  setPlaying(value) { this.playing = Boolean(value); }
  setSpeed(value) {
    if (!Number.isFinite(value) || value < 0 || value > 8) throw new Error('Invalid effect speed');
    this.speed = value;
  }
  seek(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid effect time');
    this.time = seconds;
    return this.time;
  }
  update(delta) {
    if (!Number.isFinite(delta) || delta < 0) throw new Error('Invalid effect delta');
    if (this.playing) this.time += Math.min(delta, 0.1) * this.speed;
    return this.time;
  }
  phase(period) {
    if (!Number.isFinite(period) || period <= 0) throw new Error('Invalid effect period');
    return (this.time % period) / period;
  }
}
export function freezeAll(animation, effects) {
  if (animation?.playing) animation.toggle();
  effects.setPlaying(false);
}
