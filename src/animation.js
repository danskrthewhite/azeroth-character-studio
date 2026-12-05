import { AnimationMixer, LoopOnce, LoopRepeat } from 'three';

/** One mixer per model. The UI can scrub without advancing the clock. */
export class AnimationPlayer {
  constructor(model, clips, onFinished) {
    this.model = model;
    this.clips = clips;
    this.mixer = new AnimationMixer(model);
    this.action = null;
    this.playing = false;
    this.mixer.addEventListener('finished', () => {
      this.pause();
      onFinished();
    });
  }

  select(index, loop) {
    this.mixer.stopAllAction();
    this.action = null;
    this.playing = false;
    const clip = this.clips[index];
    if (!clip) return;
    this.action = this.mixer.clipAction(clip);
    this.action.clampWhenFinished = true;
    this.setLoop(loop);
    this.action.play();
    this.pause();
    this.mixer.update(0);
  }

  get duration() { return this.action?.getClip().duration ?? 0; }
  get time() { return this.action?.time ?? 0; }

  setLoop(loop) {
    this.action?.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
  }

  pause() {
    this.playing = false;
    if (this.action) this.action.paused = true;
  }

  toggle() {
    if (!this.action) return;
    if (this.playing) return this.pause();
    if (this.time >= this.duration) this.action.reset().play();
    this.action.enabled = true;
    this.action.paused = false;
    this.playing = true;
  }

  seek(seconds) {
    if (!this.action) return;
    this.pause();
    this.action.enabled = true;
    this.action.time = Math.min(this.duration, Math.max(0, seconds));
    this.mixer.update(0);
  }

  update(delta, speed) {
    if (this.playing) this.mixer.update(delta * speed);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
  }
}
