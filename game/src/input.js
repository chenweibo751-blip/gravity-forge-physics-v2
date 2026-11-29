// Gravity Forge — mouse, touch and keyboard input.
// The pointer drives a ghost preview of the next block; a click drops it,
// a drag rotates it, right-click refunds and removes a block. Keys pick
// materials, R rotates, Space pauses, C clears the tower.

function Controls(game, canvas) {
  this.game = game;
  this.cv = canvas;
  this.dragging = false;
  this.dragMoved = 0;
  this.lastX = 0;
  this.lastY = 0;
  this._bind();
}

Controls.prototype._bind = function () {
  var self = this;
  this.cv.addEventListener('pointerdown', function (e) { self._down(e); });
  this.cv.addEventListener('pointermove', function (e) { self._move(e); });
  this.cv.addEventListener('pointerup', function (e) { self._up(e); });
  this.cv.addEventListener('pointerleave', function () {
    self.game.ghostOn = false;
  });
  this.cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('keydown', function (e) { self._key(e); });
};

Controls.prototype._toWorld = function (e) {
  var r = this.cv.getBoundingClientRect();
  var px = e.clientX - r.left, py = e.clientY - r.top;
  var p = this.game.painter;
  var wx = (px - p.w / 2) / p.zoom;
  var wy = p.camY + (p.h * 0.62 - py) / p.zoom;
  return [wx, wy];
};

Controls.prototype._down = function (e) {
  var g = this.game;
  if (g.mode !== 'play') return;
  var w = this._toWorld(e);
  if (e.button === 2) {
    // Right-click: remove the block under the cursor, refund half its cost.
    var hit = g.sim.bodyAt(w[0], w[1]);
    if (hit && !hit.ground) {
      var mat = materialById(hit.matId);
      g.budget += Math.round(mat.cost * SETTINGS.refund);
      g.forge.discard(hit);
      g.sim.wakeAll();
      g.note('removed ' + mat.name + ' · refund +' + Math.round(mat.cost * SETTINGS.refund));
    }
    return;
  }
  this.dragging = true;
  this.dragMoved = 0;
  this.lastX = e.clientX;
  this.lastY = e.clientY;
  g.ghostX = w[0];
  g.ghostY = Math.max(w[1], SETTINGS.blockH);
  g.ghostOn = true;
};

Controls.prototype._move = function (e) {
  var g = this.game;
  if (g.mode !== 'play') return;
  var w = this._toWorld(e);
  if (this.dragging) {
    var dx = e.clientX - this.lastX;
    this.dragMoved += Math.abs(dx);
    // Horizontal drag spins the ghost; vertical drag nudges its height.
    g.ghostA += dx * 0.012;
    if (Math.abs(e.clientY - this.lastY) > 2) {
      g.ghostY = Math.max(SETTINGS.blockH, w[1]);
      this.lastY = e.clientY;
    }
    this.lastX = e.clientX;
  }
  g.ghostX = Math.max(-SETTINGS.placeHalf, Math.min(SETTINGS.placeHalf, w[0]));
  g.ghostY = Math.max(SETTINGS.blockH, g.ghostY);
  g.ghostOn = true;
};

Controls.prototype._up = function (e) {
  var g = this.game;
  if (!this.dragging || g.mode !== 'play') { this.dragging = false; return; }
  this.dragging = false;
  if (e.button !== 0) return;
  if (this.dragMoved > 14) return; // it was a rotate drag, not a placement
  g.placeGhost();
};

Controls.prototype._key = function (e) {
  var g = this.game;
  if (e.key === ' ') {
    e.preventDefault();
    if (g.mode === 'play' || g.mode === 'paused') g.togglePause();
    return;
  }
  if (g.mode !== 'play') return;
  var mat = materialByKey(e.key);
  if (mat) { g.pick(mat.id); return; }
  var k = e.key.toLowerCase();
  if (k === 'r') g.ghostA += Math.PI / 8;
  if (k === 'c') {
    g.forge.clearAll();
    g.budget = SETTINGS.budget0;
    g.score = 0;
    g.holdT = 0;
    g.sim.wakeAll();
    g.note('tower cleared · budget restored');
  }
};
