// Gravity Forge physics: rigid rectangles with rotation, gravity, stacking and sleep.
// Every body is a rotated rectangle; collisions are found with the separating axis
// theorem (SAT) on the two rectangles' edge normals, then resolved with impulses
// (normal + friction + angular) and positional correction. The solver runs several
// passes per step so towers settle instead of jittering. Nothing here knows about
// the game rules — it only moves bodies and reports hard impacts.

import { FIELD, GRAVITY, SUBSTEPS } from './config.js';

let nextBodyId = 1;

/**
 * Contact skin: faces this close (or overlapping) count as touching. Without it, two
 * blocks placed exactly face-to-face fall in perfect lockstep, their overlap stays
 * exactly zero, SAT reports no contact, and no impulse ever stops them — a tower
 * then sinks instead of standing. The skin only lets the velocity impulse run; the
 * positional correction still needs real penetration past the slop.
 */
const CONTACT_SKIN = 1;

/** Make a body from a material definition. x, y is the centre; angle is radians. */
export function createBody(material, x, y, angle) {
  const area = material.width * material.height;
  const mass = Math.abs(material.density) * area / 1000;
  const body = {
    id: nextBodyId,
    material,
    x, y, angle,
    vx: 0, vy: 0, angularVel: 0,
    width: material.width, height: material.height,
    mass,
    invMass: mass > 0 ? 1 / mass : 0,
    // Moment of inertia of a solid rectangle about its centre.
    inertia: mass * (material.width * material.width + material.height * material.height) / 12,
    invInertia: 0,
    sleeping: false,
    sleepTimer: 0,
    dead: false,
  };
  body.invInertia = body.inertia > 0 ? 1 / body.inertia : 0;
  nextBodyId += 1;
  return body;
}

/** The four corners of a body, clockwise from top-left, in world space. */
export function bodyCorners(body) {
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  const hw = body.width / 2;
  const hh = body.height / 2;
  const local = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
  const corners = [];
  for (let i = 0; i < 4; i += 1) {
    const lx = local[i][0];
    const ly = local[i][1];
    corners.push([body.x + lx * cos - ly * sin, body.y + lx * sin + ly * cos]);
  }
  return corners;
}

/** The body's two edge normals (unit axes) for SAT. */
function bodyAxes(body) {
  const cos = Math.cos(body.angle);
  const sin = Math.sin(body.angle);
  return [[cos, sin], [-sin, cos]];
}

function project(corners, ax, ay) {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < corners.length; i += 1) {
    const d = corners[i][0] * ax + corners[i][1] * ay;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}

function pointInRect(px, py, corners) {
  // A point is inside a convex quad when it is on the inner side of every edge.
  for (let i = 0; i < 4; i += 1) {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    const edgeX = b[0] - a[0];
    const edgeY = b[1] - a[1];
    const cross = edgeX * (py - a[1]) - edgeY * (px - a[0]);
    if (cross < 0) return false;
  }
  return true;
}

/**
 * SAT test between two bodies. Returns null when separated, otherwise the collision
 * manifold: the push-out normal (pointing from a to b), the penetration depth, and a
 * contact point (the average of the vertices of each body found inside the other, or
 * the midpoint of the centres when none is inside).
 */
export function satCollide(a, b) {
  const cornersA = bodyCorners(a);
  const cornersB = bodyCorners(b);
  const axes = bodyAxes(a).concat(bodyAxes(b));
  let minOverlap = Infinity;
  let bestAxis = null;
  for (let i = 0; i < axes.length; i += 1) {
    const ax = axes[i][0];
    const ay = axes[i][1];
    const [minA, maxA] = project(cornersA, ax, ay);
    const [minB, maxB] = project(cornersB, ax, ay);
    const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
    if (overlap <= -CONTACT_SKIN) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxis = [ax, ay];
    }
  }
  // Face the normal from a toward b.
  let nx = bestAxis[0];
  let ny = bestAxis[1];
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  // Contact point: average the vertices found inside the other body.
  let px = 0;
  let py = 0;
  let count = 0;
  for (let i = 0; i < 4; i += 1) {
    if (pointInRect(cornersA[i][0], cornersA[i][1], cornersB)) {
      px += cornersA[i][0];
      py += cornersA[i][1];
      count += 1;
    }
    if (pointInRect(cornersB[i][0], cornersB[i][1], cornersA)) {
      px += cornersB[i][0];
      py += cornersB[i][1];
      count += 1;
    }
  }
  if (count === 0) {
    px = (a.x + b.x) / 2;
    py = (a.y + b.y) / 2;
  } else {
    px /= count;
    py /= count;
  }
  return { nx, ny, depth: minOverlap, px, py };
}

