// Gravity Forge — all canvas drawing.
// The renderer owns the camera: it maps metres to pixels, follows the
// tower as it grows, and paints the scene in dark slate with a warm amber
// summit line. The DOM handles the score bar, the tray and the menus.

function Painter(canvas) {
  this.cv = canvas;
  this.ctx = canvas.getContext('2d');
  this.zoom = SETTINGS.cameraZoom;
  this.camY = 3.2;      // world y at the vertical centre of the screen
  this.w = 0;
  this.h = 0;
  this.dpr = 1;
}

Painter.prototype.resize = function () {
  var r = this.cv.getBoundingClientRect();
  this.dpr = Math.min(window.devicePixelRatio || 1, 2);
  this.w = Math.max(320, Math.round(r.width));
  this.h = Math.max(240, Math.round(r.height));
  this.cv.width = Math.round(this.w * this.dpr);
  this.cv.height = Math.round(this.h * this.dpr);
};

Painter.prototype.toScreen = function (wx, wy) {
  return [
    this.w / 2 + wx * this.zoom,
    this.h * 0.62 - (wy - this.camY) * this.zoom
  ];
};

Painter.prototype.follow = function (topY) {
  // Ease the camera up as the tower grows, so the summit stays in view.
  var want = Math.max(3.2, topY - 3.4);
  this.camY += (want - this.camY) * 0.06;
  var span = Math.max(7, topY + 3.5);
  var target = Math.min(SETTINGS.cameraZoom, (this.h * 0.72) / span);
  this.zoom += (target - this.zoom) * 0.05;
};

Painter.prototype.paint = function (game, t) {
  var ctx = this.ctx;
  ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  this._sky(ctx, t);
  this._ground(ctx);
  this._summitLine(ctx, t);
  this._blocks(ctx, game.forge.blocks);
  this._parts(ctx, game.forge.parts);
  this._booms(ctx, game.forge.booms);
  this._confetti(ctx, game.forge.confetti);
  if (game.mode === 'play') this._ghost(ctx, game);
  this._mist(ctx, t);
};

Painter.prototype._sky = function (ctx, t) {
  var g = ctx.createLinearGradient(0, 0, 0, this.h);
  g.addColorStop(0, '#171b25');
  g.addColorStop(0.55, '#1d222e');
  g.addColorStop(1, '#262a33');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, this.w, this.h);
  // Faint stars / dust drifting above the fog.
  ctx.fillStyle = 'rgba(232, 230, 223, 0.28)';
  for (var i = 0; i < 46; i++) {
    var sx = ((i * 173.3) % 1000) / 1000 * this.w;
    var sy = ((i * 311.7) % 1000) / 1000 * this.h * 0.5;
    var tw = 0.5 + 0.5 * Math.sin(t * 0.7 + i * 1.7);
    ctx.globalAlpha = 0.12 + 0.25 * tw;
    ctx.fillRect(sx, sy, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
};

Painter.prototype._ground = function (ctx) {
  var gy = this.toScreen(0, 0)[1];
  ctx.fillStyle = '#31363f';
  ctx.fillRect(0, gy, this.w, this.h - gy);
  ctx.fillStyle = '#3d434e';
  ctx.fillRect(0, gy, this.w, 3);
  ctx.fillStyle = 'rgba(232, 230, 223, 0.10)';
  var step = 64;
  for (var x = (this.w / 2) % step; x < this.w; x += step) {
    ctx.fillRect(x, gy + 8, 2, this.h - gy - 8);
  }
  // Distance markers up the left edge, every 2 metres.
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'left';
  for (var m = 2; m <= 12; m += 2) {
    var my = this.toScreen(0, m)[1];
    if (my < 30 || my > this.h - 20) continue;
    ctx.fillStyle = 'rgba(232, 230, 223, 0.35)';
    ctx.fillRect(14, my, 16, 1);
    ctx.fillStyle = 'rgba(232, 230, 223, 0.5)';
    ctx.fillText(m + 'm', 34, my + 4);
  }
};

Painter.prototype._summitLine = function (ctx, t) {
  var y = this.toScreen(0, SETTINGS.summit)[1];
  if (y < -20 || y > this.h + 20) return;
  var pulse = 0.55 + 0.35 * Math.sin(t * (Math.PI * 2 / SETTINGS.goalPulse));
  ctx.save();
  ctx.strokeStyle = 'rgba(242, 193, 78, ' + pulse.toFixed(3) + ')';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 10]);
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(this.w, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#f2c14e';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('SUMMIT ' + SETTINGS.summit.toFixed(1) + 'm', this.w - 16, y - 9);
  ctx.restore();
};

