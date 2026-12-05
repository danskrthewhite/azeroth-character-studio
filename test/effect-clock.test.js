import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EffectClock, freezeAll } from '../src/effect-clock.js';
test('effects pause, seek and run independently',()=>{
 const clock=new EffectClock();
 clock.setSpeed(2); clock.update(0.1);
 assert.equal(clock.time,0.2);
 clock.setPlaying(false); clock.update(1);
 assert.equal(clock.time,0.2);
 clock.seek(3); assert.equal(clock.phase(2),0.5);
 clock.setPlaying(true); clock.update(100);
 assert.equal(clock.time,3.2);
});
test('freeze all stops both timelines',()=>{
 const clock=new EffectClock();
 const animation={playing:true,toggle(){this.playing=!this.playing;}};
 freezeAll(animation,clock); freezeAll(animation,clock);
 assert.equal(animation.playing,false); assert.equal(clock.playing,false);
 assert.throws(()=>clock.seek(-1));
 assert.throws(()=>clock.setSpeed(NaN));
});