/**
 * Collision between a body and an axis-aligned static rectangle (the ground slab, the
 * side walls, the ceiling). Returns a manifold in the same shape as satCollide, with
 * the normal pointing from the static rect into the body.
 */
export function collideStatic(body, rect) {
  const corners = bodyCorners(body);
  const axes = bodyAxes(body).concat([[1, 0], [0, 1]]);
  let minOverlap = Infinity;
  let bestAxis = null;
  for (let i = 0; i < axes.length; i += 1) {
    const ax = axes[i][0];
    const ay = axes[i][1];
    const [minB, maxB] = project(corners, ax, ay);
    const rectCorners = [
      [rect.x, rect.y],
      [rect.x + rect.width, rect.y],
      [rect.x + rect.width, rect.y + rect.height],
      [rect.x, rect.y + rect.height],
    ];
    const [minR, maxR] = project(rectCorners, ax, ay);
    const overlap = Math.min(maxB, maxR) - Math.max(minB, minR);
    if (overlap <= -CONTACT_SKIN) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxis = [ax, ay];
    }
  }
  let nx = bestAxis[0];
  let ny = bestAxis[1];
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  if ((body.x - cx) * nx + (body.y - cy) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  // Contact: the average of the corners at (or within a hair of) the deepest depth
  // INTO the static rect — the smallest projection onto the normal, which points
  // from the rect into the body. A flat block on flat ground averages both bottom
  // corners, so the push has no torque arm and the block does not rock.
  // (Taking the largest projection instead would put the contact at the block's
  // far side and tip every tilted block over.)
  let deepest = Infinity;
  for (let i = 0; i < 4; i += 1) {
    const d = corners[i][0] * nx + corners[i][1] * ny;
    if (d < deepest) deepest = d;
  }
  let px = 0;
  let py = 0;
  let count = 0;
  for (let i = 0; i < 4; i += 1) {
    const d = corners[i][0] * nx + corners[i][1] * ny;
    if (d <= deepest + 1.5) {
      px += corners[i][0];
      py += corners[i][1];
      count += 1;
    }
  }
  px /= count;
  py /= count;
  return { nx, ny, depth: minOverlap, px, py };
}

/** The static colliders: ground slab, left wall, right wall, ceiling. */
export function staticColliders() {
  return [
    { x: -40, y: FIELD.groundY, width: FIELD.width + 80, height: 120 }, // ground
    { x: -40, y: -120, width: 40, height: FIELD.groundY + 120 }, // left wall
    { x: FIELD.width, y: -120, width: 40, height: FIELD.groundY + 120 }, // right wall
    { x: -40, y: -160, width: FIELD.width + 80, height: 40 }, // ceiling
  ];
}

function applyImpulse(body, jx, jy, px, py) {
  if (body.sleeping || body.invMass === 0) return;
  body.vx += jx * body.invMass;
  body.vy += jy * body.invMass;
  const rx = px - body.x;
  const ry = py - body.y;
  body.angularVel += body.invInertia * (rx * jy - ry * jx);
}

/** A sleeping body counts as infinitely heavy in the solver until it is woken. */
function effInvMass(body) {
  return body.sleeping ? 0 : body.invMass;
}

function effInvInertia(body) {
  return body.sleeping ? 0 : body.invInertia;
}

/** Restitution only counts for a real hit; resting contacts get none, so stacks stay still. */
const RESTITUTION_SLOP = 60;

function velocityAt(body, px, py) {
  const rx = px - body.x;
  const ry = py - body.y;
  return [body.vx - body.angularVel * ry, body.vy + body.angularVel * rx];
}

/**
 * Resolve one manifold between two dynamic bodies. Returns the closing speed along
 * the normal before resolution, so the caller can judge how hard the hit was.
 */
