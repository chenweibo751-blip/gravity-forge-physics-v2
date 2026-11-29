// Gravity Forge world: the game's rules and state, with no drawing and no browser
// in it. Bodies, particles, the block budget, the height goal, win and lose, breaking
// and explosions. step() advances one fixed step and returns sound events as flags,
// so the caller can react without the world knowing about screens or speakers.
import {
  BLOCK_BUDGET, BLAST_IMPULSE, BLAST_RADIUS, COLLAPSE_DROP, COLLAPSE_MIN_PEAK,
  FIELD, MATERIALS, MATERIAL_ORDER, PARTICLE_POOL, PX_PER_METRE,
  REST_SPEED, SOLVER_ITERATIONS, STEP, WIN_HOLD_SECONDS,
} from './config.js';
import { createBody, stepPhysics, wakeBody } from './physics.js';

export const EVENT_PLACE = 1;
export const EVENT_BREAK = 2;
export const EVENT_EXPLODE = 4;
export const EVENT_BOUNCE = 8;
export const EVENT_WIN = 16;
export const EVENT_LOSE = 32;
export const EVENT_DELETE = 64;

/** Two blocks count as touching (one structure) when their centres are this close, relative to size. */
const TOUCH_SLACK = 14;

function makeParticlePool() {
  const pool = [];
  for (let i = 0; i < PARTICLE_POOL; i += 1) {
    pool.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 3, color: '#ffffff', gravity: 900 });
  }
  return pool;
}

