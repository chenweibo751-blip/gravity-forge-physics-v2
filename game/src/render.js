/* Gravity Forge — canvas renderer, HUD and all screens. */
(function () {
  'use strict';
  var GF = (window.GF = window.GF || {});
  var C = GF.CONFIG;

  var UI_FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
  var DISPLAY_FONT = 'Georgia, "Times New Roman", serif';

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function spacing(ctx, v) {
    try { ctx.letterSpacing = v; } catch (e) { /* older canvas */ }
  }

  function hash(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 0;
    this.H = 0;
    this.dpr = 1;
    this.ppm = 50;
    this.originX = 0;
    this.originY = 0;
    this.time = 0;
    this.hits = { materials: [] };
    this.stars = [];
    this.clouds = [];
    this.cracks = [];
    this.lastW = 0;
    this.lastH = 0;
    this.resize();
  }

  Renderer.prototype.resize = function () {
    var w = window.innerWidth || 1280;
    var h = window.innerHeight || 800;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.lastW && h === this.lastH && dpr === this.dpr) return;
    this.lastW = w;
    this.lastH = h;
    this.dpr = dpr;
    this.W = w;
    this.H = h;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.originX = w / 2;
    this.originY = h - Math.max(104, h * 0.155);
    var usableH = this.originY - Math.max(96, h * 0.11);
    this.ppm = Math.min(w / 19.5, usableH / 13.2);

    this.makeBackdrop(w, h);
  };

  Renderer.prototype.makeBackdrop = function (w, h) {
    this.stars = [];
    var count = Math.floor((w * h) / 15000);
    for (var i = 0; i < count; i++) {
      this.stars.push({
        x: hash(i * 3.1) * w,
        y: hash(i * 7.7) * h * 0.7,
        r: 0.5 + hash(i * 11.3) * 1.4,
        a: 0.18 + hash(i * 5.9) * 0.65,
        p: hash(i * 2.3) * 6.28
      });
    }
    this.clouds = [];
    for (var c = 0; c < 5; c++) {
      this.clouds.push({
        x: hash(c * 9.1) * w,
        y: h * (0.24 + hash(c * 4.2) * 0.34),
        w: 120 + hash(c * 6.4) * 260,
        h: 16 + hash(c * 8.2) * 22,
        a: 0.035 + hash(c * 12.2) * 0.05
      });
    }
    this.cracks = [];
    for (var k = 0; k < 12; k++) {
      var cx = (hash(k * 2.7) - 0.5) * 17;
      var pts = [];
      for (var j = 0; j < 4; j++) {
        pts.push({ x: cx + (hash(k * 5 + j) - 0.5) * 1.4, y: -0.1 - j * 0.16 });
      }
      this.cracks.push({ pts: pts, a: 0.1 + hash(k * 4.3) * 0.28 });
    }
  };

  Renderer.prototype.worldToScreen = function (x, y) {
    return { x: this.originX + x * this.ppm, y: this.originY - y * this.ppm };
  };

  Renderer.prototype.screenToWorld = function (x, y) {
    return { x: (x - this.originX) / this.ppm, y: (this.originY - y) / this.ppm };
  };

  Renderer.prototype.render = function (game, dt) {
    this.resize();
    this.time += dt;
    var ctx = this.ctx;
    this.hits = { materials: [] };
    ctx.clearRect(0, 0, this.W, this.H);
    this.drawSky();

    ctx.save();
    var sx = 0;
    var sy = 0;
    if (game.world && game.world.shake > 0) {
      sx = (Math.random() - 0.5) * game.world.shake;
      sy = (Math.random() - 0.5) * game.world.shake;
    }
    ctx.translate(sx, sy);

    this.drawMountains();
    this.drawForgeGlow();
    this.drawGoalLine(game);
    this.drawGround();
    this.drawAmbient();

    if (game.world) {
      this.drawBodies(game);
      this.drawParticles(game.world.particles);
      if (game.state === 'playing' && game.aim && game.aim.visible) this.drawGhost(game);
    }

    ctx.restore();

    if (game.world && game.world.flash > 0) {
      ctx.fillStyle = 'rgba(255,205,140,' + (game.world.flash * 0.36) + ')';
      ctx.fillRect(0, 0, this.W, this.H);
    }

    if (game.state !== 'title') {
      this.drawHUD(game);
      this.drawMaterialBar(game);
      this.drawHoldMeter(game);
      this.drawHints(game);
    }

    if (game.state === 'title') this.drawTitle(game);
    if (game.state === 'paused') this.drawPause(game);
    if (game.state === 'won') this.drawWin(game);
    if (game.state === 'lost') this.drawLose(game);
  };

  /* ------------------------------------------------------------------ sky */
  Renderer.prototype.drawSky = function () {
    var ctx = this.ctx;
    var W = this.W;
    var H = this.H;
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#060a15');
    g.addColorStop(0.32, '#101a33');
    g.addColorStop(0.58, '#282344');
    g.addColorStop(0.78, '#553548');
    g.addColorStop(0.9, '#8f4b3e');
    g.addColorStop(1, '#3a2420');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    for (var i = 0; i < this.stars.length; i++) {
      var s = this.stars[i];
      var tw = 0.65 + 0.35 * Math.sin(this.time * 1.4 + s.p);
      ctx.globalAlpha = s.a * tw;
      ctx.fillStyle = i % 9 === 0 ? '#ffe9bd' : '#dbe6ff';
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, 6.2832);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Soft high clouds catching the forge light.
    for (var c = 0; c < this.clouds.length; c++) {
      var cl = this.clouds[c];
      var x = cl.x + Math.sin(this.time * 0.02 + c) * 30;
      var cg = ctx.createRadialGradient(x, cl.y, 0, x, cl.y, cl.w * 0.6);
      cg.addColorStop(0, 'rgba(255,178,126,' + cl.a + ')');
      cg.addColorStop(1, 'rgba(255,178,126,0)');
      ctx.fillStyle = cg;
      ctx.save();
      ctx.translate(x, cl.y);
      ctx.scale(1, cl.h / cl.w);
      ctx.beginPath();
      ctx.arc(0, 0, cl.w * 0.6, 0, 6.2832);
      ctx.fill();
      ctx.restore();
    }
  };

  Renderer.prototype.drawMountains = function () {
    var ctx = this.ctx;
    var W = this.W;
    var base = this.originY + 4;
    var layers = [
      { h: 0.44, color: '#0a1020', a: 0.85, seed: 3, step: 170 },
      { h: 0.3, color: '#111a2c', a: 0.92, seed: 8, step: 120 }
    ];
    for (var l = 0; l < layers.length; l++) {
      var L = layers[l];
      ctx.beginPath();
      ctx.moveTo(-20, base + 40);
      var x = -20;
      var i = 0;
      while (x < W + 160) {
        var h = L.h * this.H * (0.45 + hash(L.seed + i * 1.7) * 0.85);
        var mid = x + L.step * (0.4 + hash(i * 2.4 + L.seed) * 0.3);
        ctx.lineTo(mid, base - h);
        ctx.lineTo(x + L.step * 1.15, base - h * 0.22);
        x += L.step;
        i++;
      }
      ctx.lineTo(W + 40, base + 40);
      ctx.closePath();
      ctx.fillStyle = L.color;
      ctx.fill();

      // Warm rim on the inner layer ridge.
      if (l === 1) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.09;
        ctx.strokeStyle = '#ffb06a';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }
    }
  };

  Renderer.prototype.drawForgeGlow = function () {
    var ctx = this.ctx;
    var gy = this.originY;
    var g = ctx.createRadialGradient(this.originX, gy + 20, 0, this.originX, gy + 20, this.W * 0.55);
    g.addColorStop(0, 'rgba(255,132,58,0.26)');
    g.addColorStop(0.45, 'rgba(255,110,50,0.09)');
    g.addColorStop(1, 'rgba(255,110,50,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, gy - this.H * 0.5, this.W, this.H * 0.55);
  };

  Renderer.prototype.drawGoalLine = function (game) {
    var ctx = this.ctx;
    var y = this.worldToScreen(0, C.GOAL_HEIGHT).y;
    var left = this.originX - C.WORLD.halfWidth * this.ppm;
    var right = this.originX + C.WORLD.halfWidth * this.ppm;
    var holding = game.hold > 0;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var glow = ctx.createLinearGradient(left, 0, right, 0);
    glow.addColorStop(0, 'rgba(255,203,92,0)');
    glow.addColorStop(0.18, 'rgba(255,203,92,0.22)');
    glow.addColorStop(0.5, holding ? 'rgba(255,235,160,0.5)' : 'rgba(255,203,92,0.32)');
    glow.addColorStop(0.82, 'rgba(255,203,92,0.22)');
    glow.addColorStop(1, 'rgba(255,203,92,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(left, y - 9, right - left, 18);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = holding ? '#fff3bd' : '#f4c85e';
    ctx.lineWidth = holding ? 3 : 2.2;
    ctx.shadowColor = 'rgba(255,197,80,0.9)';
    ctx.shadowBlur = holding ? 22 : 13;
    ctx.setLineDash([Math.max(9, this.ppm * 0.22), Math.max(7, this.ppm * 0.14)]);
    ctx.lineDashOffset = -this.time * 26;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.restore();

    // Flag posts at both ends.
    for (var side = -1; side <= 1; side += 2) {
      var px = this.originX + side * C.WORLD.halfWidth * this.ppm;
      ctx.save();
      ctx.strokeStyle = '#c9a25c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, y + 2);
      ctx.lineTo(px, y - 42);
      ctx.stroke();
      ctx.fillStyle = '#f4c85e';
      ctx.beginPath();
      ctx.moveTo(px, y - 42);
      ctx.lineTo(px + (side < 0 ? 22 : -22), y - 35);
      ctx.lineTo(px, y - 27);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Goal plaque, kept to the right of the build area.
    var gw = 196;
    var gx = this.originX + C.WORLD.halfWidth * this.ppm - gw - 8;
    gx = clamp(gx, 12, this.W - gw - 12);
    var gy = y - 50;
    ctx.save();
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = 'rgba(16,14,20,0.72)';
    rr(ctx, gx, gy, gw, 32, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,200,94,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#f6d480';
    ctx.font = '700 11px ' + UI_FONT;
    spacing(ctx, '1.4px');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('GOAL 11.6 m  ·  HOLD 3.0 s', gx + gw / 2, gy + 16.5);
    spacing(ctx, '0px');
    ctx.restore();
  };

  Renderer.prototype.drawGround = function () {
    var ctx = this.ctx;
    var gy = this.originY;
    var half = C.WORLD.groundHalfWidth * this.ppm;
    var left = this.originX - half;
    var right = this.originX + half;

    // Deep earth body.
    var g = ctx.createLinearGradient(0, gy, 0, this.H);
    g.addColorStop(0, '#2c2724');
    g.addColorStop(0.28, '#211e1d');
    g.addColorStop(1, '#121011');
    ctx.fillStyle = g;
    ctx.fillRect(left, gy, right - left, this.H - gy);

    // Top slab highlight.
    var top = ctx.createLinearGradient(0, gy, 0, gy + 26);
    top.addColorStop(0, '#5b5148');
    top.addColorStop(0.35, '#3b3430');
    top.addColorStop(1, '#2a2523');
    ctx.fillStyle = top;
    ctx.fillRect(left, gy, right - left, 26);
    ctx.fillStyle = 'rgba(255,196,120,0.22)';
    ctx.fillRect(left, gy, right - left, 1.5);

    // Stone seams.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,220,180,0.05)';
    ctx.lineWidth = 1;
    for (var i = 0; i < 9; i++) {
      var y = gy + 22 + i * 24;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
    }
    for (var s = 0; s < 32; s++) {
      var x = left + hash(s * 4.1) * (right - left);
      var yy = gy + 18 + hash(s * 7.3) * (this.H - gy);
      ctx.globalAlpha = 0.035 + hash(s) * 0.05;
      ctx.fillStyle = s % 3 === 0 ? '#ffb26e' : '#d8c7b0';
      ctx.beginPath();
      ctx.arc(x, yy, 1 + hash(s * 2.2) * 3.5, 0, 6.2832);
      ctx.fill();
    }
    ctx.restore();

    // Ember cracks.
    for (var c = 0; c < this.cracks.length; c++) {
      var cr = this.cracks[c];
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,116,48,' + cr.a + ')';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (var p = 0; p < cr.pts.length; p++) {
        var sp = this.worldToScreen(cr.pts[p].x, cr.pts[p].y);
        if (p === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Front rim shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(left, gy + 26, right - left, 5);

    // Ruler along the left edge of the platform.
    var rx = this.originX - (C.WORLD.halfWidth - 0.32) * this.ppm;
    ctx.save();
    ctx.strokeStyle = 'rgba(226,214,192,0.2)';
    ctx.fillStyle = 'rgba(226,214,192,0.42)';
    ctx.lineWidth = 1;
    ctx.font = '9px ' + UI_FONT;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (var m = 0; m <= 13; m++) {
      var my = this.worldToScreen(0, m).y;
      if (my < 80) continue;
      var gold = m === 12;
      ctx.strokeStyle = gold ? 'rgba(246,212,128,0.75)' : 'rgba(226,214,192,0.18)';
      var lw = m % 2 === 0 ? 12 : 6;
      ctx.beginPath();
      ctx.moveTo(rx - lw, my);
      ctx.lineTo(rx, my);
      ctx.stroke();
      if (m % 2 === 0) {
        ctx.fillStyle = gold ? 'rgba(246,212,128,0.9)' : 'rgba(226,214,192,0.4)';
        ctx.fillText(m + 'm', rx - 15, my);
      }
    }
    ctx.restore();
  };

  Renderer.prototype.drawAmbient = function () {
    var ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 26; i++) {
      var seed = i * 1.618;
      var life = (this.time * (0.12 + hash(seed) * 0.2) + hash(seed * 3.3)) % 1;
      var x = ((hash(seed * 2.1) - 0.5) * 15 + Math.sin(this.time * 0.4 + i) * 0.4);
      var y = life * 10.5 + 0.1;
      var p = this.worldToScreen(x, y);
      var a = Math.sin(life * Math.PI) * 0.4;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,217,140,' + a + ')' : 'rgba(255,133,70,' + (a * 0.7) + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.7 + hash(seed * 5.2) * 1.7, 0, 6.2832);
      ctx.fill();
    }
    ctx.restore();
  };

  /* --------------------------------------------------------------- bodies */
  Renderer.prototype.drawBodies = function (game) {
    var ctx = this.ctx;
    var world = game.world;
    for (var i = 0; i < world.bodies.length; i++) {
      var b = world.bodies[i];
      if (!b.alive || b.static) continue;
      this.drawBody(b, 1);
    }
    // Goal-glow rim on blocks past the line.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (var j = 0; j < world.bodies.length; j++) {
      var bb = world.bodies[j];
      if (!bb.alive || bb.static || bb.material === 'balloon') continue;
      if (GF.Physics.topOf(bb) >= C.GOAL_HEIGHT) {
        var p = this.worldToScreen(bb.pos.x, bb.pos.y);
        var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 34);
        g.addColorStop(0, 'rgba(255,220,130,0.18)');
        g.addColorStop(1, 'rgba(255,220,130,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 34, 0, 6.2832);
        ctx.fill();
      }
    }
    ctx.restore();
  };

  Renderer.prototype.drawBody = function (body, alpha) {
    var ctx = this.ctx;
    var mat = C.MATERIALS[body.material] || C.MATERIALS.wood;
    var p = this.worldToScreen(body.pos.x, body.pos.y);
    var ppm = this.ppm;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(-body.angle);
    ctx.scale(ppm, ppm);

    var w = body.w;
    var h = body.h;
    var x = -w / 2;
    var y = -h / 2;
    var r = 0.065;

    // Drop shadow-ish under-rim.
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    rr(ctx, x + 0.035, y + 0.045, w, h, r);
    ctx.fill();

    if (body.material === 'glass') {
      this.paintGlass(ctx, x, y, w, h, r, mat, body);
    } else if (body.material === 'balloon') {
      this.paintBalloon(ctx, x, y, w, h, r, mat, body);
    } else {
      var g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, mat.light);
      g.addColorStop(0.22, mat.color);
      g.addColorStop(0.8, mat.color);
      g.addColorStop(1, mat.dark);
      ctx.fillStyle = g;
      rr(ctx, x, y, w, h, r);
      ctx.fill();
      ctx.strokeStyle = mat.edge;
      ctx.lineWidth = 0.022;
      ctx.stroke();

      if (body.material === 'wood') this.paintWood(ctx, x, y, w, h, mat, body);
      if (body.material === 'stone') this.paintStone(ctx, x, y, w, h, mat, body);
      if (body.material === 'metal') this.paintMetal(ctx, x, y, w, h, mat, body);
      if (body.material === 'tnt') this.paintTNT(ctx, x, y, w, h, mat, body);
      if (body.material === 'bouncy') this.paintBouncy(ctx, x, y, w, h, mat, body);
    }

    // Shared bevel highlight.
    ctx.globalAlpha = alpha * 0.5;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 0.014;
    ctx.beginPath();
    ctx.moveTo(x + r, y + 0.012);
    ctx.lineTo(x + w - r, y + 0.012);
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype.paintWood = function (ctx, x, y, w, h, mat, body) {
    ctx.save();
    ctx.strokeStyle = 'rgba(96,58,26,0.35)';
    ctx.lineWidth = 0.012;
    for (var i = 0; i < 3; i++) {
      var yy = y + h * (0.28 + i * 0.22);
      ctx.beginPath();
      ctx.moveTo(x + 0.06, yy);
      ctx.bezierCurveTo(x + w * 0.3, yy - 0.025, x + w * 0.6, yy + 0.03, x + w - 0.06, yy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(70,42,18,0.5)';
    for (var n = 0; n < 2; n++) {
      var nx = x + (n === 0 ? 0.08 : w - 0.08);
      ctx.beginPath();
      ctx.arc(nx, y + h / 2, 0.016, 0, 6.2832);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.paintStone = function (ctx, x, y, w, h, mat, body) {
    ctx.save();
    for (var i = 0; i < 9; i++) {
      var s = hash(body.id * 7.3 + i * 3.1);
      var px = x + 0.06 + hash(body.id + i * 2.7) * (w - 0.12);
      var py = y + 0.06 + hash(body.id * 3.1 + i) * (h - 0.12);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(40,44,48,0.22)';
      ctx.beginPath();
      ctx.ellipse(px, py, 0.018 + s * 0.02, 0.012 + s * 0.012, s * 3, 0, 6.2832);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(45,48,52,0.4)';
    ctx.lineWidth = 0.012;
    ctx.beginPath();
    ctx.moveTo(x + 0.1, y + h * 0.55);
    ctx.lineTo(x + w * 0.45, y + h * 0.48);
    ctx.lineTo(x + w * 0.6, y + h * 0.62);
    ctx.stroke();
    ctx.restore();
  };

  Renderer.prototype.paintMetal = function (ctx, x, y, w, h, mat, body) {
    ctx.save();
    var sheen = ctx.createLinearGradient(x, 0, x + w, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(0.3, 'rgba(255,255,255,0.42)');
    sheen.addColorStop(0.42, 'rgba(255,255,255,0.06)');
    sheen.addColorStop(0.7, 'rgba(255,255,255,0.22)');
    sheen.addColorStop(1, 'rgba(255,255,255,0.02)');
    ctx.fillStyle = sheen;
    rr(ctx, x, y, w, h, 0.06);
    ctx.fill();

    ctx.fillStyle = 'rgba(48,66,80,0.7)';
    var riv = [[x + 0.09, y + 0.1], [x + w - 0.09, y + 0.1], [x + 0.09, y + h - 0.1], [x + w - 0.09, y + h - 0.1]];
    for (var i = 0; i < riv.length; i++) {
      ctx.beginPath();
      ctx.arc(riv[i][0], riv[i][1], 0.022, 0, 6.2832);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.beginPath();
      ctx.arc(riv[i][0] - 0.006, riv[i][1] - 0.006, 0.009, 0, 6.2832);
      ctx.fill();
      ctx.fillStyle = 'rgba(48,66,80,0.7)';
    }
    ctx.restore();
  };

  Renderer.prototype.paintTNT = function (ctx, x, y, w, h, mat, body) {
    ctx.save();
    ctx.fillStyle = 'rgba(40,12,10,0.78)';
    ctx.fillRect(x + 0.01, y + h * 0.27, w - 0.02, h * 0.46);
    ctx.fillStyle = '#2b0f0c';
    ctx.font = '700 ' + (h * 0.34).toFixed(3) + 'px ' + UI_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('TNT', 0, 0.005);
    ctx.fillStyle = 'rgba(255,232,180,0.85)';
    for (var i = 0; i < 4; i++) {
      var px = x + 0.16 + i * (w - 0.32) / 3;
      ctx.beginPath();
      ctx.arc(px, y + h * 0.17, 0.014, 0, 6.2832);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255,220,160,0.35)';
    ctx.lineWidth = 0.012;
    ctx.strokeRect(x + 0.04, y + 0.04, w - 0.08, h - 0.08);
    ctx.restore();
  };

  Renderer.prototype.paintBouncy = function (ctx, x, y, w, h, mat, body) {
    ctx.save();
    ctx.strokeStyle = 'rgba(9,82,50,0.7)';
    ctx.lineWidth = 0.02;
    ctx.lineJoin = 'round';
    for (var i = 0; i < 3; i++) {
      var cx = x + w * (0.2 + i * 0.3);
      ctx.beginPath();
      ctx.moveTo(cx - 0.09, y + h * 0.24);
      for (var k = 0; k < 4; k++) {
        ctx.lineTo(cx + (k % 2 === 0 ? 0.08 : -0.08), y + h * (0.33 + k * 0.11));
      }
      ctx.lineTo(cx + 0.09, y + h * 0.8);
      ctx.stroke();
    }
    var gl = ctx.createLinearGradient(x, y, x + w, y + h);
    gl.addColorStop(0, 'rgba(255,255,255,0.32)');
    gl.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    gl.addColorStop(1, 'rgba(255,255,255,0.18)');
    ctx.fillStyle = gl;
    rr(ctx, x, y, w, h, 0.07);
    ctx.fill();
    ctx.restore();
  };

  Renderer.prototype.paintGlass = function (ctx, x, y, w, h, r, mat, body) {
    ctx.save();
    var g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(224,252,255,0.72)');
    g.addColorStop(0.5, 'rgba(139,224,247,0.42)');
    g.addColorStop(1, 'rgba(78,168,201,0.55)');
    ctx.fillStyle = g;
    rr(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.strokeStyle = 'rgba(206,248,255,0.85)';
    ctx.lineWidth = 0.02;
    ctx.stroke();

    ctx.save();
    rr(ctx, x, y, w, h, r);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.12, y + h);
    ctx.lineTo(x + w * 0.32, y);
    ctx.lineTo(x + w * 0.46, y);
    ctx.lineTo(x + w * 0.26, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x, y + h * 0.72, w, h * 0.1);
    ctx.restore();
    ctx.restore();
  };

  Renderer.prototype.paintBalloon = function (ctx, x, y, w, h, r, mat, body) {
    ctx.save();
    // Small basket bar.
    ctx.fillStyle = '#8c5a34';
    rr(ctx, x + w * 0.16, y + h - 0.1, w * 0.68, 0.085, 0.03);
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,40,18,0.65)';
    ctx.lineWidth = 0.008;
    ctx.beginPath();
    for (var s = 0; s < 3; s++) {
      var bx = x + w * (0.21 + s * 0.29);
      ctx.moveTo(bx, y + h - 0.1);
      ctx.lineTo(0 + (bx - 0) * 0.75, y + h * 0.48);
    }
    ctx.stroke();

    for (var i = 0; i < 3; i++) {
      var cx = x + w * (0.253 + i * 0.247);
      var cy = y + h * 0.4 + (i === 1 ? -0.04 : 0);
      var rad = h * 0.36;
      var bg = ctx.createRadialGradient(cx - rad * 0.35, cy - rad * 0.45, rad * 0.12, cx, cy, rad * 1.2);
      bg.addColorStop(0, '#ffe0e7');
      bg.addColorStop(0.28, i === 1 ? '#ff9ab1' : '#ff7d9a');
      bg.addColorStop(1, i === 1 ? '#d94a6d' : '#b93255');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad * 0.82, rad, 0, 0, 6.2832);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120,25,55,0.45)';
      ctx.lineWidth = 0.008;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.ellipse(cx - rad * 0.28, cy - rad * 0.34, rad * 0.16, rad * 0.26, -0.5, 0, 6.2832);
      ctx.fill();
    }
    ctx.restore();
  };

  Renderer.prototype.drawGhost = function (game) {
    var ctx = this.ctx;
    var aim = game.aim;
    var p = this.worldToScreen(aim.wx, aim.wy);
    var mat = C.MATERIALS[game.selected] || C.MATERIALS.wood;
    var ok = game.placementValid && game.canAfford;
    var ppm = this.ppm;

    // Height guide to the ground.
    var gy = this.originY;
    ctx.save();
    ctx.strokeStyle = ok ? 'rgba(126,238,196,0.35)' : 'rgba(255,120,120,0.5)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = -this.time * 16;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, gy);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ok ? 'rgba(126,238,196,0.8)' : 'rgba(255,140,140,0.9)';
    ctx.beginPath();
    ctx.arc(p.x, gy, 2.5, 0, 6.2832);
    ctx.fill();

    // Ghost block.
    ctx.globalAlpha = 0.55;
    ctx.translate(p.x, p.y);
    ctx.rotate(-aim.angle);
    ctx.scale(ppm, ppm);
    ctx.fillStyle = ok ? hexAlpha(mat.color, 0.55) : 'rgba(255,90,90,0.35)';
    rr(ctx, -aim.w / 2, -aim.h / 2, aim.w, aim.h, 0.065);
    ctx.fill();
    ctx.strokeStyle = ok ? '#93ffd0' : '#ff6b6b';
    ctx.lineWidth = 1.6 / ppm;
    ctx.stroke();
    // Corner brackets.
    ctx.restore();

    // Height + angle chip.
    var label = aim.wy.toFixed(2) + ' m';
    var deg = Math.round((((aim.angle * 180) / Math.PI) % 360 + 360) % 360);
    if (deg > 180) deg -= 360;
    var text = label + '   ' + (deg === 0 ? '0°' : deg + '°');
    ctx.save();
    ctx.font = '700 11px ' + UI_FONT;
    var tw = ctx.measureText(text).width + 20;
    var lx = clamp(p.x - tw / 2, 8, this.W - tw - 8);
    var ly = p.y - 34;
    ctx.fillStyle = 'rgba(9,14,22,0.82)';
    rr(ctx, lx, ly, tw, 22, 6);
    ctx.fill();
    ctx.strokeStyle = ok ? 'rgba(126,238,196,0.45)' : 'rgba(255,107,107,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = ok ? '#c8ffe6' : '#ffc0c0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, lx + tw / 2, ly + 11.5);
    ctx.restore();
  };

  /* ------------------------------------------------------------ particles */
  Renderer.prototype.drawParticles = function (list) {
    var ctx = this.ctx;
    var ppm = this.ppm;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var s = this.worldToScreen(p.x, p.y);
      var a = clamp(p.life / p.maxLife, 0, 1);
      if (p.type === 'spark') {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = a;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(1, p.size * ppm), 0, 6.2832);
        ctx.fill();
        ctx.restore();
      } else if (p.type === 'shard' || p.type === 'confetti') {
        ctx.save();
        ctx.globalAlpha = a;
        ctx.translate(s.x, s.y);
        ctx.rotate(p.rot);
        if (p.type === 'confetti') {
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * ppm, -p.size * ppm * 0.45, p.size * ppm * 2, p.size * ppm * 0.9);
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(-p.size * ppm, -p.size * ppm * 0.5);
          ctx.lineTo(p.size * ppm * 0.8, -p.size * ppm * 0.3);
          ctx.lineTo(p.size * ppm * 0.5, p.size * ppm * 0.7);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (p.type === 'smoke') {
        ctx.save();
        ctx.globalAlpha = a * 0.65;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, p.size * ppm, 0, 6.2832);
        ctx.fill();
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = a * 0.7;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(s.x, s.y, Math.max(1, p.size * ppm), 0, 6.2832);
        ctx.fill();
        ctx.restore();
      }
    }
  };

  /* ------------------------------------------------------------------ HUD */
  Renderer.prototype.drawHUD = function (game) {
    var ctx = this.ctx;
    var W = this.W;
    var sc = clamp(W / 1280, 0.72, 1.12);

    // Logo.
    ctx.save();
    var lx = 22 * sc;
    var ly = 18 * sc;
    ctx.fillStyle = 'rgba(12,16,25,0.62)';
    rr(ctx, lx - 8, ly - 6, 242 * sc, 54 * sc, 10 * sc);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,200,94,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Anvil/diamond mark.
    var mx = lx + 14 * sc;
    var my = ly + 21 * sc;
    ctx.fillStyle = '#f4c85e';
    ctx.beginPath();
    ctx.moveTo(mx, my - 11 * sc);
    ctx.lineTo(mx + 9 * sc, my);
    ctx.lineTo(mx, my + 11 * sc);
    ctx.lineTo(mx - 9 * sc, my);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(17,20,26,0.85)';
    ctx.beginPath();
    ctx.moveTo(mx, my - 4 * sc);
    ctx.lineTo(mx + 3 * sc, my);
    ctx.lineTo(mx, my + 4 * sc);
    ctx.lineTo(mx - 3 * sc, my);
    ctx.closePath();
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f6e6c2';
    ctx.font = '800 ' + (16 * sc) + 'px ' + DISPLAY_FONT;
    spacing(ctx, (1.6 * sc) + 'px');
    ctx.fillText('GRAVITY FORGE', mx + 17 * sc, ly + 15 * sc);
    spacing(ctx, '0px');
    ctx.fillStyle = 'rgba(244,200,94,0.65)';
    ctx.font = '600 ' + (8.5 * sc) + 'px ' + UI_FONT;
    spacing(ctx, (1.8 * sc) + 'px');
    ctx.fillText('PHYSICS SANDBOX', mx + 17.5 * sc, ly + 32 * sc);
    spacing(ctx, '0px');
    ctx.restore();

    // Stat cards.
    var cards = [
      { label: 'SCORE', value: String(Math.round(game.score)), color: '#f6d480' },
      { label: 'HEIGHT', value: game.height.toFixed(2) + ' m', color: '#a8f4d4' },
      { label: 'BUDGET', value: String(Math.ceil(game.budget)), color: '#ffd6a1' }
    ];
    var cw = 126 * sc;
    var ch = 56 * sc;
    var gap = 9 * sc;
    var total = cards.length * cw + (cards.length - 1) * gap;
    var startX = W - 20 * sc - total;
    startX = Math.max(startX, 280 * sc);
    var cy = 18 * sc;
    for (var i = 0; i < cards.length; i++) {
      var x = startX + i * (cw + gap);
      ctx.save();
      ctx.fillStyle = 'rgba(12,16,25,0.66)';
      rr(ctx, x, cy, cw, ch, 9 * sc);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();
      if (i === 2) {
        ctx.fillStyle = 'rgba(244,200,94,0.9)';
        ctx.fillRect(x, cy + ch - 2, cw, 2);
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'rgba(220,226,238,0.5)';
      ctx.font = '700 ' + (8.5 * sc) + 'px ' + UI_FONT;
      spacing(ctx, (1.5 * sc) + 'px');
      ctx.fillText(cards[i].label, x + 12 * sc, cy + 19 * sc);
      spacing(ctx, '0px');
      ctx.fillStyle = cards[i].color;
      ctx.font = '700 ' + (20 * sc) + 'px ' + UI_FONT;
      ctx.fillText(cards[i].value, x + 12 * sc, cy + 43 * sc);
      ctx.restore();
    }

    // Pause indicator.
    if (game.state === 'paused') {
      ctx.save();
      ctx.fillStyle = 'rgba(244,200,94,0.75)';
      ctx.font = '700 ' + (10 * sc) + 'px ' + UI_FONT;
      ctx.textAlign = 'left';
      ctx.fillText('PAUSED', 22 * sc, 94 * sc);
      ctx.restore();
    }
  };

  Renderer.prototype.drawMaterialBar = function (game) {
    var ctx = this.ctx;
    var W = this.W;
    var sc = clamp(W / 1280, 0.7, 1.12);
    var keys = C.MATERIAL_ORDER;
    var cardH = 70 * sc;
    var pad = 8 * sc;
    var gaps = 6 * sc;
    var available = W - 32 * sc;
    var cardW = Math.min(124 * sc, available / 7 - gaps);
    var totalW = keys.length * cardW + (keys.length - 1) * gaps + pad * 2;
    var x0 = (W - totalW) / 2;
    var y0 = this.H - cardH - 18 * sc - pad * 2;

    ctx.save();
    ctx.fillStyle = 'rgba(10,14,22,0.72)';
    rr(ctx, x0, y0, totalW, cardH + pad * 2, 12 * sc);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.stroke();

    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var mat = C.MATERIALS[key];
      var selected = game.selected === key;
      var affordable = game.budget >= mat.cost;
      var x = x0 + pad + i * (cardW + gaps);
      var y = y0 + pad + (selected ? -4 * sc : 0);
      var w = cardW;
      var h = cardH + (selected ? 4 * sc : 0);

      ctx.save();
      if (selected) {
        ctx.shadowColor = 'rgba(244,200,94,0.36)';
        ctx.shadowBlur = 18;
      }
      ctx.fillStyle = selected ? 'rgba(46,40,27,0.96)' : 'rgba(21,26,36,0.92)';
      rr(ctx, x, y, w, h, 8 * sc);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = selected ? '#f4c85e' : 'rgba(255,255,255,0.09)';
      ctx.lineWidth = selected ? 1.6 : 1;
      ctx.stroke();

      // Material swatch.
      var sw = 9 * sc;
      ctx.fillStyle = affordable ? mat.color : 'rgba(120,120,120,0.5)';
      rr(ctx, x + 8 * sc, y + 9 * sc, sw, sw, 2.5 * sc);
      ctx.fill();

      // Hotkey.
      ctx.fillStyle = selected ? '#f4c85e' : 'rgba(200,208,220,0.4)';
      ctx.font = '700 ' + (7.5 * sc) + 'px ' + UI_FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(mat.hotkey), x + w - 8 * sc, y + 13.5 * sc);

      ctx.textAlign = 'left';
      ctx.fillStyle = affordable ? (selected ? '#fff4d8' : '#dfe6f2') : 'rgba(190,195,205,0.42)';
      ctx.font = '700 ' + (12 * sc) + 'px ' + UI_FONT;
      ctx.fillText(mat.name, x + 9 * sc, y + 33 * sc);

      ctx.textAlign = 'right';
      ctx.fillStyle = affordable ? 'rgba(244,200,94,0.9)' : 'rgba(255,110,100,0.75)';
      ctx.font = '700 ' + (10 * sc) + 'px ' + UI_FONT;
      ctx.fillText((affordable ? '' : '✕ ') + mat.cost, x + w - 9 * sc, y + 33 * sc);

      var tags = { wood: 'LIGHT', stone: 'HEAVY', metal: 'ANCHOR', glass: 'FRAGILE', balloon: 'LIFT', tnt: 'BOOM', bouncy: 'BOING' };
      ctx.textAlign = 'left';
      ctx.fillStyle = selected ? 'rgba(244,200,94,0.48)' : 'rgba(190,200,214,0.28)';
      ctx.font = '700 ' + (7.5 * sc) + 'px ' + UI_FONT;
      spacing(ctx, '1px');
      ctx.fillText(tags[key] || '', x + 9 * sc, y + 53 * sc);
      spacing(ctx, '0px');
      ctx.restore();

      this.hits.materials.push({ key: key, x: x, y: y, w: w, h: h });
    }
    ctx.restore();
  };

  Renderer.prototype.drawHoldMeter = function (game) {
    if (game.hold <= 0.001 || game.state === 'won') return;
    var ctx = this.ctx;
    var sc = clamp(this.W / 1280, 0.75, 1.1);
    var barW = 320 * sc;
    var x = (this.W - barW) / 2;
    var goalY = this.worldToScreen(0, C.GOAL_HEIGHT).y;
    var y = clamp(goalY + 22, 100, this.H - 180);
    var pct = clamp(game.hold / C.HOLD_TIME, 0, 1);

    ctx.save();
    ctx.fillStyle = 'rgba(12,15,23,0.86)';
    rr(ctx, x, y, barW, 48 * sc, 10 * sc);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,200,94,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#f6d480';
    ctx.font = '700 ' + (10 * sc) + 'px ' + UI_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    spacing(ctx, '1.4px');
    ctx.fillText('HOLDING THE GOLDEN LINE', x + 13 * sc, y + 14 * sc);
    spacing(ctx, '0px');
    ctx.fillStyle = 'rgba(255,244,214,0.9)';
    ctx.font = '700 ' + (11 * sc) + 'px ' + UI_FONT;
    ctx.textAlign = 'right';
    ctx.fillText(game.hold.toFixed(2) + ' / 3.00 s', x + barW - 13 * sc, y + 14 * sc);

    var trackX = x + 13 * sc;
    var trackY = y + 26 * sc;
    var trackW = barW - 26 * sc;
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    rr(ctx, trackX, trackY, trackW, 10 * sc, 5 * sc);
    ctx.fill();
    var g = ctx.createLinearGradient(trackX, 0, trackX + trackW, 0);
    g.addColorStop(0, '#ffb84d');
    g.addColorStop(1, '#fff4bd');
    ctx.fillStyle = g;
    rr(ctx, trackX, trackY, Math.max(6 * sc, trackW * pct), 10 * sc, 5 * sc);
    ctx.fill();
    ctx.restore();
  };

  Renderer.prototype.drawHints = function (game) {
    var ctx = this.ctx;
    var sc = clamp(this.W / 1280, 0.72, 1.12);
    if (this.W < 760) return;
    ctx.save();
    ctx.fillStyle = 'rgba(224,230,240,0.38)';
    ctx.font = '600 ' + (9.5 * sc) + 'px ' + UI_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('HOLD & DRAG to rotate  ·  CLICK to place  ·  RIGHT-CLICK delete', 22 * sc, this.H - 14 * sc);
    ctx.textAlign = 'right';
    ctx.fillText('R rotate  ·  SPACE pause  ·  C clear', this.W - 22 * sc, this.H - 14 * sc);
    ctx.restore();
  };

  /* --------------------------------------------------------------- screens */
  Renderer.prototype.dim = function (alpha) {
    var ctx = this.ctx;
    var g = ctx.createRadialGradient(this.W / 2, this.H * 0.45, this.H * 0.2, this.W / 2, this.H * 0.45, this.H * 0.9);
    g.addColorStop(0, 'rgba(4,7,13,' + alpha * 0.62 + ')');
    g.addColorStop(1, 'rgba(3,5,10,' + alpha + ')');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);
  };

  Renderer.prototype.drawTitle = function () {
    var ctx = this.ctx;
    var W = this.W;
    var H = this.H;
    var sc = clamp(W / 1400, 0.62, 1.08);
    this.dim(0.58);

    var cx = W / 2;
    var top = H * 0.13;

    // Soft plate keeps the lettering clean when the showcase tower sits behind it.
    ctx.save();
    ctx.translate(cx, top + 128 * sc);
    ctx.scale(1, 0.6);
    var plate = ctx.createRadialGradient(0, 0, 24, 0, 0, 600 * sc);
    plate.addColorStop(0, 'rgba(4,7,13,0.72)');
    plate.addColorStop(0.62, 'rgba(4,7,13,0.42)');
    plate.addColorStop(1, 'rgba(4,7,13,0)');
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.arc(0, 0, 600 * sc, 0, 6.2832);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Eyebrow.
    ctx.fillStyle = 'rgba(244,200,94,0.85)';
    ctx.font = '700 ' + (10.5 * sc) + 'px ' + UI_FONT;
    spacing(ctx, (4 * sc) + 'px');
    ctx.fillText('A PHYSICS SANDBOX OF BALANCE & RUIN', cx, top);
    spacing(ctx, '0px');

    // Title.
    var titleSize = Math.min(96 * sc, W / 9.6);
    ctx.font = '800 ' + titleSize + 'px ' + DISPLAY_FONT;
    var tw = ctx.measureText('GRAVITY FORGE').width;
    var grad = ctx.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0);
    grad.addColorStop(0, '#f0cf8a');
    grad.addColorStop(0.28, '#fff7dd');
    grad.addColorStop(0.52, '#e2b359');
    grad.addColorStop(0.7, '#fff3c6');
    grad.addColorStop(1, '#d5a04a');
    ctx.shadowColor = 'rgba(255,170,60,0.35)';
    ctx.shadowBlur = 38 * sc;
    ctx.fillStyle = grad;
    ctx.fillText('GRAVITY FORGE', cx, top + titleSize * 0.78);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(30,18,10,0.6)';
    ctx.lineWidth = 1.2;
    ctx.strokeText('GRAVITY FORGE', cx, top + titleSize * 0.78);

    // Divider.
    var divY = top + titleSize * 1.28;
    ctx.strokeStyle = 'rgba(244,200,94,0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 128 * sc, divY);
    ctx.lineTo(cx - 16 * sc, divY);
    ctx.moveTo(cx + 16 * sc, divY);
    ctx.lineTo(cx + 128 * sc, divY);
    ctx.stroke();
    ctx.fillStyle = '#f4c85e';
    ctx.beginPath();
    ctx.moveTo(cx, divY - 5 * sc);
    ctx.lineTo(cx + 5 * sc, divY);
    ctx.lineTo(cx, divY + 5 * sc);
    ctx.lineTo(cx - 5 * sc, divY);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = 'rgba(234,230,220,0.8)';
    ctx.font = '400 ' + (15 * sc) + 'px ' + UI_FONT;
    var tagline = 'Seven materials. One golden line at 11.6 metres. Hold it for three seconds.';
    ctx.fillText(tagline, cx, divY + 26 * sc);
    ctx.fillStyle = 'rgba(234,230,220,0.44)';
    ctx.font = '400 ' + (11.5 * sc) + 'px ' + UI_FONT;
    ctx.fillText('Wood, stone, metal, glass, balloons, TNT and bouncy blocks — each has its own temper.', cx, divY + 47 * sc);

    // Start button.
    var bw = 250 * sc;
    var bh = 50 * sc;
    var bx = cx - bw / 2;
    var by = divY + 68 * sc;
    var pulse = 0.5 + 0.5 * Math.sin(this.time * 2.1);
    ctx.save();
    ctx.shadowColor = 'rgba(244,200,94,' + (0.22 + pulse * 0.2) + ')';
    ctx.shadowBlur = 26 * sc;
    var bg = ctx.createLinearGradient(bx, by, bx, by + bh);
    bg.addColorStop(0, '#f8df9d');
    bg.addColorStop(0.5, '#e7b95d');
    bg.addColorStop(1, '#c99338');
    ctx.fillStyle = bg;
    rr(ctx, bx, by, bw, bh, 8 * sc);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,250,225,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#2a1c0d';
    ctx.font = '800 ' + (13 * sc) + 'px ' + UI_FONT;
    spacing(ctx, (2 * sc) + 'px');
    ctx.fillText('BEGIN FORGING', cx, by + bh / 2 + 1);
    spacing(ctx, '0px');
    ctx.restore();
    this.hits.start = { x: bx, y: by, w: bw, h: bh };

    ctx.fillStyle = 'rgba(235,230,220,0.35)';
    ctx.font = '400 ' + (9.5 * sc) + 'px ' + UI_FONT;
    ctx.fillText('or click anywhere to start', cx, by + bh + 18 * sc);

    ctx.restore();

    // Material legend.
    this.drawTitleLegend(sc, divY + 156 * sc);

    // Footer controls.
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(230,226,216,0.42)';
    ctx.font = '600 ' + (10 * sc) + 'px ' + UI_FONT;
    spacing(ctx, '0.8px');
    ctx.fillText('MOUSE PLACE  ·  DRAG TO ROTATE  ·  1–7 SELECT  ·  R ROTATE  ·  RIGHT-CLICK DELETE  ·  SPACE PAUSE  ·  C CLEAR', cx, H - 22 * sc);
    ctx.restore();
  };

  Renderer.prototype.drawTitleLegend = function (sc, y) {
    var ctx = this.ctx;
    var W = this.W;
    var keys = C.MATERIAL_ORDER;
    var cols = 4;
    var rows = Math.ceil(keys.length / cols);
    var gap = 8 * sc;
    var w = Math.min(220 * sc, (W - 64 * sc - gap * 3) / 4);
    var h = 42 * sc;
    var totalW = cols * w + (cols - 1) * gap;
    var x0 = (W - totalW) / 2;
    var maxY = this.H - 60 * sc;
    y = Math.min(y, maxY - rows * (h + gap));

    for (var i = 0; i < keys.length; i++) {
      var mat = C.MATERIALS[keys[i]];
      var col = i % cols;
      var row = Math.floor(i / cols);
      var x = x0 + col * (w + gap);
      var yy = y + row * (h + gap);
      ctx.save();
      ctx.fillStyle = 'rgba(14,18,27,0.72)';
      rr(ctx, x, yy, w, h, 7 * sc);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = mat.color;
      rr(ctx, x + 9 * sc, yy + 11 * sc, 9 * sc, 9 * sc, 2 * sc);
      ctx.fill();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e9e4d8';
      ctx.font = '700 ' + (10.5 * sc) + 'px ' + UI_FONT;
      ctx.fillText(mat.name, x + 24 * sc, yy + 16 * sc);
      ctx.fillStyle = 'rgba(210,215,225,0.42)';
      ctx.font = '400 ' + (8.5 * sc) + 'px ' + UI_FONT;
      ctx.fillText(mat.blurb, x + 24 * sc, yy + 29 * sc);
      ctx.restore();
    }
  };

  Renderer.prototype.button = function (label, cx, cy, w, h, sc, primary) {
    var ctx = this.ctx;
    var x = cx - w / 2;
    var y = cy - h / 2;
    ctx.save();
    if (primary) {
      ctx.shadowColor = 'rgba(244,200,94,0.25)';
      ctx.shadowBlur = 20;
      var g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, '#f8df9d');
      g.addColorStop(0.55, '#e7b95d');
      g.addColorStop(1, '#c99338');
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = 'rgba(30,34,44,0.9)';
    }
    rr(ctx, x, y, w, h, 7 * sc);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = primary ? 'rgba(255,250,225,0.7)' : 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = primary ? '#2a1c0d' : 'rgba(230,234,242,0.85)';
    ctx.font = '800 ' + (11.5 * sc) + 'px ' + UI_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    spacing(ctx, (1.6 * sc) + 'px');
    ctx.fillText(label, cx, cy + 1);
    spacing(ctx, '0px');
    ctx.restore();
    return { x: x, y: y, w: w, h: h };
  };

  Renderer.prototype.drawPause = function (game) {
    var ctx = this.ctx;
    var W = this.W;
    var H = this.H;
    var sc = clamp(W / 1280, 0.7, 1.1);
    this.dim(0.55);
    var pw = 380 * sc;
    var ph = 232 * sc;
    var px = (W - pw) / 2;
    var py = (H - ph) / 2;
    ctx.save();
    ctx.fillStyle = 'rgba(13,17,26,0.94)';
    rr(ctx, px, py, pw, ph, 14 * sc);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244,200,94,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f6d480';
    ctx.font = '800 ' + (13 * sc) + 'px ' + UI_FONT;
    spacing(ctx, '4px');
    ctx.fillText('THE FORGE IS COOLING', W / 2, py + 46 * sc);
    spacing(ctx, '0px');
    ctx.fillStyle = '#ece7dc';
    ctx.font = '700 ' + (34 * sc) + 'px ' + DISPLAY_FONT;
    ctx.fillText('PAUSED', W / 2, py + 88 * sc);
    ctx.fillStyle = 'rgba(220,225,235,0.45)';
    ctx.font = '400 ' + (10.5 * sc) + 'px ' + UI_FONT;
    ctx.fillText('Space resumes · R rotates the ghost · C clears your build', W / 2, py + 113 * sc);
    this.hits.resume = this.button('CONTINUE', W / 2, py + 154 * sc, 190 * sc, 38 * sc, sc, true);
    this.hits.restart = this.button('RESTART', W / 2, py + 198 * sc, 150 * sc, 32 * sc, sc, false);
    ctx.restore();
  };

  Renderer.prototype.confettiStats = function (game) {
    var stats = [
      { label: 'SCORE', value: String(Math.round(game.score)) },
      { label: 'PEAK HEIGHT', value: game.peak.toFixed(2) + ' m' },
      { label: 'BLOCKS', value: String(game.blocksPlaced) }
    ];
    return stats;
  };

  Renderer.prototype.drawWin = function (game) {
    var ctx = this.ctx;
    var W = this.W;
    var H = this.H;
    var sc = clamp(W / 1280, 0.68, 1.1);
    this.dim(0.34);

    var bw = Math.min(620 * sc, W - 50);
    var bh = 250 * sc;
    var bx = (W - bw) / 2;
    var panelY = Math.max(H - bh - 34 * sc, 118 * sc);

    ctx.save();

    // Gold rule above the panel.
    var glow = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    glow.addColorStop(0, 'rgba(244,200,94,0)');
    glow.addColorStop(0.5, 'rgba(244,200,94,0.65)');
    glow.addColorStop(1, 'rgba(244,200,94,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(bx + 20, panelY - 10 * sc, bw - 40, 1.5);

    var panelBg = ctx.createLinearGradient(0, panelY, 0, panelY + bh);
    panelBg.addColorStop(0, 'rgba(20,18,18,0.96)');
    panelBg.addColorStop(0.5, 'rgba(13,13,17,0.94)');
    panelBg.addColorStop(1, 'rgba(9,10,14,0.92)');
    ctx.fillStyle = panelBg;
    ctx.shadowColor = 'rgba(244,200,94,0.28)';
    ctx.shadowBlur = 34;
    rr(ctx, bx, panelY, bw, bh, 14 * sc);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(244,200,94,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#f4c85e';
    ctx.font = '800 ' + (10 * sc) + 'px ' + UI_FONT;
    spacing(ctx, (3.4 * sc) + 'px');
    ctx.fillText('!! THE GOLDEN LINE IS HELD !!', W / 2, panelY + 26 * sc);
    spacing(ctx, '0px');

    var titleGrad = ctx.createLinearGradient(W / 2 - 200, 0, W / 2 + 200, 0);
    titleGrad.addColorStop(0, '#f0cf8a');
    titleGrad.addColorStop(0.5, '#fff8de');
    titleGrad.addColorStop(1, '#d9a84e');
    ctx.fillStyle = titleGrad;
    ctx.font = '800 ' + (44 * sc) + 'px ' + DISPLAY_FONT;
    ctx.fillText('SUMMIT FORGED', W / 2, panelY + 72 * sc);

    ctx.fillStyle = 'rgba(232,228,218,0.62)';
    ctx.font = '400 ' + (11 * sc) + 'px ' + UI_FONT;
    ctx.fillText('Your tower held 11.6 m for three full seconds.', W / 2, panelY + 94 * sc);

    var stats = this.confettiStats(game);
    var colW = (bw - 60 * sc) / 3;
    for (var i = 0; i < stats.length; i++) {
      var cxx = bx + 30 * sc + colW * i + colW / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      rr(ctx, cxx - colW / 2 + 6 * sc, panelY + 112 * sc, colW - 12 * sc, 54 * sc, 7 * sc);
      ctx.fill();
      ctx.fillStyle = 'rgba(220,226,238,0.45)';
      ctx.font = '700 ' + (8 * sc) + 'px ' + UI_FONT;
      spacing(ctx, '1.3px');
      ctx.fillText(stats[i].label, cxx, panelY + 130 * sc);
      spacing(ctx, '0px');
      ctx.fillStyle = i === 0 ? '#f6d480' : '#a8f4d4';
      ctx.font = '700 ' + (19 * sc) + 'px ' + UI_FONT;
      ctx.fillText(stats[i].value, cxx, panelY + 153 * sc);
    }

    ctx.fillStyle = 'rgba(244,200,94,0.82)';
    ctx.font = '700 ' + (9.5 * sc) + 'px ' + UI_FONT;
    ctx.fillText('+500 HOLD BONUS INCLUDED', W / 2, panelY + 188 * sc);

    this.hits.restart = this.button('FORGE AGAIN', W / 2, panelY + 220 * sc, 200 * sc, 36 * sc, sc, true);
    ctx.restore();

    // Celebration confetti glow.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var g2 = ctx.createRadialGradient(W / 2, panelY + 40, 10, W / 2, panelY + 40, 340 * sc);
    g2.addColorStop(0, 'rgba(255,210,120,0.10)');
    g2.addColorStop(1, 'rgba(255,210,120,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  };

  Renderer.prototype.drawLose = function (game) {
    var ctx = this.ctx;
    var W = this.W;
    var H = this.H;
    var sc = clamp(W / 1280, 0.68, 1.1);
    this.dim(0.6);
    var bw = Math.min(520 * sc, W - 50);
    var bh = 280 * sc;
    var bx = (W - bw) / 2;
    var by = (H - bh) / 2 - 10 * sc;

    ctx.save();
    ctx.fillStyle = 'rgba(16,13,15,0.94)';
    rr(ctx, bx, by, bw, bh, 14 * sc);
    ctx.fill();
    ctx.strokeStyle = 'rgba(210,100,86,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(230,130,110,0.9)';
    ctx.font = '800 ' + (10 * sc) + 'px ' + UI_FONT;
    spacing(ctx, '3.4px');
    ctx.fillText('STRUCTURAL FAILURE', W / 2, by + 34 * sc);
    spacing(ctx, '0px');

    ctx.fillStyle = '#efdfc8';
    ctx.font = '800 ' + (42 * sc) + 'px ' + DISPLAY_FONT;
    ctx.fillText('THE FORGE FELL', W / 2, by + 80 * sc);

    ctx.fillStyle = 'rgba(232,224,212,0.55)';
    ctx.font = '400 ' + (11 * sc) + 'px ' + UI_FONT;
    ctx.fillText('The tower came down. Rebuild with a wider base, or try a new material.', W / 2, by + 105 * sc);

    var stats = this.confettiStats(game);
    var colW = (bw - 50 * sc) / 3;
    for (var i = 0; i < stats.length; i++) {
      var cxx = bx + 25 * sc + colW * i + colW / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      rr(ctx, cxx - colW / 2 + 5 * sc, by + 124 * sc, colW - 10 * sc, 54 * sc, 7 * sc);
      ctx.fill();
      ctx.fillStyle = 'rgba(220,226,238,0.4)';
      ctx.font = '700 ' + (8 * sc) + 'px ' + UI_FONT;
      spacing(ctx, '1.3px');
      ctx.fillText(stats[i].label, cxx, by + 142 * sc);
      spacing(ctx, '0px');
      ctx.fillStyle = i === 0 ? '#f6d480' : 'rgba(235,235,240,0.8)';
      ctx.font = '700 ' + (18 * sc) + 'px ' + UI_FONT;
      ctx.fillText(stats[i].value, cxx, by + 164 * sc);
    }

    ctx.fillStyle = 'rgba(232,224,212,0.38)';
    ctx.font = '400 ' + (9.5 * sc) + 'px ' + UI_FONT;
    ctx.fillText('Tip: heavy stone and metal at the base keep slender towers honest.', W / 2, by + 198 * sc);

    this.hits.restart = this.button('TRY AGAIN', W / 2, by + 236 * sc, 190 * sc, 38 * sc, sc, true);
    ctx.restore();
  };

  function hexAlpha(hex, a) {
    if (!hex) return 'rgba(255,255,255,' + a + ')';
    if (hex[0] !== '#') return hex;
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  GF.Renderer = Renderer;
})();
