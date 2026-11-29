/* Gravity Forge — custom 2D rigid-body engine.
   Convex polygons (rotated boxes) + SAT + impulse contact resolution with friction,
   positional correction, sleeping, buoyancy and impact telemetry. No dependencies. */
(function () {
  'use strict';
  var GF = (window.GF = window.GF || {});
  var EPS = 1e-9;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function len(x, y) { return Math.sqrt(x * x + y * y); }

  var idCounter = 1;

  function Body(opts) {
    var w = opts.w;
    var h = opts.h;
    var isStatic = !!opts.static;
    var density = opts.density == null ? 1 : opts.density;
    var mass = isStatic ? 0 : density * w * h;
    var inertia = isStatic ? 0 : (mass * (w * w + h * h)) / 12;

    this.id = idCounter++;
    this.pos = { x: opts.x, y: opts.y };
    this.vel = { x: 0, y: 0 };
    this.angle = opts.angle || 0;
    this.angVel = 0;
    this.w = w;
    this.h = h;
    this.static = isStatic;
    this.mass = mass;
    this.invMass = isStatic ? 0 : 1 / mass;
    this.inertia = inertia;
    this.invInertia = isStatic ? 0 : 1 / inertia;
    this.restitution = opts.restitution == null ? 0.05 : opts.restitution;
    this.friction = opts.friction == null ? 0.65 : opts.friction;
    this.linearDamping = opts.linearDamping == null ? 0.12 : opts.linearDamping;
    this.angularDamping = opts.angularDamping == null ? 0.5 : opts.angularDamping;
    this.buoyancy = opts.buoyancy || 0;
    this.maxRise = opts.maxRise || 0;
    this.material = opts.material || 'wood';
    this.player = !!opts.player;
    this.cost = opts.cost || 0;
    this.sleeping = false;
    this.sleepTimer = 0;
    this.impactSpeed = 0;
    this.alive = true;
    this.bornAt = opts.bornAt || 0;
  }

  function corners(body) {
    var c = Math.cos(body.angle);
    var s = Math.sin(body.angle);
    var hw = body.w / 2;
    var hh = body.h / 2;
    var px = body.pos.x;
    var py = body.pos.y;
    return [
      { x: px + c * -hw - s * -hh, y: py + s * -hw + c * -hh },
      { x: px + c * hw - s * -hh, y: py + s * hw + c * -hh },
      { x: px + c * hw - s * hh, y: py + s * hw + c * hh },
      { x: px + c * -hw - s * hh, y: py + s * -hw + c * hh }
    ];
  }

  function aabb(body) {
    var pts = corners(body);
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < 4; i++) {
      var p = pts[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function project(pts, nx, ny) {
    var min = Infinity;
    var max = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      var d = p.x * nx + p.y * ny;
      if (d < min) min = d;
      if (d > max) max = d;
    }
    return { min: min, max: max };
  }

  function pointInPoly(p, poly, tol) {
    for (var i = 0; i < poly.length; i++) {
      var a = poly[i];
      var b = poly[(i + 1) % poly.length];
      var cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
      if (cross < -tol) return false;
    }
    return true;
  }

  // SAT overlap test. Returns { normal (a -> b), depth, points, e, mu } or null.
  function collide(a, b) {
    var A = corners(a);
    var B = corners(b);
    var bestDepth = Infinity;
    var bestNx = 0;
    var bestNy = 0;

    var polys = [A, B];
    for (var pi = 0; pi < 2; pi++) {
      var poly = polys[pi];
      for (var i = 0; i < 4; i++) {
        var p1 = poly[i];
        var p2 = poly[(i + 1) % 4];
        var nx = -(p2.y - p1.y);
        var ny = p2.x - p1.x;
        var l = len(nx, ny);
        if (l < EPS) continue;
        nx /= l;
        ny /= l;
        var pa = project(A, nx, ny);
        var pb = project(B, nx, ny);
        var overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
        if (overlap <= 0) return null;
        if (overlap < bestDepth) {
          bestDepth = overlap;
          bestNx = nx;
          bestNy = ny;
        }
      }
    }

    // Point the normal from a toward b.
    if ((b.pos.x - a.pos.x) * bestNx + (b.pos.y - a.pos.y) * bestNy < 0) {
      bestNx = -bestNx;
      bestNy = -bestNy;
    }

    var points = [];
    var push = function (p) {
      for (var j = 0; j < points.length; j++) {
        var dx = p.x - points[j].x;
        var dy = p.y - points[j].y;
        if (dx * dx + dy * dy < 0.0006) return;
      }
      points.push({ x: p.x, y: p.y });
    };

    for (var ai = 0; ai < 4; ai++) if (pointInPoly(A[ai], B, 0.012)) push(A[ai]);
    for (var bi = 0; bi < 4; bi++) if (pointInPoly(B[bi], A, 0.012)) push(B[bi]);

    if (!points.length) {
      var bestD = Infinity;
      var bp = null;
      for (var x = 0; x < 4; x++) {
        for (var y = 0; y < 4; y++) {
          var dx2 = A[x].x - B[y].x;
          var dy2 = A[x].y - B[y].y;
          var d2 = dx2 * dx2 + dy2 * dy2;
          if (d2 < bestD) {
            bestD = d2;
            bp = { x: (A[x].x + B[y].x) / 2, y: (A[x].y + B[y].y) / 2 };
          }
        }
      }
      if (bp) points.push(bp);
    }

    var e = Math.min(a.restitution, b.restitution);
    var mu = Math.sqrt(a.friction * b.friction);

    return {
      a: a,
      b: b,
      nx: bestNx,
      ny: bestNy,
      depth: bestDepth,
      points: points,
      e: e,
      mu: mu,
      impactSpeed: 0
    };
  }

  function invMassOf(body) { return body.static || body.sleeping ? 0 : body.invMass; }
  function invInertiaOf(body) { return body.static || body.sleeping ? 0 : body.invInertia; }

  function applyImpulse(body, jx, jy, px, py) {
    if (body.static || body.sleeping) return;
    body.vel.x += jx * body.invMass;
    body.vel.y += jy * body.invMass;
    var rx = px - body.pos.x;
    var ry = py - body.pos.y;
    body.angVel += (rx * jy - ry * jx) * body.invInertia;
  }

  function solveVelocity(contact) {
    var a = contact.a;
    var b = contact.b;
    var nx = contact.nx;
    var ny = contact.ny;
    var ia = invMassOf(a);
    var ib = invMassOf(b);
    var iia = invInertiaOf(a);
    var iib = invInertiaOf(b);
    if (ia + ib < EPS) return;

    for (var k = 0; k < contact.points.length; k++) {
      var p = contact.points[k];
      var rax = p.x - a.pos.x;
      var ray = p.y - a.pos.y;
      var rbx = p.x - b.pos.x;
      var rby = p.y - b.pos.y;
      var rvx = b.vel.x - b.angVel * rby - (a.vel.x - a.angVel * ray);
      var rvy = b.vel.y + b.angVel * rbx - (a.vel.y + a.angVel * rax);
      var vn = rvx * nx + rvy * ny;
      if (vn > 0.02) continue;
      if (-vn > contact.impactSpeed) contact.impactSpeed = -vn;

      var raCrossN = rax * ny - ray * nx;
      var rbCrossN = rbx * ny - rby * nx;
      var denom = ia + ib + raCrossN * raCrossN * iia + rbCrossN * rbCrossN * iib;
      if (denom < EPS) continue;

      var e = -vn > 1.1 ? contact.e : 0;
      var jn = (-(1 + e) * vn) / denom;
      jn = Math.max(0, jn);
      if (jn <= 0) continue;
      contact.normalImpulse += jn;

      applyImpulse(a, -nx * jn, -ny * jn, p.x, p.y);
      applyImpulse(b, nx * jn, ny * jn, p.x, p.y);

      // Friction along the tangent.
      var tx = -ny;
      var ty = nx;
      var rv2x = b.vel.x - b.angVel * rby - (a.vel.x - a.angVel * ray);
      var rv2y = b.vel.y + b.angVel * rbx - (a.vel.y + a.angVel * rax);
      var vt = rv2x * tx + rv2y * ty;
      var raCrossT = rax * ty - ray * tx;
      var rbCrossT = rbx * ty - rby * tx;
      var denomT = ia + ib + raCrossT * raCrossT * iia + rbCrossT * rbCrossT * iib;
      if (denomT > EPS) {
        var jt = -vt / denomT;
        var maxF = contact.mu * contact.normalImpulse;
        if (jt > maxF) jt = maxF;
        if (jt < -maxF) jt = -maxF;
        applyImpulse(a, -tx * jt, -ty * jt, p.x, p.y);
        applyImpulse(b, tx * jt, ty * jt, p.x, p.y);
      }
    }
  }

  function correctPosition(contact) {
    var a = contact.a;
    var b = contact.b;
    var ia = a.static || a.sleeping ? 0 : a.invMass;
    var ib = b.static || b.sleeping ? 0 : b.invMass;
    var inv = ia + ib;
    if (inv < EPS) return;
    var magnitude = Math.max(contact.depth - 0.004, 0) * 0.55 / inv;
    if (magnitude <= 0) return;
    a.pos.x -= contact.nx * magnitude * ia;
    a.pos.y -= contact.ny * magnitude * ia;
    b.pos.x += contact.nx * magnitude * ib;
    b.pos.y += contact.ny * magnitude * ib;
  }

  function wake(body) {
    if (body.static) return;
    body.sleeping = false;
    body.sleepTimer = 0;
  }

  function speedSq(body) {
    return body.vel.x * body.vel.x + body.vel.y * body.vel.y;
  }

  /**
   * Advance the simulation by dt. Returns collision contacts found this step.
   */
  function step(bodies, dt, config) {
    var gravity = config.gravity;
    var iterations = config.iterations;
    var maxSpeed = config.maxSpeed;
    var i, j, body;

    // Integrate forces.
    for (i = 0; i < bodies.length; i++) {
      body = bodies[i];
      if (body.static || !body.alive) continue;
      if (body.sleeping) {
        body.vel.x = 0;
        body.vel.y = 0;
        body.angVel = 0;
        continue;
      }
      body.vel.y += (body.buoyancy - gravity) * dt;
      var damp = Math.max(0, 1 - body.linearDamping * dt);
      body.vel.x *= damp;
      body.vel.y *= damp;
      body.angVel *= Math.max(0, 1 - body.angularDamping * dt);

      if (body.buoyancy > 0) {
        if (body.vel.y > body.maxRise) body.vel.y = body.maxRise;
        body.vel.x *= Math.max(0, 1 - 2.2 * dt);
      }

      var sp = len(body.vel.x, body.vel.y);
      if (sp > maxSpeed) {
        body.vel.x = (body.vel.x / sp) * maxSpeed;
        body.vel.y = (body.vel.y / sp) * maxSpeed;
      }
    }

    // Broadphase + manifold generation.
    var contacts = [];
    for (i = 0; i < bodies.length; i++) {
      var a = bodies[i];
      if (!a.alive) continue;
      var boxA = aabb(a);
      for (j = i + 1; j < bodies.length; j++) {
        var b = bodies[j];
        if (!b.alive) continue;
        if (a.static && b.static) continue;
        if (a.sleeping && b.sleeping) continue;
        var boxB = aabb(b);
        if (boxA.maxX < boxB.minX || boxB.maxX < boxA.minX) continue;
        if (boxA.maxY < boxB.minY || boxB.maxY < boxA.minY) continue;

        var c = collide(a, b);
        if (!c) continue;

        // A moving body wakes a sleeper it actually hits.
        if (a.sleeping && !b.sleeping && !b.static && speedSq(b) > 0.02) wake(a);
        if (b.sleeping && !a.sleeping && !a.static && speedSq(a) > 0.02) wake(b);

        c.normalImpulse = 0;
        contacts.push(c);
      }
    }

    // Velocity solve.
    for (var it = 0; it < iterations; it++) {
      for (i = 0; i < contacts.length; i++) solveVelocity(contacts[i]);
    }

    // Telemetry for material damage (only meaningful contacts).
    for (i = 0; i < contacts.length; i++) {
      var ct = contacts[i];
      if (ct.impactSpeed > 0.35) {
        if (ct.impactSpeed > ct.a.impactSpeed) ct.a.impactSpeed = ct.impactSpeed;
        if (ct.impactSpeed > ct.b.impactSpeed) ct.b.impactSpeed = ct.impactSpeed;
      }
    }

    // Positional correction (skip for sleeping to avoid waking stacks).
    for (i = 0; i < contacts.length; i++) {
      if (contacts[i].a.sleeping && contacts[i].b.sleeping) continue;
      correctPosition(contacts[i]);
    }

    // Integrate positions.
    for (i = 0; i < bodies.length; i++) {
      body = bodies[i];
      if (body.static || body.sleeping || !body.alive) continue;
      body.pos.x += body.vel.x * dt;
      body.pos.y += body.vel.y * dt;
      body.angle += body.angVel * dt;
    }

    // Sleep management.
    for (i = 0; i < bodies.length; i++) {
      body = bodies[i];
      if (body.static || !body.alive || body.sleeping) continue;
      if (body.buoyancy > 0) continue;
      if (speedSq(body) < 0.0045 && Math.abs(body.angVel) < 0.09) {
        body.sleepTimer += dt;
        if (body.sleepTimer > 0.55) {
          body.sleeping = true;
          body.vel.x = 0;
          body.vel.y = 0;
          body.angVel = 0;
        }
      } else {
        body.sleepTimer = 0;
      }
    }

    return contacts;
  }

  function makeBox(opts) {
    return new Body(opts);
  }

  function topOf(body) {
    var pts = corners(body);
    var top = -Infinity;
    for (var i = 0; i < 4; i++) if (pts[i].y > top) top = pts[i].y;
    return top;
  }

  function bottomOf(body) {
    var pts = corners(body);
    var bottom = Infinity;
    for (var i = 0; i < 4; i++) if (pts[i].y < bottom) bottom = pts[i].y;
    return bottom;
  }

  function containsPoint(body, x, y) {
    var pts = corners(body);
    return pointInPoly({ x: x, y: y }, pts, 0.001);
  }

  GF.Physics = {
    makeBox: makeBox,
    step: step,
    collide: collide,
    corners: corners,
    aabb: aabb,
    topOf: topOf,
    bottomOf: bottomOf,
    containsPoint: containsPoint,
    wake: wake,
    clamp: clamp
  };
})();
