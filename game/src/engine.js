// Gravity Forge — the physics core.
// A small rigid-body sim written for this game: rectangles and circles,
// SAT narrow-phase, sequential impulses with friction, and a sleep system
// so tall towers settle instead of jittering forever.
//
// Units are metres, kilograms and seconds. The renderer converts metres
// to pixels; nothing in here knows about the screen.

function Sim(opts) {
  this.g = (opts && opts.gravity) || 13.5;
  this.bodies = [];
  this.contacts = [];
  this.time = 0;
  this._pairSeen = {};
  this._warm = {}; // pair key -> last step's accumulated impulse, for warm starting
}

Sim.prototype.addRect = function (x, y, w, h, angle, mat, extra) {
  var b = {
    shape: 'rect', x: x, y: y, angle: angle || 0,
    vx: 0, vy: 0, va: 0,
    w: w, h: h, r: 0,
    mat: mat, fixed: false, asleep: false, sleepTimer: 0,
    rest: mat.rest, mu: mat.grip,
    id: this.bodies.length + 1
  };
  var mass = mat.density * w * h;
  b.mass = mass;
  b.invMass = mass > 0 ? 1 / mass : 0;
  b.inertia = mass * (w * w + h * h) / 12;
  b.invInertia = b.inertia > 0 ? 1 / b.inertia : 0;
  if (extra) {
    for (var k in extra) b[k] = extra[k];
  }
  this.bodies.push(b);
  return b;
};

Sim.prototype.addDisc = function (x, y, r, mat, extra) {
  var b = {
    shape: 'disc', x: x, y: y, angle: 0,
    vx: 0, vy: 0, va: 0,
    w: r * 2, h: r * 2, r: r,
    mat: mat, fixed: false, asleep: false, sleepTimer: 0,
    rest: mat.rest, mu: mat.grip,
    id: this.bodies.length + 1
  };
  var mass = mat.density * Math.PI * r * r;
  b.mass = mass;
  b.invMass = mass > 0 ? 1 / mass : 0;
  b.inertia = 0.5 * mass * r * r;
  b.invInertia = b.inertia > 0 ? 1 / b.inertia : 0;
  if (extra) {
    for (var k in extra) b[k] = extra[k];
  }
  this.bodies.push(b);
  return b;
};

Sim.prototype.addGround = function (halfWidth) {
  var b = {
    shape: 'rect', x: 0, y: -0.5, angle: 0,
    vx: 0, vy: 0, va: 0,
    w: halfWidth * 2, h: 1, r: 0,
    mat: { density: 0, rest: 0.05, grip: 0.95 },
    fixed: true, asleep: true, sleepTimer: 0,
    rest: 0.05, mu: 0.95, mass: 0, invMass: 0, inertia: 0, invInertia: 0,
    id: 0, ground: true
  };
  this.bodies.push(b);
  return b;
};

Sim.prototype.remove = function (b) {
  var i = this.bodies.indexOf(b);
  if (i >= 0) this.bodies.splice(i, 1);
};

Sim.prototype.corners = function (b) {
  var c = Math.cos(b.angle), s = Math.sin(b.angle);
  var hw = b.w / 2, hh = b.h / 2;
  var pts = [
    [-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]
  ];
  var out = [];
  for (var i = 0; i < 4; i++) {
    var lx = pts[i][0], ly = pts[i][1];
    out.push([b.x + lx * c - ly * s, b.y + lx * s + ly * c]);
  }
  return out;
};

Sim.prototype.axesOf = function (b) {
  var c = Math.cos(b.angle), s = Math.sin(b.angle);
  return [[c, s], [-s, c]];
};

Sim.prototype.step = function (dt, substeps) {
  var n = substeps || 2;
  var h = dt / n;
  this._h = h;
  for (var i = 0; i < this.bodies.length; i++) this.bodies[i].lastHit = 0;
  for (var s = 0; s < n; s++) {
    this._integrate(h);
    this._collide();
    this._solve();
  }
  this.time += dt;
  this._updateSleep(dt);
};