Painter.prototype._blocks = function (ctx, blocks) {
  for (var i = 0; i < blocks.length; i++) {
    var b = blocks[i];
    var s = this.toScreen(b.x, b.y);
    ctx.save();
    ctx.translate(s[0], s[1]);
    ctx.rotate(-b.angle);
    if (b.shape === 'disc') {
      this._balloon(ctx, b);
    } else {
      var w = b.w * this.zoom, h = b.h * this.zoom;
      ctx.fillStyle = b.mat.fill;
      this._roundRect(ctx, -w / 2, -h / 2, w, h, 4);
      ctx.fill();
      ctx.strokeStyle = b.mat.edge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // A lighter top edge and a subtle grain line give depth.
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(-w / 2 + 3, -h / 2 + 2, w - 6, 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath();
      ctx.moveTo(-w / 2 + 4, 0);
      ctx.lineTo(w / 2 - 4, 0);
      ctx.stroke();
      if (b.matId === 'bomb') {
        ctx.fillStyle = b.mat.text;
        ctx.font = 'bold ' + Math.round(h * 0.62) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✹', 0, 1);
      }
      if (b.asleep) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(-w / 2, -h / 2, w, h);
      }
    }
    ctx.restore();
  }
};

Painter.prototype._balloon = function (ctx, b) {
  var r = b.r * this.zoom;
  ctx.fillStyle = b.mat.fill;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = b.mat.edge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(-r * 0.35, -r * 0.35, r * 0.22, 0, Math.PI * 2);
  ctx.fill();
  // String and a small basket block hanging below.
  ctx.strokeStyle = 'rgba(232,230,223,0.7)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.9);
  ctx.lineTo(0, r * 2.1);
  ctx.stroke();
  ctx.fillStyle = '#8a6a45';
  ctx.fillRect(-r * 0.45, r * 2.1, r * 0.9, r * 0.55);
};

Painter.prototype._parts = function (ctx, parts) {
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    var s = this.toScreen(p.x, p.y);
    ctx.save();
    ctx.translate(s[0], s[1]);
    ctx.rotate(p.age * p.spin);
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    var sz = p.size * this.zoom;
    ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
};

Painter.prototype._booms = function (ctx, booms) {
  for (var i = 0; i < booms.length; i++) {
    var b = booms[i];
    var s = this.toScreen(b.x, b.y);
    var frac = b.age / 0.55;
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - frac);
    ctx.strokeStyle = '#ffb13d';
    ctx.lineWidth = 5 * (1 - frac) + 1;
    ctx.beginPath();
    ctx.arc(s[0], s[1], b.r * this.zoom * (0.25 + 0.75 * frac), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 177, 61, 0.25)';
    ctx.beginPath();
    ctx.arc(s[0], s[1], b.r * this.zoom * frac * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
};

Painter.prototype._confetti = function (ctx, list) {
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    var s = this.toScreen(p.x, p.y);
    ctx.save();
    ctx.translate(s[0], s[1]);
    ctx.rotate(p.age * p.spin);
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    var sz = p.size * this.zoom;
    ctx.fillRect(-sz / 2, -sz / 2, sz, sz * 0.6);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
};

Painter.prototype._ghost = function (ctx, game) {
  if (!game.ghostOn || game.ghostMat === 'balloon') {
    if (game.ghostMat !== 'balloon' || !game.ghostOn) return;
  }
  var mat = materialById(game.ghostMat);
  var gx = game.ghostX, gy = game.ghostY, ga = game.ghostA;
  var s = this.toScreen(gx, gy);
  ctx.save();
  ctx.translate(s[0], s[1]);
  ctx.rotate(-ga);
  ctx.globalAlpha = 0.45;
  if (mat.special === 'float') {
    ctx.fillStyle = mat.fill;
    ctx.beginPath();
    ctx.arc(0, 0, 0.34 * this.zoom, 0, Math.PI * 2);
    ctx.fill();
  } else {
    var w = SETTINGS.blockW * this.zoom, h = SETTINGS.blockH * this.zoom;
    ctx.fillStyle = mat.fill;
    this._roundRect(ctx, -w / 2, -h / 2, w, h, 4);
    ctx.fill();
    ctx.strokeStyle = '#f2c14e';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
};

Painter.prototype._mist = function (ctx, t) {
  // Slow horizontal fog bands near the ground.
  ctx.save();
  ctx.globalAlpha = 0.05 + 0.02 * Math.sin(t * 0.4);
  ctx.fillStyle = '#cdd3dd';
  for (var i = 0; i < 3; i++) {
    var y = this.h * (0.55 + i * 0.13) + Math.sin(t * 0.3 + i * 2.1) * 6;
    var x = ((t * (12 + i * 7)) % (this.w + 400)) - 200;
    ctx.beginPath();
    ctx.ellipse(x, y, 260, 26, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
};

Painter.prototype._roundRect = function (ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};