export function resolvePair(a, b, manifold, iterations) {
  const { nx, ny, px, py } = manifold;
  const [avx, avy] = velocityAt(a, px, py);
  const [bvx, bvy] = velocityAt(b, px, py);
  const rvx = bvx - avx;
  const rvy = bvy - avy;
  const closing = rvx * nx + rvy * ny;
  const restitution = closing < -RESTITUTION_SLOP ? Math.min(a.material.restitution, b.material.restitution) : 0;
  const friction = Math.sqrt(a.material.friction * b.material.friction);
  const invMassA = effInvMass(a);
  const invMassB = effInvMass(b);
  const invInertiaA = effInvInertia(a);
  const invInertiaB = effInvInertia(b);
  const invMassSum = invMassA + invMassB;

  // Positional correction, split by inverse mass; a little slop keeps resting stacks calm.
  const slop = 0.5;
  const correction = Math.max(manifold.depth - slop, 0) / (invMassSum || 1) * 0.8;
  if (!a.sleeping) {
    a.x -= nx * correction * invMassA;
    a.y -= ny * correction * invMassA;
  }
  if (!b.sleeping) {
    b.x += nx * correction * invMassB;
    b.y += ny * correction * invMassB;
  }

  if (closing >= 0 || invMassSum === 0) return closing;

  // Normal impulse with restitution.
  const raX = px - a.x;
  const raY = py - a.y;
  const rbX = px - b.x;
  const rbY = py - b.y;
  const raCrossN = raX * ny - raY * nx;
  const rbCrossN = rbX * ny - rbY * nx;
  const kn = invMassSum + invInertiaA * raCrossN * raCrossN + invInertiaB * rbCrossN * rbCrossN;
  const jn = (-(closing) * (1 + restitution)) / kn;
  applyImpulse(a, -jn * nx, -jn * ny, px, py);
  applyImpulse(b, jn * nx, jn * ny, px, py);

  // Friction impulse, capped by the normal impulse.
  const [avx2, avy2] = velocityAt(a, px, py);
  const [bvx2, bvy2] = velocityAt(b, px, py);
  const rvx2 = bvx2 - avx2;
  const rvy2 = bvy2 - avy2;
  let tx = -ny;
  let ty = nx;
  const vt = rvx2 * tx + rvy2 * ty;
  const raCrossT = raX * ty - raY * tx;
  const rbCrossT = rbX * ty - rbY * tx;
  const kt = invMassSum + invInertiaA * raCrossT * raCrossT + invInertiaB * rbCrossT * rbCrossT;
  let jt = -vt / kt;
  jt = Math.max(-jn * friction, Math.min(jn * friction, jt));
  applyImpulse(a, -jt * tx, -jt * ty, px, py);
  applyImpulse(b, jt * tx, jt * ty, px, py);
  void iterations;
  return closing;
}

/** Resolve a body against a static collider. Returns the closing speed. */
export function resolveStatic(body, manifold) {
  const { nx, ny, px, py } = manifold;
  const [vx, vy] = velocityAt(body, px, py);
  const closing = vx * nx + vy * ny;
  const correction = Math.max(manifold.depth - 0.5, 0);
  body.x += nx * correction;
  body.y += ny * correction;
  if (closing >= 0) return closing;
  const restitution = closing < -RESTITUTION_SLOP ? body.material.restitution : 0;
  const rx = px - body.x;
  const ry = py - body.y;
  const rCrossN = rx * ny - ry * nx;
  const kn = body.invMass + body.invInertia * rCrossN * rCrossN;
  const jn = (-closing * (1 + restitution)) / kn;
  applyImpulse(body, jn * nx, jn * ny, px, py);
  // Friction against the static surface.
  const [vx2, vy2] = velocityAt(body, px, py);
  const tx = -ny;
  const ty = nx;
  const vt = vx2 * tx + vy2 * ty;
  const rCrossT = rx * ty - ry * tx;
  const kt = body.invMass + body.invInertia * rCrossT * rCrossT;
  let jt = -vt / kt;
  const maxFriction = jn * body.material.friction;
  jt = Math.max(-maxFriction, Math.min(maxFriction, jt));
  applyImpulse(body, jt * tx, jt * ty, px, py);
  return closing;
}

function bodySpeed(body) {
  return Math.hypot(body.vx, body.vy) + Math.abs(body.angularVel) * 24;
}

