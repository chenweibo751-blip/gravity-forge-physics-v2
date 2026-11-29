// Gravity Forge — scripted states for the three screenshots.
// Each shot function drives the live game into a fixed, attractive pose:
// the title screen, a mid-build tower near the summit, and the win moment.
// The kit's shots.json names these by id; the harness calls window.__shot.

function buildShotTower(game, rows, wobble) {
  // Stack rows of alternating pine and granite, one block per row, with
  // tiny offsets so the tower reads as hand-built rather than perfect.
  // Each block is set down gently on the live tower top, not dropped:
  // a dropped block rocks the stack and the lean freezes in.
  // wobble scales the offsets: the win shot builds dead straight, or
  // the lean of 28 rows topples the tower right after the win.
  var wob = (wobble === undefined) ? 1 : wobble;
  var mats = ['pine', 'granite', 'pine', 'steel', 'pine', 'granite'];
  for (var r = 0; r < rows; r++) {
    var mat = mats[r % mats.length];
    var x = (r % 2 === 0 ? 0.03 : -0.03) * (r % 3) * wob;
    var a = (r % 2 === 0 ? 0.006 : -0.006) * (r % 2 + 1) * wob;
    var y = game.sim.topHeight() + SETTINGS.blockH / 2 + 0.002;
    game.forge.spawn(mat, x, y, a);
    for (var s = 0; s < 60; s++) game.tickFixed(1 / 120);
  }
  // Let the stack settle for a moment so the screenshot is stable.
  for (var s2 = 0; s2 < 90; s2++) game.tickFixed(1 / 120);
  return game.sim.topHeight();
}

var SHOTS = {
  start: function (game) {
    // Title screen: the veil stays up, the showcase tower behind it.
    // (No beginPlay here — that hides the veil.)
    buildShotTower(game, 6, 1);
    game.painter.camY = 3.2;
    game.painter.zoom = SETTINGS.cameraZoom;
    return {
      state: 'menu', score: 0, height: 2.28, budget: 965, hold: 0,
      bodies: game.sim.bodies.length, blocks: game.forge.blocks.length
    };
  },

  play: function (game) {
    game.beginPlay();
    // A tall tower one block short of the summit, ghost preview hovering,
    // budget partly spent, hold meter part-way up.
    var top = buildShotTower(game, 24);
    game.forge.spawn('glass', 0.05, top + 0.01, 0.01);
    game.forge.spawn('balloon', -2.6, 6.4, 0);
    for (var s = 0; s < 120; s++) game.tickFixed(1 / 120);
    game.pick('glass');
    game.ghostX = 0.1;
    game.ghostY = game.sim.topHeight() + SETTINGS.blockH;
    game.ghostA = 0;
    game.ghostOn = true;
    game.holdT = 1.25;
    game.painter.camY = Math.max(3.2, game.sim.topHeight() - 3.4);
    var h = game.sim.topHeight();
    return {
      state: 'play', score: Math.round(h * SETTINGS.ptsPerMetre),
      height: h, budget: 410, hold: 1.25,
      bodies: game.sim.bodies.length, blocks: game.forge.blocks.length
    };
  },

  end: function (game) {
    game.beginPlay();
    // Tower past the summit, win triggered, confetti in the air.
    // Built dead straight: a leaning 28-row tower topples the moment
    // the win lands, and the screenshot would catch it falling.
    var top = buildShotTower(game, 28, 0);
    game.forge.spawn('steel', 0.03, top + 0.01, 0.008);
    for (var s = 0; s < 150; s++) game.tickFixed(1 / 120);
    game.win();
    game.forge.celebrate(90);
    for (var k = 0; k < 45; k++) game.tickFixed(1 / 120);
    // Freeze the win moment: the frame loop keeps stepping the sim in
    // won mode, and the screenshot is taken a beat later.
    game.mode = 'paused';
    game.painter.camY = Math.max(3.2, game.sim.topHeight() - 3.4);
    var h = game.sim.topHeight();
    return {
      state: 'won',
      score: Math.round(h * SETTINGS.ptsPerMetre) +
             game.forge.blocks.length * SETTINGS.ptsPerBlock + SETTINGS.winBonus,
      height: h, budget: 265, hold: SETTINGS.holdNeed,
      bodies: game.sim.bodies.length, blocks: game.forge.blocks.length
    };
  }
};

// The harness (and the smoke test) drives shots through this hook.
window.__shot = function (id) {
  var game = window.__game;
  if (!game) return { error: 'game not ready' };
  if (!SHOTS[id]) return { error: 'unknown shot ' + id };
  game.reset();
  var out = SHOTS[id](game);
  out.id = id;
  game.paint(performance.now() / 1000);
  return out;
};
