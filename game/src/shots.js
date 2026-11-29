/* Gravity Forge — deterministic staging for ?shot=start|play|end screenshots,
   plus the title-screen showcase tower. Frozen physics, fixed numbers,
   so every screenshot run looks the same. */
(function () {
  'use strict';
  var GF = (window.GF = window.GF || {});
  var C = GF.CONFIG;

  function query() {
    try {
      return new URLSearchParams(window.location.search);
    } catch (e) {
      var m = /[?&]shot=([^&]+)/.exec(window.location.search);
      return { get: function () { return m ? decodeURIComponent(m[1]) : null; } };
    }
  }

  function towerLayerKey(layer) {
    if (layer < 4) return layer % 2 === 0 ? 'metal' : 'stone';
    if (layer < 8) return layer % 3 === 0 ? 'glass' : 'wood';
    if (layer < 12) return layer % 4 === 0 ? 'bouncy' : 'wood';
    if (layer < 17) return layer % 5 === 0 ? 'glass' : 'wood';
    if (layer < 22) return layer % 6 === 0 ? 'stone' : 'wood';
    return layer % 4 === 0 ? 'glass' : 'wood';
  }

  function buildTower(game, baseX, targetTop) {
    var world = game.world;
    var h = C.BLOCK.h;
    var y = h / 2 + 0.002;
    var layer = 0;
    var last = null;
    while (y + h / 2 < targetTop && layer < 40) {
      var key = towerLayerKey(layer);
      var x = baseX + Math.sin(layer * 1.37) * 0.045;
      var angle = Math.sin(layer * 0.9) * 0.012;
      last = world.addBlock(key, x, y, angle, { sleeping: true });
      y += h + 0.018;
      layer++;
    }
    return last;
  }

  function props(game, baseX) {
    var world = game.world;
    // Bouncy stepping stone.
    world.addBlock('bouncy', baseX + 1.32, 0.21, 0.08, { sleeping: true });
    // TNT keg on the other side of the base.
    world.addBlock('tnt', baseX - 1.32, 0.21, -0.04, { sleeping: true });
    world.addBlock('tnt', baseX - 1.32, 0.635, 0.02, { sleeping: true });
    // Balloon cluster drifting beside the upper tower.
    world.addBlock('balloon', baseX - 2.25, 5.65, -0.12, { sleeping: true });
    world.addBlock('balloon', baseX + 2.15, 7.5, 0.16, { sleeping: true });
  }

  function sparkle(game) {
    var world = game.world;
    world.burstDust(0, 0.3, 8, '#e5d2b2');
    for (var i = 0; i < 16; i++) {
      world.particles.push({
        type: 'spark',
        x: (Math.random() - 0.5) * 8,
        y: 1 + Math.random() * 9,
        vx: (Math.random() - 0.5) * 0.5,
        vy: 0.5 + Math.random() * 1.8,
        size: 0.03,
        color: i % 2 ? '#ffd27a' : '#ff9a52',
        life: 1.2 + Math.random() * 2,
        maxLife: 3.2,
        gravity: -0.6,
        rot: 0,
        vr: 0
      });
    }
  }

  var Shots = {
    tower: buildTower,

    attract: function (game) {
      game.state = 'title';
      game.world.reset();
      buildTower(game, 2.15, 12.1);
      props(game, 2.15);
      sparkle(game);
      game.freeze = true;
      game.peak = 11.9;
      game.height = 11.9;
    },

    start: function (game) {
      game.state = 'title';
      game.world.reset();
      buildTower(game, 1.95, 12.2);
      props(game, 1.95);
      sparkle(game);
      game.freeze = true;
      game.scriptedAim = false;
      game.aim.visible = false;
    },

    play: function (game) {
      game.state = 'playing';
      game.world.reset();
      var top = buildTower(game, 0.1, 11.82);
      props(game, 0.1);
      sparkle(game);
      game.freeze = true;
      game.scriptedAim = true;
      game.selected = 'glass';
      game.rotation = 0.2;
      game.budget = 965;
      game.score = 468;
      game.peak = 11.78;
      game.height = 11.82;
      game.hold = 1.72;
      game.blocksPlaced = 19;
      game.aim.visible = true;
      game.aim.wx = 2.05;
      game.aim.wy = 9.15;
      game.aim.angle = 0.2;
      game.aim.w = C.BLOCK.w;
      game.aim.h = C.BLOCK.h;
      game.placementValid = true;
      game.canAfford = true;
      if (top) game.height = GF.Physics.topOf(top);
    },

    end: function (game) {
      game.state = 'won';
      game.world.reset();
      var top = buildTower(game, 0.0, 12.35);
      props(game, 0.0);
      game.freeze = true;
      game.scriptedAim = true;
      game.aim.visible = false;
      game.selected = 'bouncy';
      game.budget = 735;
      game.blocksPlaced = 23;
      game.peak = top ? GF.Physics.topOf(top) : 12.35;
      game.height = game.peak;
      game.hold = C.HOLD_TIME;
      game.bonus = C.WIN_BONUS;
      game.score = Math.round(game.peak * C.SCORE_PER_METER) + C.WIN_BONUS;
      game.winTime = 0;
      game.spawnConfetti();
      sparkle(game);
    },

    applyIfRequested: function (game) {
      var shot = query().get('shot');
      if (shot === 'start') {
        game.shot = 'start';
        Shots.start(game);
      } else if (shot === 'play') {
        game.shot = 'play';
        Shots.play(game);
      } else if (shot === 'end') {
        game.shot = 'end';
        Shots.end(game);
      } else {
        Shots.attract(game);
      }
    }
  };

  GF.Shots = Shots;
})();
