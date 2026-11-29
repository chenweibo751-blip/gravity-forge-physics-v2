// Gravity Forge — the game object and the main loop.
// Owns the Sim, the Forge, the Painter and the Controls; runs the fixed
// timestep, tracks score / height / hold time, and drives the DOM (score
// bar, tray, veil, toast). Everything the shots need hangs off window.__game.

function Game(canvas) {
  this.cv = canvas;
  this.sim = new Sim({ gravity: SETTINGS.gravity });
  this.forge = new Forge(this.sim);
  this.painter = new Painter(canvas);
  this.controls = new Controls(this, canvas);
  this.sim.addGround(SETTINGS.groundHalf);
  this.mode = 'menu';      // menu | play | paused | won
  this.budget = SETTINGS.budget0;
  this.score = 0;
  this.holdT = 0;
  this.won = false;
  this.ghostMat = 'pine';
  this.ghostX = 0;
  this.ghostY = 1;
  this.ghostA = 0;
  this.ghostOn = false;
  this._acc = 0;
  this._last = 0;
  this._toastTimer = 0;
  this._buildTray();
  this.painter.resize();
  var self = this;
  window.addEventListener('resize', function () { self.painter.resize(); });
  document.getElementById('start-btn').addEventListener('click', function () {
    self.beginPlay();
  });
}

Game.prototype.reset = function () {
  this.forge.clearAll();
  this.sim.bodies.length = 0;
  this.sim.addGround(SETTINGS.groundHalf);
  this.budget = SETTINGS.budget0;
  this.score = 0;
  this.holdT = 0;
  this.won = false;
  this.mode = 'menu';
  this.ghostOn = false;
  this.ghostA = 0;
  document.getElementById('veil').style.display = 'flex';
  this._syncHud();
};

Game.prototype.beginPlay = function () {
  document.getElementById('veil').style.display = 'none';
  this.mode = 'play';
  this._syncHud();
};

Game.prototype.togglePause = function () {
  if (this.mode === 'play') {
    this.mode = 'paused';
    this.note('paused — Space to resume');
  } else if (this.mode === 'paused') {
    this.mode = 'play';
    this.note('');
  }
};

Game.prototype.pick = function (matId) {
  this.ghostMat = matId;
  var btns = document.querySelectorAll('#tray button');
  for (var i = 0; i < btns.length; i++) {
    btns[i].classList.toggle('sel', btns[i].dataset.mat === matId);
  }
};

Game.prototype.placeGhost = function () {
  var mat = materialById(this.ghostMat);
  if (this.budget < mat.cost) {
    this.note('not enough budget for ' + mat.name);
    return;
  }
  var y = Math.max(this.ghostY, SETTINGS.blockH);
  if (mat.special === 'float') {
    // Balloons cannot overlap anything; they float from the spawn point.
    if (this.sim.overlaps(this.ghostX, y, 0.68, 0.68, 0)) {
      this.note('no room for a balloon here');
      return;
    }
  } else if (this.sim.overlaps(this.ghostX, y, SETTINGS.blockW, SETTINGS.blockH, this.ghostA)) {
    this.note('that spot is taken');
    return;
  }
  if (this.forge.blocks.length >= SETTINGS.maxBlocks) {
    this.note('block limit reached');
    return;
  }
  this.forge.spawn(mat.id, this.ghostX, y, mat.special === 'float' ? 0 : this.ghostA);
  this.budget -= mat.cost;
  this.sim.wakeAll();
  this._syncHud();
};

Game.prototype.win = function () {
  if (this.won) return;
  this.won = true;
  this.mode = 'won';
  this.score += SETTINGS.winBonus;
  this.forge.celebrate(110);
  this.note('SUMMIT FORGED · +' + SETTINGS.winBonus);
  this._syncHud();
};

Game.prototype.note = function (msg) {
  var el = document.getElementById('toast');
  el.textContent = msg;
  el.style.opacity = msg ? '1' : '0';
  if (msg) {
    this._toastTimer = 2.2;
  }
};

Game.prototype._buildTray = function () {
  var tray = document.getElementById('tray');
  var self = this;
  MATERIALS.forEach(function (m) {
    var b = document.createElement('button');
    b.dataset.mat = m.id;
    if (m.id === 'pine') b.classList.add('sel');
    b.innerHTML = '<span class="sw" style="background:' + m.fill + '"></span>' +
      '<span class="nm">' + m.name + '</span>' +
      '<span class="ct">' + m.key + ' · $' + m.cost + '</span>';
    b.addEventListener('click', function () { self.pick(m.id); });
    tray.appendChild(b);
  });
};

Game.prototype._syncHud = function () {
  document.getElementById('hud-score').textContent = Math.round(this.score);
  document.getElementById('hud-height').textContent =
    this.sim.topHeight().toFixed(1) + 'm';
  document.getElementById('hud-budget').textContent = this.budget;
  document.getElementById('hud-blocks').textContent = this.forge.blocks.length;
  document.getElementById('hud-hold').textContent =
    this.holdT > 0 ? this.holdT.toFixed(2) + 's' : '—';
  var btns = document.querySelectorAll('#tray button');
  for (var i = 0; i < btns.length; i++) {
    var m = materialById(btns[i].dataset.mat);
    btns[i].disabled = this.budget < m.cost;
  }
};

Game.prototype.tickFixed = function (dt) {
  this.sim.step(dt, SETTINGS.substeps);
  this.forge.tick(dt);
  if (this.mode === 'play' || this.mode === 'won') {
    var top = this.sim.topHeight();
    if (!this.won && top >= SETTINGS.summit) {
      this.holdT += dt;
      if (this.holdT >= SETTINGS.holdNeed) this.win();
    } else if (!this.won) {
      this.holdT = 0;
    }
    this.score = Math.max(this.score,
      top * SETTINGS.ptsPerMetre + this.forge.blocks.length * SETTINGS.ptsPerBlock);
  }
};

Game.prototype.paint = function (t) {
  var top = this.sim.topHeight();
  this.painter.follow(top);
  this.painter.paint(this, t);
  this._syncHud();
};

Game.prototype.frame = function (now) {
  if (!this._last) this._last = now;
  var dt = Math.min(0.05, (now - this._last) / 1000);
  this._last = now;
  if (this.mode === 'play' || this.mode === 'won') {
    this._acc += dt;
    var step = 1 / SETTINGS.stepHz;
    var guard = 0;
    while (this._acc >= step && guard < 8) {
      this.tickFixed(step);
      this._acc -= step;
      guard++;
    }
    if (guard >= 8) this._acc = 0;
  }
  if (this._toastTimer > 0) {
    this._toastTimer -= dt;
    if (this._toastTimer <= 0) this.note('');
  }
  this.paint(now / 1000);
};

Game.prototype.run = function () {
  var self = this;
  function loop(now) {
    self.frame(now);
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
};

// Boot: one game for the page, reachable as window.__game for shots/tests.
window.__game = new Game(document.getElementById('cv'));
window.__game.run();
