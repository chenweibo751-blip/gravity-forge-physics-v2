// Gravity Forge — blocks, material behaviour and particles.
// The factory turns a material + a position into a Sim body. Behaviours
// (glass shattering, bombs going off, balloons lifting) live here, not in
// the engine: the engine only moves bodies and reports contacts.

function Forge(sim) {
  this.sim = sim;
  this.blocks = [];       // live block bodies, in placement order
  this.parts = [];        // flying shards, sparks, smoke
  this.confetti = [];     // win celebration
  this.booms = [];        // expanding blast rings
  this.events = [];       // human-readable feed for the toast line
}

Forge.prototype.spawn = function (matId, x, y, angle) {
  var mat = materialById(matId);
  var b;
  if (mat.special === 'float') {
    b = this.sim.addDisc(x, y, 0.34, mat);
    b.spawnY = y;
  } else {
    b = this.sim.addRect(x, y, SETTINGS.blockW, SETTINGS.blockH, angle || 0, mat);
  }
  b.matId = matId;
  b.born = this.sim.time;
  this.blocks.push(b);
  return b;
};

Forge.prototype.discard = function (b) {
  var i = this.blocks.indexOf(b);
  if (i >= 0) this.blocks.splice(i, 1);
  this.sim.remove(b);
};

Forge.prototype.clearAll = function () {
  while (this.blocks.length) this.discard(this.blocks[0]);
  this.parts.length = 0;
  this.confetti.length = 0;
  this.booms.length = 0;
};

// One frame of behaviour: shatter, detonate, lift, decay particles.
Forge.prototype.tick = function (dt) {
  var sim = this.sim;
  for (var i = this.blocks.length - 1; i >= 0; i--) {
    var b = this.blocks[i];
    if (!b) continue;
    if (b.matId === 'glass') {
      // A hard knock shatters glass into shards. lastHit is the hardest
      // normal impact this step, recorded before the solver killed it.
      if ((b.lastHit || 0) > (b.mat.breakSpeed || 3.9)) {
        this._shatter(b);
        continue;
      }
    }
    if (b.matId === 'bomb') {
      if ((b.lastHit || 0) > (b.mat.tripSpeed || 4.1)) {
        this._detonate(b);
        continue;
      }
    }
  }
  this._stepParts(dt);
  this._stepConfetti(dt);
  for (var k = this.booms.length - 1; k >= 0; k--) {
    this.booms[k].age += dt;
    if (this.booms[k].age > 0.55) this.booms.splice(k, 1);
  }
};

Forge.prototype._shatter = function (b) {
  for (var i = 0; i < 14; i++) {
    var a = Math.random() * Math.PI * 2;
    var sp = 1.5 + Math.random() * 3.5;
    this.parts.push({
      x: b.x + (Math.random() - 0.5) * b.w,
      y: b.y + (Math.random() - 0.5) * b.h,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 1.2,
      life: 0.5 + Math.random() * 0.4, age: 0,
      size: 0.05 + Math.random() * 0.07, color: '#b8d9e6', spin: (Math.random() - 0.5) * 9
    });
  }
  this.events.push('glass shattered');
  this.discard(b);
};

Forge.prototype._detonate = function (b) {
  var R = b.mat.radius || 2.6;
  var P = b.mat.power || 26;
  this.booms.push({ x: b.x, y: b.y, r: R, age: 0 });
  for (var i = 0; i < 26; i++) {
    var a = Math.random() * Math.PI * 2;
    var sp = 3 + Math.random() * 7;
    this.parts.push({
      x: b.x, y: b.y,
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 2,
      life: 0.4 + Math.random() * 0.5, age: 0,
      size: 0.06 + Math.random() * 0.09, color: i % 3 ? '#ffb13d' : '#5b5f68',
      spin: (Math.random() - 0.5) * 12
    });
  }
  // Shove everything nearby away from the blast centre.
  for (var j = 0; j < this.sim.bodies.length; j++) {
    var o = this.sim.bodies[j];
    if (o === b || o.fixed) continue;
    var dx = o.x - b.x, dy = o.y - b.y;
    var dist = Math.hypot(dx, dy);
    if (dist > R || dist < 1e-4) continue;
    var f = P * (1 - dist / R) / (o.mass || 1);
    o.vx += (dx / dist) * f;
    o.vy += (dy / dist) * f + 2.5;
    o.va += (Math.random() - 0.5) * 6;
    o.asleep = false; o.sleepTimer = 0;
  }
  this.events.push('bomb detonated');
  this.discard(b);
};

Forge.prototype.celebrate = function (count) {
  for (var i = 0; i < count; i++) {
    this.confetti.push({
      x: (Math.random() - 0.5) * 14,
      y: 11 + Math.random() * 3,
      vx: (Math.random() - 0.5) * 2.5,
      vy: -(1 + Math.random() * 2),
      life: 2.2 + Math.random() * 1.4, age: 0,
      size: 0.07 + Math.random() * 0.08,
      color: ['#f2c14e', '#d95f6e', '#7fb069', '#7fb2d9', '#f5f2ea'][i % 5],
      spin: (Math.random() - 0.5) * 10, sway: Math.random() * Math.PI * 2
    });
  }
};

Forge.prototype._stepParts = function (dt) {
  for (var i = this.parts.length - 1; i >= 0; i--) {
    var p = this.parts[i];
    p.age += dt;
    if (p.age >= p.life) { this.parts.splice(i, 1); continue; }
    p.vy -= 9.5 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.y < 0.05) { p.y = 0.05; p.vy *= -0.35; p.vx *= 0.7; }
  }
};

Forge.prototype._stepConfetti = function (dt) {
  for (var i = this.confetti.length - 1; i >= 0; i--) {
    var p = this.confetti[i];
    p.age += dt;
    if (p.age >= p.life) { this.confetti.splice(i, 1); continue; }
    p.sway += dt * 3;
    p.x += (p.vx + Math.sin(p.sway) * 1.1) * dt;
    p.y += p.vy * dt;
    p.vy -= 1.6 * dt;
    if (p.y < 0.05) { p.y = 0.05; p.vy = 0; p.vx *= 0.8; }
  }
};

Forge.prototype.standingCount = function () {
  var n = 0;
  for (var i = 0; i < this.blocks.length; i++) {
    if (this.blocks[i].y > -0.5) n++;
  }
  return n;
};
