/* Gravity Forge — mouse, drag-to-rotate and keyboard input.
   Pointer events for place/rotate/delete; keys 1-7 select, R rotates,
   Space pauses, C clears. Blur auto-pauses mid-run. */
(function () {
  'use strict';
  var GF = (window.GF = window.GF || {});
  var C = GF.CONFIG;

  function Input(game, canvas) {
    this.game = game;
    this.canvas = canvas;
    this.mouse = { x: (window.innerWidth || 1280) / 2, y: (window.innerHeight || 800) * 0.4 };
    this.down = false;
    this.downX = 0;
    this.downY = 0;
    this.startAngle = 0;
    this.dragging = false;
    this.suppressPlace = false;
    this.ignoreUp = false;

    var self = this;
    canvas.addEventListener('pointerdown', function (e) { self.onDown(e); });
    window.addEventListener('pointermove', function (e) { self.onMove(e); });
    window.addEventListener('pointerup', function (e) { self.onUp(e); });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    canvas.addEventListener('wheel', function (e) { self.onWheel(e); }, { passive: false });
    window.addEventListener('keydown', function (e) { self.onKey(e); });
    window.addEventListener('blur', function () {
      self.down = false;
      if (game.state === 'playing') game.togglePause();
    });
  }

  Input.prototype.pos = function (e) {
    var rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  Input.prototype.hitMaterial = function (p) {
    var hits = this.game.renderer.hits.materials || [];
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) return h;
    }
    return null;
  };

  Input.prototype.inRect = function (p, r) {
    return !!r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  };

  Input.prototype.onDown = function (e) {
    var p = this.pos(e);
    this.mouse = p;

    if (e.button === 2) {
      e.preventDefault();
      if (this.game.state === 'playing') this.game.deleteBlockAt(p.x, p.y);
      return;
    }
    if (e.button !== 0) return;

    if (this.game.state === 'title') {
      this.game.startRun();
      this.ignoreUp = true;
      return;
    }
    if (this.game.state === 'paused') {
      if (this.inRect(p, this.game.renderer.hits.resume)) this.game.togglePause();
      else if (this.inRect(p, this.game.renderer.hits.restart)) this.game.restart();
      return;
    }
    if (this.game.state === 'won' || this.game.state === 'lost') {
      if (this.inRect(p, this.game.renderer.hits.restart)) this.game.restart();
      return;
    }

    var hit = this.hitMaterial(p);
    if (hit) {
      this.game.selectMaterial(hit.key);
      this.suppressPlace = true;
      return;
    }

    this.down = true;
    this.downX = p.x;
    this.downY = p.y;
    this.startAngle = this.game.rotation;
    this.dragging = false;
    this.suppressPlace = false;
  };

  Input.prototype.onMove = function (e) {
    var p = this.pos(e);
    this.mouse = p;
    if (!this.down || this.game.state !== 'playing') return;
    var dx = p.x - this.downX;
    if (!this.dragging && Math.abs(dx) > 4) this.dragging = true;
    if (this.dragging) {
      this.game.rotation = this.startAngle + dx * 0.0058;
    }
  };

  Input.prototype.onUp = function (e) {
    if (e.button !== 0) return;
    if (!this.down) {
      this.ignoreUp = false;
      return;
    }
    this.down = false;
    if (this.ignoreUp) {
      this.ignoreUp = false;
      return;
    }
    if (this.game.state !== 'playing') return;
    if (this.suppressPlace) {
      this.suppressPlace = false;
      return;
    }
    this.game.tryPlace();
  };

  Input.prototype.onWheel = function (e) {
    if (this.game.state !== 'playing') return;
    if (this.game.scriptedAim) return;
    e.preventDefault();
    var dir = e.deltaY > 0 ? 1 : -1;
    this.game.rotation += dir * (Math.PI / 36);
  };

  Input.prototype.onKey = function (e) {
    var game = this.game;
    var k = e.key;
    var lower = k.toLowerCase();

    if (k === ' ' || k === 'Spacebar') {
      e.preventDefault();
      if (game.state === 'playing' || game.state === 'paused') game.togglePause();
      return;
    }
    if (lower === 'escape' || lower === 'p') {
      if (game.state === 'playing' || game.state === 'paused') game.togglePause();
      return;
    }
    if (lower === 'enter') {
      if (game.state === 'title') game.startRun();
      else if (game.state === 'won' || game.state === 'lost') game.restart();
      return;
    }
    if (game.state !== 'playing') return;

    if (lower >= '1' && lower <= '7') {
      var key = C.MATERIAL_ORDER[parseInt(lower, 10) - 1];
      if (key) game.selectMaterial(key);
      return;
    }
    if (lower === 'r') {
      game.rotation += (e.shiftKey ? -1 : 1) * (Math.PI / 12);
      return;
    }
    if (lower === 'c') {
      game.clearBuild();
      return;
    }
  };

  GF.Input = Input;
})();