/** Gravity, damping and integration for one body. Buoyant bodies rise. */
export function integrateBody(body, dt) {
  if (body.sleeping) return;
  if (body.material.buoyant) {
    body.vy -= GRAVITY * 0.55 * dt;
    body.vy = Math.max(body.vy, -260);
  } else {
    body.vy += GRAVITY * dt;
  }
  // Mild air drag keeps speeds sane and stacks calm.
  body.vx *= 0.999;
  body.vy *= 0.999;
  body.angularVel *= 0.98;
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  body.angle += body.angularVel * dt;
  if (body.angle > Math.PI) body.angle -= Math.PI * 2;
  if (body.angle < -Math.PI) body.angle += Math.PI * 2;
}

/** Update sleep state: slow bodies freeze; anything moving wakes back up. */
export function updateSleep(body, dt) {
  if (body.sleeping) return;
  if (bodySpeed(body) < 14 && Math.abs(body.angularVel) < 0.12) {
    body.sleepTimer += dt;
    if (body.sleepTimer > 0.6) {
      body.sleeping = true;
      body.vx = 0;
      body.vy = 0;
      body.angularVel = 0;
    }
  } else {
    body.sleepTimer = 0;
  }
}

export function wakeBody(body) {
  body.sleeping = false;
  body.sleepTimer = 0;
}

/** Cheap broad-phase: bounding circles must overlap before SAT runs. */
function mayCollide(a, b) {
  const ra = Math.hypot(a.width, a.height) / 2;
  const rb = Math.hypot(b.width, b.height) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy < (ra + rb) * (ra + rb);
}

/**
 * One physics step over all bodies. Returns impact events: { body, speed, kind }
 * where kind is 'body' or 'static', for breaking, explosions and sounds.
 *
 * The step is split into SUBSTEPS substeps, each with the full solver: halving the
 * gravity added per solve is what lets a tall stack settle instead of sinking.
 * Each solver pass resolves the static colliders (ground, walls, ceiling) first and
 * then the body pairs ordered bottom-up, so the ground's support propagates through
 * a whole stack in one pass instead of one block per pass.
 */
export function stepPhysics(bodies, dt, iterations, onImpact) {
  const statics = staticColliders();
  const subDt = dt / SUBSTEPS;
  for (let sub = 0; sub < SUBSTEPS; sub += 1) {
    for (const body of bodies) {
      if (!body.dead) integrateBody(body, subDt);
    }
    for (let pass = 0; pass < iterations; pass += 1) {
      for (let i = 0; i < bodies.length; i += 1) {
        const a = bodies[i];
        if (a.dead) continue;
        for (let s = 0; s < statics.length; s += 1) {
          const manifold = collideStatic(a, statics[s]);
          if (manifold === null) continue;
          const closing = resolveStatic(a, manifold);
          const impact = -closing;
          if (pass === 0 && impact > 120 && onImpact) {
            onImpact({ body: a, other: null, speed: impact, kind: 'static' });
          }
        }
      }
      // Collect the pair contacts, then resolve them bottom-up.
      const contacts = [];
      for (let i = 0; i < bodies.length; i += 1) {
        const a = bodies[i];
        if (a.dead) continue;
        for (let j = i + 1; j < bodies.length; j += 1) {
          const b = bodies[j];
          if (b.dead || !mayCollide(a, b)) continue;
          const manifold = satCollide(a, b);
          if (manifold === null) continue;
          contacts.push({ a, b, manifold });
        }
      }
      contacts.sort((p, q) => Math.max(q.a.y, q.b.y) - Math.max(p.a.y, p.b.y));
      for (const contact of contacts) {
        const closing = resolvePair(contact.a, contact.b, contact.manifold, iterations);
        const impact = -closing;
        if (pass === 0 && impact > 120 && onImpact) {
          if (contact.a.sleeping && impact > 200) wakeBody(contact.a);
          if (contact.b.sleeping && impact > 200) wakeBody(contact.b);
          onImpact({ body: contact.a, other: contact.b, speed: impact, kind: 'body' });
          onImpact({ body: contact.b, other: contact.a, speed: impact, kind: 'body' });
        }
      }
    }
    for (const body of bodies) {
      if (!body.dead) updateSleep(body, subDt);
    }
  }
}