Sim.prototype._integrate = function (h) {
  for (var i = 0; i < this.bodies.length; i++) {
    var b = this.bodies[i];
    if (b.fixed || b.asleep) continue;
    b.vy -= this.g * h;
    if (b.mat && b.mat.special === 'float') {
      // Balloons rise until they reach their ceiling above the spawn point.
      var liftTop = (b.spawnY || 0) + (b.mat.ceiling || 4);
      if (b.y < liftTop) b.vy += (b.mat.lift || 60) * h * 0.35;
    }
    // Clamp wild velocities so one bad frame cannot explode the tower.
    var sp2 = b.vx * b.vx + b.vy * b.vy;
    if (sp2 > 1600) {
      var k = 40 / Math.sqrt(sp2);
      b.vx *= k; b.vy *= k;
    }
    if (b.va > 12) b.va = 12;
    if (b.va < -12) b.va = -12;
    b.x += b.vx * h;
    b.y += b.vy * h;
    b.angle += b.va * h;
    // Kill microscopic drift so a settled tower can actually fall asleep.
    if (Math.abs(b.vx) < 0.015) b.vx = 0;
    if (Math.abs(b.vy) < 0.015) b.vy = 0;
    if (Math.abs(b.va) < 0.015) b.va = 0;
  }
};

// ---- narrow phase: find every overlapping pair and record its contact ----

Sim.prototype._collide = function () {
  this.contacts.length = 0;
  var list = this.bodies;
  for (var i = 0; i < list.length; i++) {
    for (var j = i + 1; j < list.length; j++) {
      var A = list[i], B = list[j];
      if (A.fixed && B.fixed) continue;
      if (A.asleep && B.asleep) continue;
      // Cheap circle reject first: nothing overlaps past the sum of radii.
      var dx = B.x - A.x, dy = B.y - A.y;
      var reach = (A.shape === 'disc' ? A.r : Math.hypot(A.w, A.h) / 2) +
                  (B.shape === 'disc' ? B.r : Math.hypot(B.w, B.h) / 2);
      if (dx * dx + dy * dy > reach * reach + 0.04) continue;
      var hit = null;
      if (A.shape === 'rect' && B.shape === 'rect') hit = this._rectRect(A, B);
      else if (A.shape === 'disc' && B.shape === 'disc') hit = this._discDisc(A, B);
      else if (A.shape === 'disc') hit = this._discRect(A, B);
      else hit = this._discRect(B, A, true);
      if (hit) {
        if (hit.length !== undefined) {
          for (var q = 0; q < hit.length; q++) this.contacts.push(hit[q]);
        } else {
          this.contacts.push(hit);
        }
      }
    }
  }
};

