/* Gravity Forge — game state, fixed-step loop and screen orchestration. */
(function () {
  'use strict';
  var GF = (window.GF = window.GF || {});
  var C = GF.CONFIG;

  function snap(v, step) { return Math.round(v / step) * step; }

  function Game() {
    this.canvas = document.getElementById('game');
    this.world = new GF.World();
    this.renderer = new GF.Renderer(this.canvas);
    this.state = 'title';
    this.selected = 'wood';
    this.rotation = 0;
    this.budget = C.START_BUDGET;
    this.score = 0;
    this.peak = 0;
    this.height = 0;
    this.hold = 0;
    this.blocksPlaced = 0;
    this.bonus = 0;
    this.aim = {
      visible: false,
      wx: 0,
      wy: 2,
      angle: 0,
      w: C.BLOCK.w,
      h: C.BLOCK.h
    };
    this.placementValid = false;
    this.canAfford = true;
    this.mouse = { x: window.innerWidth / 2, y: window.innerHeight * 0.4 };
    this.acc = 0;
    this.last = performance.now();
    this.freeze = false;
    this.scriptedAim = false;
    this.shot = '';
    this.winTime = 0;

    this.input = new GF.Input(this, this.canvas);
    if (GF.Shots) GF.Shots.applyIfRequested(this);

    var self = this;
    window.addEventListener('resize', function () { self.renderer.resize(); });
    this.frame = this.frame.bind(this);
    requestAnimationFrame(this.frame);
  }

  Game.prototype.resetProgress = function () {
    this.budget = C.START_BUDGET;
    this.score = 0;
    this.peak = 0;
    this.height = 0;
    this.hold = 0;
    this.blocksPlaced = 0;
    this.bonus = 0;
    this.rotation = 0;
    this.selected = 'wood';
    this.acc = 0;
    this.aim.visible = false;
  };

  Game.prototype.startRun = function () {
    this.state = 'playing';
    this.freeze = false;
    this.scriptedAim = false;
    this.world.reset();
    this.resetProgress();
    this.last = performance.now();
    this.updateAim();
  };

  Game.prototype.restart = function () {
    this.startRun();
  };

  Game.prototype.togglePause = function () {
    if (this.state === 'playing') {
      this.state = 'paused';
    } else if (this.state === 'paused') {
      this.state = 'playing';
      this.last = performance.now();
      this.acc = 0;
    }
  };

  Game.prototype.selectMaterial = function (key) {
    if (!C.MATERIALS[key]) return;
    this.selected = key;
    this.updateAim();
  };

  Game.prototype.clearBuild = function () {
    if (this.state !== 'playing') return;
    this.world.clear();
    this.world.burstDust(0, 0.4, 20, '#d8c8ac');
    this.budget = C.START_BUDGET;
    this.score = 0;
    this.peak = 0;
    this.height = 0;
    this.hold = 0;
    this.blocksPlaced = 0;
    this.bonus = 0;
    this.acc = 0;
    this.updateAim();
  };

  Game.prototype.updateAim = function () {
    if (this.scriptedAim) return;
    this.mouse = this.input ? this.input.mouse : this.mouse;
    var w = this.renderer.screenToWorld(this.mouse.x, this.mouse.y);
    var wx = snap(w.x, 0.05);
    var wy = snap(w.y, 0.05);
    wx = GF.Physics.clamp(wx, -C.WORLD.placeHalfWidth, C.WORLD.placeHalfWidth);
    wy = GF.Physics.clamp(wy, 0.22, 18);
    this.aim.wx = wx;
    this.aim.wy = wy;
    this.aim.angle = this.rotation;
    this.aim.w = C.BLOCK.w;
    this.aim.h = C.BLOCK.h;

    var hits = this.renderer.hits.materials || [];
    var barTop = hits.length ? hits[0].y - 12 : this.renderer.H;
    var overUI = this.mouse.y < 88 || this.mouse.y > barTop;
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (this.mouse.x >= h.x && this.mouse.x <= h.x + h.w && this.mouse.y >= h.y && this.mouse.y <= h.y + h.h) overUI = true;
    }

    this.aim.visible = this.state === 'playing' && !overUI;
    this.placementValid = this.world.canPlace(this.selected, wx, wy, this.rotation);
    this.canAfford = this.budget >= C.MATERIALS[this.selected].cost;
  };

  Game.prototype.tryPlace = function () {
    if (this.state !== 'playing' || this.freeze) return;
    var key = this.selected;
    var mat = C.MATERIALS[key];
    if (!mat || mat.cost > this.budget) return;
    if (!this.aim.visible) return;
    var x = this.aim.wx;
    var y = this.aim.wy;
    if (!this.world.canPlace(key, x, y, this.rotation)) {
      this.world.shake = Math.max(this.world.shake, 1.6);
      return;
    }
    var body = this.world.place(key, x, y, this.rotation);
    if (!body) return;
    this.budget -= mat.cost;
    this.blocksPlaced++;
    this.updateAim();
  };

  Game.prototype.deleteBlockAt = function (sx, sy) {
    if (this.state !== 'playing' || this.freeze) return;
    var w = this.renderer.screenToWorld(sx, sy);
    var body = this.world.bodyAt(w.x, w.y);
    if (!body) return;
    var refund = Math.floor((body.cost || 0) * C.DELETE_REFUND);
    this.budget = Math.min(C.START_BUDGET, this.budget + refund);
    this.world.wakeNear(body.pos.x, body.pos.y, 2.6);
    this.world.burstDust(body.pos.x, body.pos.y, 8, '#cdbfa9');
    this.world.removeBody(body);
    this.hold = 0;
    this.updateAim();
  };

  Game.prototype.spawnConfetti = function () {
    var colors = ['#f4c85e', '#ffe9a8', '#fff6da', '#8ef0c6', '#ff9bb4', '#9edfff'];
    for (var i = 0; i < 110; i++) {
      this.world.particles.push({
        type: 'confetti',
        x: (Math.random() - 0.5) * 14,
        y: 11.5 + Math.random() * 5,
        vx: (Math.random() - 0.5) * 4,
        vy: Math.random() * 1.5,
        size: 0.05 + Math.random() * 0.08,
        color: colors[(Math.random() * colors.length) | 0],
        life: 3 + Math.random() * 3,
        maxLife: 6,
        gravity: 2.4,
        rot: Math.random() * 6.28,
        vr: (Math.random() - 0.5) * 10
      });
    }
  };

  Game.prototype.win = function () {
    if (this.state !== 'playing') return;
    this.state = 'won';
    this.hold = C.HOLD_TIME;
    this.bonus = C.WIN_BONUS;
    this.score += C.WIN_BONUS;
    this.winTime = 0;
    this.world.shake = Math.max(this.world.shake, 7);
    this.world.flash = Math.max(this.world.flash, 0.45);
    this.spawnConfetti();
  };

  Game.prototype.lose = function () {
    if (this.state !== 'playing') return;
    this.state = 'lost';
    this.world.shake = Math.max(this.world.shake, 6);
  };

  Game.prototype.simulate = function (dt) {
    this.world.update(dt);
    var m = this.world.metrics();
    this.height = m.top;
    if (m.structuralTop > this.peak) {
      this.score += Math.round((m.structuralTop - this.peak) * C.SCORE_PER_METER);
      this.peak = m.structuralTop;
    }
    if (m.atGoal) {
      this.hold += dt;
      if (this.hold >= C.HOLD_TIME) this.win();
    } else {
      this.hold = 0;
    }
    if (this.state === 'playing' && this.world.collapsed) this.lose();
  };

  Game.prototype.simulateEffects = function (dt) {
    var list = this.world.particles;
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.life -= dt;
      if (p.life <= 0) {
        list.splice(i, 1);
        continue;
      }
      p.vy -= (p.gravity || 0) * dt;
      p.vx *= 1 - 0.7 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    }
  };

  Game.prototype.update = function (dt) {
    this.updateAim();
    if (this.state === 'playing' && !this.freeze) {
      this.acc += dt;
      var fixed = C.PHYSICS.fixedDt;
      var steps = 0;
      while (this.acc >= fixed && steps < C.PHYSICS.maxStepsPerFrame) {
        this.simulate(fixed);
        this.acc -= fixed;
        steps++;
        if (this.state !== 'playing') break;
      }
      if (steps >= C.PHYSICS.maxStepsPerFrame) this.acc = 0;
    } else if (this.state === 'won' || this.state === 'lost') {
      this.simulateEffects(dt);
    }
    if (this.state === 'won') this.winTime += dt;
  };

  Game.prototype.frame = function (now) {
    var dt = (now - this.last) / 1000;
    if (!isFinite(dt) || dt < 0) dt = 0;
    dt = Math.min(dt, 0.05);
    this.last = now;
    this.update(dt);
    this.renderer.render(this, dt);
    requestAnimationFrame(this.frame);
  };

  function boot() {
    if (window.gravityForge) return;
    window.gravityForge = new Game();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
