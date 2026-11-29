// Gravity Forge boot and the one loop: input is read every frame, the world advances
// in fixed 1/60 s steps (several in a slow frame, none in a fast one), and the renderer
// paints what is there. The game moves between five screens: title, play, paused,
// won and lost. Sound is synthesized with the Web Audio API — no audio files.
//
// ?seed=N fixes the demo randomness. ?shot=start|play|end (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady.

import { BEST_KEY, FIELD, STEP } from './config.js';
import { createWorld, EVENT_BOUNCE, EVENT_BREAK, EVENT_DELETE, EVENT_EXPLODE, EVENT_LOSE, EVENT_PLACE, EVENT_WIN } from './world.js';
import { ACTION_CLEAR, ACTION_CONFIRM, ACTION_PAUSE, createInput } from './input.js';
import { createRenderer, SCREEN_LOST, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WON } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

/** Tiny seeded random (mulberry32) so the screenshot scenes are repeatable. */
function createRandom(seedValue) {
  let a = seedValue | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

/** ---- Sound: small Web Audio synth, created on the first user gesture. ---- */
let audioContext = null;
let soundOn = true;

function ensureAudio() {
  if (audioContext === null) {
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      audioContext = new Ctor();
    } catch {
      audioContext = null;
    }
  }
  if (audioContext !== null && audioContext.state === 'suspended') audioContext.resume();
  return audioContext;
}

function tone(freq, duration, type, gain, slideTo) {
  if (!soundOn) return;
  const ctx = ensureAudio();
  if (ctx === null) return;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ctx.currentTime + duration);
  amp.gain.setValueAtTime(gain, ctx.currentTime);
  amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + duration);
}

function noiseBurst(duration, gain, lowFreq) {
  if (!soundOn) return;
  const ctx = ensureAudio();
  if (ctx === null) return;
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = lowFreq;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, ctx.currentTime);
  amp.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  source.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  source.start();
}

function playEvents(events) {
  if (events & EVENT_PLACE) tone(240, 0.09, 'triangle', 0.16, 180);
  if (events & EVENT_DELETE) tone(320, 0.08, 'sine', 0.12, 200);
  if (events & EVENT_BREAK) noiseBurst(0.16, 0.22, 900);
  if (events & EVENT_BOUNCE) tone(520, 0.1, 'sine', 0.12, 760);
  if (events & EVENT_EXPLODE) {
    noiseBurst(0.5, 0.5, 320);
    tone(90, 0.45, 'sine', 0.4, 36);
  }
  if (events & EVENT_WIN) {
    [523, 659, 784, 1047].forEach((freq, i) => {
      window.setTimeout(() => tone(freq, 0.22, 'triangle', 0.2), i * 130);
    });
  }
  if (events & EVENT_LOSE) {
    [330, 262, 196].forEach((freq, i) => {
      window.setTimeout(() => tone(freq, 0.25, 'sawtooth', 0.1), i * 160);
    });
  }
}

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best, {
      mouseX: FIELD.width / 2,
      mouseY: FIELD.groundY - 200,
      mouseInField: false,
      canPlace: true,
      ghostAngle: 0,
    });
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas, renderer.toLogical);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();

  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    ensureAudio();
    world.reset();
    accumulator = 0;
    screen = SCREEN_PLAY;
    announce('Playing. Build a tower to the golden line.');
  }

  function finishRound() {
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_CONFIRM) {
      if (screen === SCREEN_TITLE || screen === SCREEN_WON || screen === SCREEN_LOST) startGame();
      else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (actions & ACTION_CLEAR && screen === SCREEN_PLAY) {
      world.reset();
      announce('Cleared. Build again.');
    }
  }

  function handlePointer() {
    const events = input.takePointerEvents();
    for (const event of events) {
      if (event.type === 'place' && screen === SCREEN_PLAY) {
        ensureAudio();
        const body = world.placeBlock(world.state.selectedMaterial, event.x, event.y, event.angle);
        if (body !== null) playEvents(EVENT_PLACE);
      } else if (event.type === 'delete' && screen === SCREEN_PLAY) {
        if (world.deleteBlockAt(event.x, event.y)) playEvents(EVENT_DELETE);
      }
    }
  }

  function step() {
    const events = world.step(STEP, screen === SCREEN_TITLE);
    playEvents(events);
    if (events & (EVENT_WIN | EVENT_LOSE)) {
      finishRound();
      screen = (events & EVENT_WIN) ? SCREEN_WON : SCREEN_LOST;
      announce(world.state.status === 'won'
        ? `Tower complete! Score ${world.state.score}. Best ${best}.`
        : `${world.state.statusMessage} Score ${world.state.score}. Best ${best}.`);
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    handlePointer();
    world.state.selectedMaterial = input.selectedMaterial();
    world.state.ghostAngle = input.ghostAngle();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    const pointer = input.pointer;
    const ui = {
      mouseX: pointer.x,
      mouseY: pointer.y,
      mouseInField: pointer.inField && screen === SCREEN_PLAY,
      canPlace: world.canPlaceAt(world.state.selectedMaterial, pointer.x, pointer.y),
      ghostAngle: input.ghostAngle(),
    };
    renderer.draw(world.state, screen, best, ui);
  }

  // The title screen's backdrop: a demo tower off to the left, clear of the panel,
  // swaying gently under the same physics.
  world.buildDemoTower(6, true, 180);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'KeyM') soundOn = !soundOn;
  });

  announce('Gravity Forge. Click or press Space to start building.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