Sim.prototype._project = function (corners, ax) {
  var lo = Infinity, hi = -Infinity;
  for (var i = 0; i < corners.length; i++) {
    var d = corners[i][0] * ax[0] + corners[i][1] * ax[1];
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  return [lo, hi];
};

Sim.prototype._rectRect = function (A, B) {
  var ca = this.corners(A), cb = this.corners(B);
  var axes = this.axesOf(A).concat(this.axesOf(B));
  var bestOverlap = Infinity, bestAxis = null;
  for (var i = 0; i < axes.length; i++) {
    var ax = axes[i];
    var pa = this._project(ca, ax), pb = this._project(cb, ax);
    var overlap = Math.min(pa[1], pb[1]) - Math.max(pa[0], pb[0]);
    if (overlap <= -0.012) return null; // truly separated on this axis
    if (overlap < bestOverlap) { bestOverlap = overlap; bestAxis = ax; }
  }
  // bestOverlap may be slightly negative: the faces are a hair apart.
  // That still counts as a contact (a skin), or two stacked blocks that
  // get nudged apart by a fraction drift down together in free fall and
  // never touch again until they have fallen far enough to hurt.
  // Normal points from A toward B.
  var nx = bestAxis[0], ny = bestAxis[1];
  if ((B.x - A.x) * nx + (B.y - A.y) * ny < 0) { nx = -nx; ny = -ny; }
  // Contact points: every corner of B that sinks into A along the normal,
  // and every corner of A that sinks into B along the opposite normal.
  // Two points per flat face is what keeps a stack from tipping.
  // A corner only counts if it also sits inside the other body's face
  // along the tangent: without that check, a wide body's far corner
  // (the ground slab's, say) reports a phantom contact metres away from
  // the block and its torque arm wrecks the whole stack.
  var out = [];
  var axA = this.axesOf(A), axB = this.axesOf(B);
  var halfA = Math.abs((A.w / 2) * (axA[0][0] * nx + axA[0][1] * ny)) +
              Math.abs((A.h / 2) * (axA[1][0] * nx + axA[1][1] * ny));
  var halfB = Math.abs((B.w / 2) * (axB[0][0] * nx + axB[0][1] * ny)) +
              Math.abs((B.h / 2) * (axB[1][0] * nx + axB[1][1] * ny));
  var tx = -ny, ty = nx;
  var tanA = Math.abs((A.w / 2) * (axA[0][0] * tx + axA[0][1] * ty)) +
             Math.abs((A.h / 2) * (axA[1][0] * tx + axA[1][1] * ty));
  var tanB = Math.abs((B.w / 2) * (axB[0][0] * tx + axB[0][1] * ty)) +
             Math.abs((B.h / 2) * (axB[1][0] * tx + axB[1][1] * ty));
  for (var k = 0; k < 4; k++) {
    var penB = halfA - ((cb[k][0] - A.x) * nx + (cb[k][1] - A.y) * ny);
    var latB = Math.abs((cb[k][0] - A.x) * tx + (cb[k][1] - A.y) * ty);
    if (penB > -0.014 && latB <= tanA + 0.02) {
      out.push({ a: A, b: B, nx: nx, ny: ny, depth: Math.max(penB, 0) + 0.004,
                 px: cb[k][0], py: cb[k][1], kind: 'rect-rect' });
    }
    var penA = halfB - ((ca[k][0] - B.x) * (-nx) + (ca[k][1] - B.y) * (-ny));
    var latA = Math.abs((ca[k][0] - B.x) * tx + (ca[k][1] - B.y) * ty);
    if (penA > -0.014 && latA <= tanB + 0.02) {
      out.push({ a: A, b: B, nx: nx, ny: ny, depth: Math.max(penA, 0) + 0.004,
                 px: ca[k][0], py: ca[k][1], kind: 'rect-rect' });
    }
  }
  if (out.length === 0) {
    // Fallback: centre contact with the SAT overlap.
    out.push({ a: A, b: B, nx: nx, ny: ny, depth: bestOverlap + 0.004,
               px: (A.x + B.x) / 2, py: (A.y + B.y) / 2, kind: 'rect-rect' });
  }
  // Merge points that land on the same spot (a corner of A and a corner
  // of B can describe the same face contact): duplicates double the
  // impulse, inject torque, and make a flat stack lean and topple.
  var merged = [];
  for (var m = 0; m < out.length; m++) {
    var p = out[m];
    var dup = null;
    for (var n = 0; n < merged.length; n++) {
      var q = merged[n];
      var ddx = p.px - q.px, ddy = p.py - q.py;
      if (ddx * ddx + ddy * ddy < 0.0025) { dup = q; break; }
    }
    if (dup) {
      if (p.depth > dup.depth) dup.depth = p.depth;
    } else {
      merged.push(p);
    }
  }
  return merged.slice(0, 4);
};

Sim.prototype._discDisc = function (A, B) {
  var dx = B.x - A.x, dy = B.y - A.y;
  var dist = Math.hypot(dx, dy);
  var overlap = A.r + B.r - dist;
  if (overlap <= -0.012) return null;
  var nx = dist > 1e-6 ? dx / dist : 1, ny = dist > 1e-6 ? dy / dist : 0;
  return { a: A, b: B, nx: nx, ny: ny, depth: Math.max(overlap, 0) + 0.004,
           px: A.x + nx * A.r, py: A.y + ny * A.r, kind: 'disc-disc' };
};

Sim.prototype._discRect = function (D, R, flipped) {
  // Closest point on the rectangle to the disc centre, in the rect's frame.
  var c = Math.cos(-R.angle), s = Math.sin(-R.angle);
  var lx = (D.x - R.x) * c - (D.y - R.y) * s;
  var ly = (D.x - R.x) * s + (D.y - R.y) * c;
  var qx = Math.max(-R.w / 2, Math.min(R.w / 2, lx));
  var qy = Math.max(-R.h / 2, Math.min(R.h / 2, ly));
  var ddx = lx - qx, ddy = ly - qy;
  var dist = Math.hypot(ddx, ddy);
  if (dist >= D.r + 0.01) return null; // skin: touch counts as contact
  var nx, ny;
  if (dist > 1e-6) {
    // Push the normal back into world space.
    var cc = Math.cos(R.angle), ss = Math.sin(R.angle);
    nx = (ddx / dist) * cc - (ddy / dist) * ss;
    ny = (ddx / dist) * ss + (ddy / dist) * cc;
  } else {
    // Centre is inside the rect: push out along the shallowest axis.
    var pushX = R.w / 2 - Math.abs(lx), pushY = R.h / 2 - Math.abs(ly);
    var cc2 = Math.cos(R.angle), ss2 = Math.sin(R.angle);
    if (pushX < pushY) {
      var sx = lx >= 0 ? 1 : -1;
      nx = sx * cc2; ny = sx * ss2;
    } else {
      var sy = ly >= 0 ? 1 : -1;
      nx = -sy * ss2; ny = sy * cc2;
    }
  }
  // (nx, ny) as computed points from the rectangle toward the disc.
  // The contact normal must point from a toward b: negate it when the
  // disc is a, keep it when the rectangle is a.
  var contact = {
    a: flipped ? R : D, b: flipped ? D : R,
    nx: flipped ? nx : -nx, ny: flipped ? ny : -ny, depth: D.r - dist + 0.004,
    px: D.x - nx * D.r, py: D.y - ny * D.r, kind: 'disc-rect'
  };
  return contact;
};

// ---- solver: one impulse pass per contact, plus positional correction ----

Sim.prototype._solve = function () {
  // Bottom-up order: the lowest contacts resolve first, so a new block
  // landing on the tower does not shove the ones below it sideways
  // before their own supports have been resolved.
  this.contacts.sort(function (a, b) { return a.py - b.py; });
  // Warm start: a resting stack's contacts already carry the impulse
  // that holds the weight above them. Re-apply last step's impulse first,
  // or the solver rebuilds it from zero every step and a tall stack
  // slowly sinks while the impulses catch up.
  // (Disabled: re-applying the stored impulse ratchets energy into the
  // stack through the restitution and the position correction, and the
  // tower explodes. The solver converges from zero each step instead.)
  for (var w = 0; w < this.contacts.length; w++) {
    var c0 = this.contacts[w];
    c0.accN = 0;
    c0.accT = 0;
    // Approach velocity before any impulse this substep: the bounce
    // target must come from it. If each iteration re-derived the target
    // from the current (already bouncing) velocity, the second pass
    // would undo the bounce and a spring block would just sit there.
    var rax0 = c0.px - c0.a.x, ray0 = c0.py - c0.a.y;
    var rbx0 = c0.px - c0.b.x, rby0 = c0.py - c0.b.y;
    var avx0 = c0.a.vx - c0.a.va * ray0, avy0 = c0.a.vy + c0.a.va * rax0;
    var bvx0 = c0.b.vx - c0.b.va * rby0, bvy0 = c0.b.vy + c0.b.va * rbx0;
    c0.vn0 = (bvx0 - avx0) * c0.nx + (bvy0 - avy0) * c0.ny;
  }
  for (var iter = 0; iter < 40; iter++) {
    // Alternate direction each pass: resolving the left contact of a face
    // first every time biases the torque one way, and a tall stack leans
    // that way a little more with every block placed. Alternating
    // cancels the bias instead of accumulating it.
    if (iter % 2 === 0) {
      for (var i = 0; i < this.contacts.length; i++) {
        this._resolveOne(this.contacts[i]);
      }
    } else {
      for (var j = this.contacts.length - 1; j >= 0; j--) {
        this._resolveOne(this.contacts[j]);
      }
    }
  }
  // Positional correction after the impulse passes: push bodies apart
  // along the contact normal, split by inverse mass, with a slop that
  // swallows the contact skin so a resting stack is not shoved upward
  // into a micro-bounce. Correction is shared across every contact of
  // the same pair, or duplicate face points over-correct and tip the stack.
  var pairCount = {};
  for (var m = 0; m < this.contacts.length; m++) {
    var key = this.contacts[m].a.id + ':' + this.contacts[m].b.id;
    pairCount[key] = (pairCount[key] || 0) + 1;
  }
  for (var j = 0; j < this.contacts.length; j++) {
    var c = this.contacts[j];
    var A = c.a, B = c.b;
    var sum = A.invMass + B.invMass;
    if (sum <= 0) continue;
    var share = pairCount[A.id + ':' + B.id] || 1;
    var fix = Math.max(c.depth - 0.006, 0) * 0.5 / sum / share;
    if (!A.fixed) { A.x -= c.nx * fix * A.invMass; A.y -= c.ny * fix * A.invMass; }
    if (!B.fixed) { B.x += c.nx * fix * B.invMass; B.y += c.ny * fix * B.invMass; }
  }
};

Sim.prototype._resolveOne = function (c) {
  var A = c.a, B = c.b;
  // Velocity of the contact point on each body, including rotation.
  var rax = c.px - A.x, ray = c.py - A.y;
  var rbx = c.px - B.x, rby = c.py - B.y;
  var avx = A.vx - A.va * ray, avy = A.vy + A.va * rax;
  var bvx = B.vx - B.va * rby, bvy = B.vy + B.va * rbx;
  var rvx = bvx - avx, rvy = bvy - avy;
  var vn = rvx * c.nx + rvy * c.ny;
  // Remember the hardest knock this step: the Forge reads it after the
  // solver has already killed the velocity, to shatter glass and bombs.
  var knock = -vn;
  if (knock > (A.lastHit || 0)) A.lastHit = knock;
  if (knock > (B.lastHit || 0)) B.lastHit = knock;
  var raCross = rax * c.ny - ray * c.nx;
  var rbCross = rbx * c.ny - rby * c.nx;
  var massSum = A.invMass + B.invMass +
    raCross * raCross * A.invInertia + rbCross * rbCross * B.invInertia;
  if (massSum <= 0) return;
  if (vn > 0 && c.depth <= 0.006) return; // separating already, nothing to do
  // Baumgarte bias: a penetrating contact must separate, not just stop
  // approaching. Without it the velocity solver has no reason to push
  // back once the approach velocity is gone, so a tall stack's weight
  // slowly sinks it into itself and the position correction alone
  // cannot hold it. The bias is small and capped, so it steadies the
  // stack instead of bouncing it apart.
  var bias = 0;
  if (c.depth > 0.006) {
    bias = Math.min(0.1 * (c.depth - 0.006) / (this._h || 1 / 240), 0.5);
  }
  var target = bias;
  var e = Math.max(A.rest, B.rest);
  if (c.vn0 < -0.4 && -e * c.vn0 > bias) target = -e * c.vn0; // a real bounce
  var jn = (target - vn) / massSum;
  // Accumulated normal impulse, clamped so a contact can push but never pull.
  var oldN = c.accN || 0;
  c.accN = Math.max(0, oldN + jn);
  jn = c.accN - oldN;
  var ix = jn * c.nx, iy = jn * c.ny;
  this._kick(A, -ix, -iy, rax, ray);
  this._kick(B, ix, iy, rbx, rby);
  // Friction along the tangent, capped by the accumulated normal impulse.
  var tx = -c.ny, ty = c.nx;
  var vt = rvx * tx + rvy * ty;
  var mu = Math.sqrt(A.mu * B.mu);
  var jt = -vt / massSum;
  var oldT = c.accT || 0;
  var cap = mu * c.accN;
  c.accT = Math.max(-cap, Math.min(cap, oldT + jt));
  jt = c.accT - oldT;
  this._kick(A, -jt * tx, -jt * ty, rax, ray);
  this._kick(B, jt * tx, jt * ty, rbx, rby);
  // Wake a sleeping body that just got hit hard. Fixed bodies (the
  // ground) never sleep in the first place: waking them would leave
  // their asleep flag cleared forever, and then every resting block
  // above them gets woken by its own weight impulses and can never sleep.
  if (vn < -1.2) {
    if (A.asleep && !A.fixed) { A.asleep = false; A.sleepTimer = 0; }
    if (B.asleep && !B.fixed) { B.asleep = false; B.sleepTimer = 0; }
  }
};

Sim.prototype._kick = function (b, ix, iy, rx, ry) {
  if (b.fixed) return;
  // An impulse is a push: a sleeping body that gets pushed must wake, or
  // it keeps the velocity as a stale debt and drops through the floor
  // the moment something finally wakes it.
  if (b.asleep) { b.asleep = false; b.sleepTimer = 0; }
  b.vx += ix * b.invMass;
  b.vy += iy * b.invMass;
  b.va += (rx * iy - ry * ix) * b.invInertia;
};

Sim.prototype._updateSleep = function (dt) {
  // Deepest penetration per body this step, from the contacts the last
  // substep found. A body still squashed into its neighbour is not at
  // rest yet: letting it sleep would freeze the squash in place, and a
  // tall tower would come out shorter with every block added.
  var deep = {};
  for (var c = 0; c < this.contacts.length; c++) {
    var ct = this.contacts[c];
    if (ct.depth > 0.02) {
      deep[ct.a.id] = true;
      deep[ct.b.id] = true;
    }
  }
  for (var i = 0; i < this.bodies.length; i++) {
    var b = this.bodies[i];
    if (b.fixed || b.asleep) continue;
    var moving = Math.abs(b.vx) + Math.abs(b.vy) + Math.abs(b.va) * 0.6;
    if (moving < 0.12 && !deep[b.id]) {
      b.sleepTimer += dt;
      if (b.sleepTimer > 0.55) {
        b.asleep = true;
        b.vx = 0; b.vy = 0; b.va = 0;
      }
    } else {
      // A brief knock only delays sleep; it does not wipe the whole
      // stillness the body already banked. A resting block that rocks
      // microscopically on one corner would otherwise never sleep.
      b.sleepTimer = Math.max(0, b.sleepTimer - dt * 2);
    }
  }
};

Sim.prototype.wakeAll = function () {
  for (var i = 0; i < this.bodies.length; i++) {
    this.bodies[i].asleep = false;
    this.bodies[i].sleepTimer = 0;
  }
};

// Highest point of any block (not the ground, not a balloon drifting up):
// the highest corner of a rectangle, the top of a disc.
Sim.prototype.topHeight = function () {
  var top = 0;
  for (var i = 0; i < this.bodies.length; i++) {
    var b = this.bodies[i];
    if (b.ground) continue;
    if (b.mat && b.mat.special === 'float') continue;
    if (b.shape === 'disc') {
      if (b.y + b.r > top) top = b.y + b.r;
    } else {
      var cs = this.corners(b);
      for (var k = 0; k < 4; k++) {
        if (cs[k][1] > top) top = cs[k][1];
      }
    }
  }
  return top;
};

Sim.prototype.bodyAt = function (wx, wy) {
  for (var i = this.bodies.length - 1; i >= 0; i--) {
    var b = this.bodies[i];
    if (b.ground) continue;
    if (b.shape === 'disc') {
      if (Math.hypot(wx - b.x, wy - b.y) <= b.r) return b;
    } else {
      var c = Math.cos(-b.angle), s = Math.sin(-b.angle);
      var lx = (wx - b.x) * c - (wy - b.y) * s;
      var ly = (wx - b.x) * s + (wy - b.y) * c;
      if (Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2) return b;
    }
  }
  return null;
};

Sim.prototype.overlaps = function (x, y, w, h, angle) {
  var probe = { shape: 'rect', x: x, y: y, angle: angle, w: w, h: h };
  for (var i = 0; i < this.bodies.length; i++) {
    var b = this.bodies[i];
    if (b.ground) continue;
    var dx = b.x - x, dy = b.y - y;
    var reach = Math.hypot(w, h) / 2 + (b.shape === 'disc' ? b.r : Math.hypot(b.w, b.h) / 2);
    if (dx * dx + dy * dy > reach * reach + 0.04) continue;
    var hit = null;
    if (b.shape === 'rect') hit = this._rectRect(probe, b);
    else hit = this._discRect(b, probe, true);
    if (hit) return true;
  }
  return false;
};
