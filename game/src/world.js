/* Gravity Forge — world state, materials in motion, destruction and particles. */
(function () {
  'use strict';
  var GF = (window.GF = window.GF || {});
  var C = GF.CONFIG;
  var P = GF.Physics;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function World() {
    this.bodies = [];
    this.particles = [];
    this.pendingBlasts = [];
    this.ground = null;
    this.shake = 0;
    this.flash = 0;
    this.time = 0;
    this.structuralPeak = 0;
    this.collapseTimer = 0;
    this.collapsed = false;
    this.lastPlacement = -99;
    this.explosions = 0;
    this.reset();
  }

  World.prototype.reset = function () {
    var ground = P.makeBox({
      x: 0,
      y: -0.55,
      w: C.WORLD.groundHalfWidth * 2,
      h: 1.1,
      static: true,
      friction: 0.9,
      restitution: 0.02,
      material: 'ground'
    });
    this.ground = ground;
    this.bodies = [ground];
    this.particles = [];
    this.pendingBlasts = [];
    this.shake = 0;
    this.flash = 0;
    this.time = 0;
    this.structuralPeak = 0;
    this.collapseTimer = 0;
    this.collapsed = false;
    this.lastPlacement = -99;
    this.explosions = 0;
  };

  World.prototype.playerBodies = function () {
    var out = [];
    for (var i = 0; i < this.bodies.length; i++) {
      if (this.bodies[i].player && this.bodies[i].alive) out.push(this.bodies[i]);
    }
    return out;
  };

  World.prototype.addBlock = function (key, x, y, angle, opts) {
    var mat = C.MATERIALS[key];
    if (!mat) return null;
    opts = opts || {};
    var body = P.makeBox({
      x: x,
      y: y,
      w: C.BLOCK.w,
      h: C.BLOCK.h,
      angle: angle || 0,
      density: mat.density,
      restitution: mat.restitution,
      friction: mat.friction,
      linearDamping: mat.linearDamping,
      angularDamping: mat.angularDamping,
      buoyancy: mat.buoyancy || 0,
      maxRise: mat.maxRise || 0,
      material: key,
      player: opts.player !== false,
      cost: mat.cost,
      bornAt: this.time
    });
    if (opts.sleeping) {
      body.sleeping = true;
      body.sleepTimer = 1;
    }
    this.bodies.push(body);
    this.lastPlacement = this.time;
    return body;
  };

  World.prototype.canPlace = function (key, x, y, angle) {
    if (x < -C.WORLD.placeHalfWidth || x > C.WORLD.placeHalfWidth) return false;
    if (y < 0.22 || y > 26) return false;
    var ghost = P.makeBox({
      x: x,
      y: y,
      w: C.BLOCK.w,
      h: C.BLOCK.h,
      angle: angle,
      static: true
    });
    for (var i = 0; i < this.bodies.length; i++) {
      var b = this.bodies[i];
      if (!b.alive) continue;
      var hit = P.collide(ghost, b);
      if (hit && hit.depth > 0.006) return false;
    }
    return true;
  };

  World.prototype.bodyAt = function (x, y) {
    for (var i = this.bodies.length - 1; i >= 0; i--) {
      var b = this.bodies[i];
      if (!b.alive || b.static || !b.player) continue;
      if (P.containsPoint(b, x, y)) return b;
    }
    return null;
  };

  World.prototype.removeBody = function (body) {
    body.alive = false;
    for (var i = this.bodies.length - 1; i >= 0; i--) {
      if (this.bodies[i] === body) this.bodies.splice(i, 1);
    }
  };

  World.prototype.wakeNear = function (x, y, radius) {
    for (var i = 0; i < this.bodies.length; i++) {
      var b = this.bodies[i];
      if (b.static || !b.alive || !b.sleeping) continue;
      var dx = b.pos.x - x;
      var dy = b.pos.y - y;
      if (dx * dx + dy * dy < radius * radius) P.wake(b);
    }
  };

  World.prototype.place = function (key, x, y, angle) {
    if (!this.canPlace(key, x, y, angle)) return null;
    var body = this.addBlock(key, x, y, angle);
    this.wakeNear(x, y, 2.4);
    this.burstDust(x, y - 0.25, 5, '#d9c6a5');
    return body;
  };

  World.prototype.clear = function (refundValue) {
    for (var i = this.bodies.length - 1; i >= 0; i--) {
      if (this.bodies[i].player) this.bodies.splice(i, 1);
    }
    this.particles = [];
    this.pendingBlasts = [];
    this.structuralPeak = 0;
    this.collapseTimer = 0;
    this.collapsed = false;
    this.shake = 0;
    this.flash = 0;
    this.lastPlacement = this.time;
    return refundValue || 0;
  };

  World.prototype.burstDust = function (x, y, count, color) {
    for (var i = 0; i < count; i++) {
      this.particles.push({
        type: 'dust',
        x: x + rand(-0.35, 0.35),
        y: y + rand(-0.15, 0.15),
        vx: rand(-1.1, 1.1),
        vy: rand(0.2, 1.6),
        size: rand(0.06, 0.16),
        color: color,
        life: rand(0.35, 0.8),
        maxLife: 0.8,
        gravity: -1.5,
        rot: 0,
        vr: 0
      });
    }
  };

  World.prototype.sparkBurst = function (x, y, count, palette, power) {
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var s = rand(0.35, 1) * power;
      this.particles.push({
        type: 'spark',
        x: x,
        y: y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s + 1.2,
        size: rand(0.035, 0.1),
        color: palette[(Math.random() * palette.length) | 0],
        life: rand(0.3, 0.9),
        maxLife: 0.9,
        gravity: 9,
        rot: 0,
        vr: 0
      });
    }
  };

  World.prototype.shatter = function (body, reason) {
    if (!body.alive) return;
    var pts = P.corners(body);
    var cx = body.pos.x;
    var cy = body.pos.y;
    for (var i = 0; i < 14; i++) {
      var p = pts[i % 4];
      this.particles.push({
        type: 'shard',
        x: cx + rand(-0.5, 0.5),
        y: cy + rand(-0.18, 0.18),
        vx: (p.x - cx) * rand(2, 5) + rand(-1, 1),
        vy: (p.y - cy) * rand(2, 5) + rand(1, 3.5),
        size: rand(0.05, 0.17),
        color: i % 3 === 0 ? '#e9feff' : i % 3 === 1 ? '#9ee8ff' : '#5ec4e6',
        life: rand(0.6, 1.4),
        maxLife: 1.4,
        gravity: 12,
        rot: Math.random() * 6.28,
        vr: rand(-12, 12)
      });
    }
    this.sparkBurst(cx, cy, 10, ['#e9feff', '#9ee8ff', '#ffffff'], 4.2);
    this.flash = Math.max(this.flash, 0.18);
    this.shake = Math.max(this.shake, 3.5);
    this.removeBody(body);
    if (reason === 'impact') this.burstDust(cx, cy, 5, '#bdefff');
  };

  World.prototype.explode = function (body) {
    if (!body || !body.alive || body.exploded) return;
    body.exploded = true;
    var cx = body.pos.x;
    var cy = body.pos.y;
    var radius = 3.35;
    this.explosions++;
    this.shake = Math.max(this.shake, 16);
    this.flash = Math.max(this.flash, 0.7);

    // Fireball visuals.
    for (var i = 0; i < 26; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = rand(1.5, 8);
      this.particles.push({
        type: 'spark',
        x: cx,
        y: cy,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp + 1.5,
        size: rand(0.06, 0.2),
        color: i % 3 === 0 ? '#ffe28a' : i % 3 === 1 ? '#ff9a3c' : '#ff5b35',
        life: rand(0.35, 0.95),
        maxLife: 0.95,
        gravity: 8,
        rot: 0,
        vr: 0
      });
    }
    for (var s = 0; s < 12; s++) {
      this.particles.push({
        type: 'smoke',
        x: cx + rand(-0.5, 0.5),
        y: cy + rand(-0.3, 0.3),
        vx: rand(-1.5, 1.5),
        vy: rand(0.6, 2.8),
        size: rand(0.3, 0.75),
        color: 'rgba(60,52,48,0.55)',
        life: rand(0.9, 1.8),
        maxLife: 1.8,
        gravity: -1.6,
        rot: rand(0, 6.28),
        vr: rand(-2, 2)
      });
    }

    this.removeBody(body);

    var snapshot = this.bodies.slice();
    for (var j = 0; j < snapshot.length; j++) {
      var b = snapshot[j];
      if (!b.alive || b.static) continue;
      var dx = b.pos.x - cx;
      var dy = b.pos.y - cy;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > radius) continue;
      var falloff = Math.pow(1 - dist / radius, 1.35);
      var nx = dist > 0.001 ? dx / dist : 0;
      var ny = dist > 0.001 ? dy / dist : 1;

      if (b.material === 'tnt' && !b.exploded) {
        var target = b;
        this.pendingBlasts.push({ body: target, delay: 0.06 + Math.random() * 0.12 });
        continue;
      }
      if (b.material === 'glass') {
        this.shatter(b, 'blast');
        continue;
      }
      P.wake(b);
      var dv = (10.5 * falloff) / Math.sqrt(Math.max(b.mass, 0.15));
      b.vel.x += nx * dv;
      b.vel.y += ny * dv + 1.2 * falloff;
      b.angVel += (Math.random() - 0.5) * 9 * falloff;
    }

    this.wakeNear(cx, cy, radius + 1.5);
  };

  World.prototype.update = function (dt) {
    if (this.collapsed) dt = dt * 0.35;
    this.time += dt;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 26);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.4);

    var contacts = P.step(this.bodies, Math.min(dt, 1 / 60), C.PHYSICS);

    // Pending chain blasts.
    for (var pi = this.pendingBlasts.length - 1; pi >= 0; pi--) {
      var pb = this.pendingBlasts[pi];
      pb.delay -= dt;
      if (pb.delay <= 0) {
        this.pendingBlasts.splice(pi, 1);
        if (pb.body && pb.body.alive) this.explode(pb.body);
      }
    }

    // Material responses + cleanup of runaway balloons.
    for (var i = this.bodies.length - 1; i >= 0; i--) {
      var b = this.bodies[i];
      if (!b.alive || b.static) continue;
      if (b.impactSpeed > 0.4) {
        if (b.material === 'glass' && b.impactSpeed >= C.MATERIALS.glass.shatterSpeed) {
          this.shatter(b, 'impact');
          continue;
        }
        if (b.material === 'tnt' && b.impactSpeed >= C.MATERIALS.tnt.explodeSpeed) {
          this.explode(b);
          continue;
        }
        if ((b.material === 'stone' || b.material === 'metal') && b.impactSpeed > 4.5) {
          this.burstDust(b.pos.x, b.pos.y - 0.2, 3, b.material === 'metal' ? '#b8c9d6' : '#a0a4a8');
        }
      }
      if (b.pos.y > 42 || b.pos.y < -8 || Math.abs(b.pos.x) > 26) {
        this.removeBody(b);
      }
    }
    for (var k = 0; k < this.bodies.length; k++) this.bodies[k].impactSpeed = 0;

    // Particles.
    for (var q = this.particles.length - 1; q >= 0; q--) {
      var p = this.particles[q];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(q, 1);
        continue;
      }
      p.vy -= (p.gravity || 0) * dt;
      p.vx *= 1 - 0.7 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.type === 'smoke') p.size += dt * 0.45;
    }
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);

    // Structural height + collapse detection.
    var m = this.metrics();
    if (m.structuralTop > this.structuralPeak) this.structuralPeak = m.structuralTop;
    var quiet = this.time - this.lastPlacement > 1.0;
    var fallenLow = m.structuralTop < Math.max(0.95, this.structuralPeak * 0.36);
    var enough = m.count >= 3 && this.structuralPeak >= 3.6 && quiet;
    if (fallenLow && enough) {
      this.collapseTimer += dt;
      if (this.collapseTimer > 1.35) this.collapsed = true;
    } else {
      this.collapseTimer = Math.max(0, this.collapseTimer - dt * 2);
    }

    var loose = 0;
    for (var n = 0; n < this.bodies.length; n++) {
      var bb = this.bodies[n];
      if (bb.player && bb.alive && bb.pos.y < -2.5) loose++;
    }
    if (loose > 1) this.collapsed = true;

    return contacts;
  };

  World.prototype.metrics = function () {
    var top = 0;
    var structuralTop = 0;
    var count = 0;
    var goalBodies = 0;
    for (var i = 0; i < this.bodies.length; i++) {
      var b = this.bodies[i];
      if (!b.player || !b.alive) continue;
      count++;
      var t = P.topOf(b);
      if (t > top) top = t;
      if (b.material !== 'balloon') {
        if (t > structuralTop) structuralTop = t;
        if (t >= C.GOAL_HEIGHT) goalBodies++;
      }
    }
    return {
      top: top,
      structuralTop: structuralTop,
      count: count,
      goalBodies: goalBodies,
      atGoal: goalBodies > 0
    };
  };

  GF.World = World;
})();
