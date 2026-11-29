// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, so the frame is what a real
// game looks like and the same seed always gives the same frame.
import { FIELD, MATERIALS, STEP } from './config.js';
import { createBody, stepPhysics } from './physics.js';
import { SOLVER_ITERATIONS } from './config.js';
import { SCREEN_PLAY, SCREEN_TITLE, SCREEN_WON } from './render.js';

/** Deterministic random (mulberry32) so the same seed always stages the same scene. */
function seededRandom(seedValue) {
  let a = seedValue | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const START_LAYERS = 6;
const PLAY_LAYERS = 9;
const END_LAYERS = 13;
const SETTLE_STEPS = 120;

/** Stack `layers` blocks at `centreX` and let them settle under real physics. */
function stackTower(world, layers, jitter, random, centreX) {
  world.reset();
  const keys = ['stone', 'wood', 'stone', 'wood', 'metal', 'wood', 'stone'];
  let y = FIELD.groundY;
  for (let layer = 0; layer < layers; layer += 1) {
    const material = MATERIALS[keys[layer % keys.length]];
    y -= material.height;
    const body = createBody(material, centreX + (jitter ? (random() - 0.5) * 8 : 0), y + material.height / 2, jitter ? (random() - 0.5) * 0.05 : 0);
    world.state.bodies.push(body);
    world.state.budgetUsed += 1;
    world.state.blocksPlaced += 1;
  }
  for (let i = 0; i < SETTLE_STEPS; i += 1) {
    stepPhysics(world.state.bodies, STEP, SOLVER_ITERATIONS, null);
  }
  for (const body of world.state.bodies) {
    body.sleeping = true;
    body.vx = 0;
    body.vy = 0;
    body.angularVel = 0;
  }
  world.refreshHeights();
  world.countStructures();
}

/** Drop a few loose blocks above the tower so the play scene has motion. */
function dropLooseBlocks(world, count, random, centreX) {
  const keys = ['bouncy', 'wood'];
  for (let i = 0; i < count; i += 1) {
    const material = MATERIALS[keys[i % keys.length]];
    const body = createBody(material, centreX - 120 + random() * 240, 140 + random() * 80, (random() - 0.5) * 0.6);
    body.vx = (random() - 0.5) * 40;
    world.state.bodies.push(body);
    world.state.budgetUsed += 1;
    world.state.blocksPlaced += 1;
  }
}

/**
 * Set `world` to the named scene (start, play or end; any other name is start) and
 * return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  const random = seededRandom(1);
  if (name === 'play') {
    stackTower(world, 8, false, random, FIELD.width / 2);
    dropLooseBlocks(world, 2, random, FIELD.width / 2);
    for (let i = 0; i < 30; i += 1) world.step(STEP, false);
    world.state.score = 148;
    world.state.status = 'play';
    return { screen: SCREEN_PLAY, best: 320 };
  }
  if (name === 'end') {
    stackTower(world, END_LAYERS, false, random, 1100);
    // Confetti over the finished tower.
    for (let i = 0; i < 90; i += 1) {
      const colors = ['#ffd166', '#6fcf97', '#e85d75', '#4fc3f7', '#f2c94c'];
      world.spawnParticles(
        1100 + (random() - 0.5) * 420,
        120 + random() * 160,
        colors[Math.floor(random() * colors.length)],
        1, 30, 240,
      );
    }
    world.state.score = 742;
    world.state.status = 'won';
    world.state.statusMessage = 'Tower held the line!';
    return { screen: SCREEN_WON, best: 742 };
  }
  // start: the title screen over a settled demo tower, off to the left so the
  // panel does not hide it.
  stackTower(world, START_LAYERS, true, random, 180);
  world.state.status = 'title';
  world.state.score = 0;
  return { screen: SCREEN_TITLE, best: 320 };
}