export function createWorld(random) {
  const bodies = [];
  const particles = makeParticlePool();
  const state = {
    bodies,
    particles,
    score: 0,
    best: 0,
    blocksPlaced: 0,
    budgetUsed: 0,
    structures: 0,
    maxHeightPx: 0,
    peakHeightPx: 0,
    peakBodyId: -1,
    currentHeightPx: 0,
    stableTime: 0,
    status: 'title', // title | play | won | lost
    statusMessage: '',
    shake: 0,
    elapsed: 0,
    selectedMaterial: 'wood',
    ghostAngle: 0,
  };

  function reset() {
    for (const body of bodies) body.dead = true;
    bodies.length = 0;
    for (const particle of particles) particle.active = false;
    state.score = 0;
    state.blocksPlaced = 0;
    state.budgetUsed = 0;
    state.structures = 0;
    state.maxHeightPx = 0;
    state.peakHeightPx = 0;
    state.peakBodyId = -1;
    state.currentHeightPx = 0;
    state.stableTime = 0;
    state.status = 'play';
    state.statusMessage = '';
    state.shake = 0;
    state.elapsed = 0;
    state.selectedMaterial = 'wood';
    state.ghostAngle = 0;
  }

  function spawnParticles(x, y, color, count, speed, gravity) {
    let spawned = 0;
    for (let i = 0; i < particles.length && spawned < count; i += 1) {
      const p = particles[i];
      if (p.active) continue;
      p.active = true;
      p.x = x;
      p.y = y;
      const angle = random() * Math.PI * 2;
      const power = speed * (0.3 + random() * 0.7);
      p.vx = Math.cos(angle) * power;
      p.vy = Math.sin(angle) * power - speed * 0.25;
      p.maxLife = 0.5 + random() * 0.7;
      p.life = p.maxLife;
      p.size = 2 + random() * 4;
      p.color = color;
      p.gravity = gravity;
      spawned += 1;
    }
  }

  function blockTopY(body) {
    // The highest real corner of the rectangle (not the diagonal): a flat block's
    // top edge is its centre minus half its height, and a leaning block's top corner.
    const cos = Math.cos(body.angle);
    const sin = Math.sin(body.angle);
    const hw = body.width / 2;
    const hh = body.height / 2;
    let top = Infinity;
    const local = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
    for (let i = 0; i < 4; i += 1) {
      const cy = body.y + local[i][0] * sin + local[i][1] * cos;
      if (cy < top) top = cy;
    }
    return top;
  }

  function refreshHeights() {
    let top = FIELD.groundY;
    let topId = -1;
    let topSpeed = 0;
    for (const body of bodies) {
      if (body.dead) continue;
      const topY = blockTopY(body);
      if (topY < top) {
        top = topY;
        topId = body.id;
        topSpeed = Math.hypot(body.vx, body.vy);
      }
    }
    state.currentHeightPx = Math.max(0, FIELD.groundY - top);
    if (state.currentHeightPx > state.maxHeightPx) state.maxHeightPx = state.currentHeightPx;
    if (state.currentHeightPx > state.peakHeightPx) {
      state.peakHeightPx = state.currentHeightPx;
      state.peakBodyId = topId;
    }
    return { topId, topSpeed };
  }

  function countStructures() {
    // Union-find over blocks whose centres are close enough to be touching.
    const alive = bodies.filter((b) => !b.dead);
    const parent = alive.map((_, i) => i);
    function find(i) {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    }
    function union(i, j) {
      const ri = find(i);
      const rj = find(j);
      if (ri !== rj) parent[ri] = rj;
    }
    for (let i = 0; i < alive.length; i += 1) {
      for (let j = i + 1; j < alive.length; j += 1) {
        const a = alive[i];
        const b = alive[j];
        const reach = (Math.hypot(a.width, a.height) + Math.hypot(b.width, b.height)) / 2 + TOUCH_SLACK;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (dx * dx + dy * dy < reach * reach) union(i, j);
      }
    }
    const roots = new Set();
    for (let i = 0; i < alive.length; i += 1) roots.add(find(i));
    state.structures = roots.size;
  }

  /** Place a block if the budget and the spot allow it. Returns the body or null. */
  function placeBlock(materialKey, x, y, angle) {
    if (state.status !== 'play') return null;
    if (state.budgetUsed >= BLOCK_BUDGET) return null;
    const material = MATERIALS[materialKey];
    if (!material) return null;
    const clampedX = Math.max(material.width / 2 + 4, Math.min(FIELD.width - material.width / 2 - 4, x));
    const clampedY = Math.max(material.height / 2 + 4, Math.min(FIELD.groundY - material.height / 2 - 2, y));
    const body = createBody(material, clampedX, clampedY, angle);
    bodies.push(body);
    state.budgetUsed += 1;
    state.blocksPlaced += 1;
    state.score += 2;
    spawnParticles(clampedX, clampedY, material.fill, 8, 120, 300);
    countStructures();
    return body;
  }

  /** Delete the topmost block under a point. Returns true when one was removed. */
  function deleteBlockAt(x, y) {
    if (state.status !== 'play') return false;
    for (let i = bodies.length - 1; i >= 0; i -= 1) {
      const body = bodies[i];
      if (body.dead) continue;
      const cos = Math.cos(-body.angle);
      const sin = Math.sin(-body.angle);
      const dx = x - body.x;
      const dy = y - body.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= body.width / 2 + 2 && Math.abs(ly) <= body.height / 2 + 2) {
        body.dead = true;
        bodies.splice(i, 1);
        state.budgetUsed = Math.max(0, state.budgetUsed - 1);
        spawnParticles(body.x, body.y, '#8b93a3', 10, 140, 500);
        countStructures();
        return true;
      }
    }
    return false;
  }

  /** Find the topmost block under a point, for the delete cursor. */
  function blockAt(x, y) {
    for (let i = bodies.length - 1; i >= 0; i -= 1) {
      const body = bodies[i];
      if (body.dead) continue;
      const cos = Math.cos(-body.angle);
      const sin = Math.sin(-body.angle);
      const dx = x - body.x;
      const dy = y - body.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= body.width / 2 && Math.abs(ly) <= body.height / 2) return body;
    }
    return null;
  }

  /** A block is placeable here when it fits inside the play area. */
  function canPlaceAt(materialKey, x, y) {
    const material = MATERIALS[materialKey];
    if (!material) return false;
    if (state.budgetUsed >= BLOCK_BUDGET) return false;
    return x > material.width / 2 && x < FIELD.width - material.width / 2
      && y > material.height / 2 && y < FIELD.groundY - 2;
  }

  function breakBlock(body, silent) {
    if (body.dead) return;
    body.dead = true;
    const index = bodies.indexOf(body);
    if (index >= 0) bodies.splice(index, 1);
    state.budgetUsed = Math.max(0, state.budgetUsed - 1);
    spawnParticles(body.x, body.y, body.material.fill, 22, 260, 900);
    spawnParticles(body.x, body.y, body.material.edge, 10, 200, 900);
    if (!silent) countStructures();
  }

  function detonate(body) {
    if (body.dead) return EVENT_EXPLODE;
    const cx = body.x;
    const cy = body.y;
    body.dead = true;
    const index = bodies.indexOf(body);
    if (index >= 0) bodies.splice(index, 1);
    state.budgetUsed = Math.max(0, state.budgetUsed - 1);
    state.shake = 14;
    spawnParticles(cx, cy, '#ff9f43', 30, 420, 200);
    spawnParticles(cx, cy, '#e5534b', 24, 340, 500);
    spawnParticles(cx, cy, '#ffd166', 16, 260, 100);
    const victims = [];
    for (const other of bodies) {
      if (other.dead || other === body) continue;
      const dx = other.x - cx;
      const dy = other.y - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > BLAST_RADIUS + Math.hypot(other.width, other.height) / 2) continue;
      const falloff = 1 - dist / (BLAST_RADIUS + 60);
      const push = BLAST_IMPULSE * falloff;
      const nx = dist > 1 ? dx / dist : 0;
      const ny = dist > 1 ? dy / dist : -1;
      wakeBody(other);
      other.sleeping = false;
      other.vx += nx * push;
      other.vy += ny * push - push * 0.35;
      other.angularVel += (random() - 0.5) * 9;
      if (other.material.explosive && falloff > 0.45) victims.push(other);
      else if (other.material.key === 'glass' && falloff > 0.25) victims.push(other);
    }
    for (const victim of victims) {
      if (victim.material.explosive) detonate(victim);
      else breakBlock(victim, true);
    }
    countStructures();
    return EVENT_EXPLODE;
  }

  // Breaks and detonations are queued during the physics step and applied after it,
  // so the solver never iterates an array that is shrinking under it.
  const breakQueue = [];
  const detonateQueue = [];

  function handleImpact(event) {
    const body = event.body;
    if (body.dead) return 0;
    if (event.speed > body.material.breakSpeed) {
      if (body.material.explosive) {
        if (!detonateQueue.includes(body)) detonateQueue.push(body);
        return EVENT_EXPLODE;
      }
      if (!breakQueue.includes(body)) breakQueue.push(body);
      return EVENT_BREAK;
    }
    if (body.material.key === 'bouncy' && event.speed > 260) return EVENT_BOUNCE;
    return 0;
  }

  function flushQueues() {
    let events = 0;
    for (const body of detonateQueue) {
      if (!body.dead) events |= detonate(body);
    }
    detonateQueue.length = 0;
    for (const body of breakQueue) {
      if (!body.dead) breakBlock(body, false);
    }
    breakQueue.length = 0;
    return events;
  }

  function updateParticles(dt) {
    for (const p of particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  function winRound() {
    state.status = 'won';
    state.statusMessage = 'Tower held the line!';
    state.score += 500;
    if (state.score > state.best) state.best = state.score;
  }

  function loseRound(message) {
    state.status = 'lost';
    state.statusMessage = message;
    if (state.score > state.best) state.best = state.score;
  }

  /**
   * One fixed step. Returns sound-event flags. The title screen's backdrop runs the
   * same physics with `attract` set: blocks drift but nothing scores and nothing ends.
   */
  function step(dt, attract) {
    let events = 0;
    state.elapsed += dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 30);
    stepPhysics(bodies, dt, SOLVER_ITERATIONS, (impact) => {
      events |= handleImpact(impact);
    });
    events |= flushQueues();
    updateParticles(dt);
    const { topId, topSpeed } = refreshHeights();
    if (attract || state.status !== 'play') return events;

    // Win: a block sits above the goal line, near-still, for WIN_HOLD_SECONDS.
    const aboveLine = FIELD.groundY - state.currentHeightPx <= FIELD.targetY;
    if (aboveLine && topSpeed < REST_SPEED) {
      state.stableTime += dt;
      if (state.stableTime >= WIN_HOLD_SECONDS) {
        winRound();
        events |= EVENT_WIN;
      }
    } else {
      state.stableTime = 0;
    }

    // Lose: the tower's peak was high and the top is now tumbling far below it.
    if (state.status === 'play'
      && state.peakHeightPx >= COLLAPSE_MIN_PEAK
      && state.peakHeightPx - state.currentHeightPx > COLLAPSE_DROP
      && topSpeed > 260) {
      loseRound('The tower collapsed!');
      events |= EVENT_LOSE;
    }
    void topId;
    return events;
  }

  /** The height readout in metres, one decimal. */
  function heightMetres() {
    return (state.currentHeightPx / PX_PER_METRE).toFixed(1);
  }

  function targetMetres() {
    return ((FIELD.groundY - FIELD.targetY) / PX_PER_METRE).toFixed(1);
  }

  /** Build a scripted tower of layers, for the title backdrop and the shot scenes. */
  function buildDemoTower(layers, jitter, centreX) {
    reset();
    state.status = 'title';
    let y = FIELD.groundY;
    const keys = ['stone', 'wood', 'stone', 'wood', 'metal', 'wood'];
    for (let layer = 0; layer < layers; layer += 1) {
      const key = keys[layer % keys.length];
      const material = MATERIALS[key];
      y -= material.height;
      const body = createBody(material, (centreX ?? FIELD.width / 2) + (jitter ? (random() - 0.5) * 10 : 0), y + material.height / 2, jitter ? (random() - 0.5) * 0.06 : 0);
      bodies.push(body);
      state.budgetUsed += 1;
      state.blocksPlaced += 1;
    }
    // Settle the tower so the scene opens still.
    for (let i = 0; i < 90; i += 1) stepPhysics(bodies, STEP, SOLVER_ITERATIONS, null);
    for (const body of bodies) {
      body.sleeping = true;
      body.vx = 0;
      body.vy = 0;
      body.angularVel = 0;
    }
    refreshHeights();
    countStructures();
    state.status = 'play';
  }

  return {
    state,
    reset,
    step,
    placeBlock,
    deleteBlockAt,
    blockAt,
    canPlaceAt,
    detonate,
    breakBlock,
    spawnParticles,
    countStructures,
    refreshHeights,
    heightMetres,
    targetMetres,
    buildDemoTower,
    materialKeys: MATERIAL_ORDER,
  };
}
