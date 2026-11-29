/* Gravity Forge — shared configuration and material table.
   Everything is a plain classic script so the game runs from file:// offline.
   Tuned values: heavy metal anchors the base, glass shatters above 4.1 m/s,
   TNT detonates above 4.3 m/s, balloons lift at 78 buoyancy. */
(function () {
  'use strict';
  var GF = (window.GF = window.GF || {});

  var MATERIAL_ORDER = ['wood', 'stone', 'metal', 'glass', 'balloon', 'tnt', 'bouncy'];

  var MATERIALS = {
    wood: {
      key: 'wood',
      name: 'Wood',
      hotkey: 1,
      cost: 40,
      density: 0.55,
      restitution: 0.04,
      friction: 0.72,
      linearDamping: 0.12,
      angularDamping: 0.5,
      color: '#b57a44',
      dark: '#7f5028',
      light: '#e0b075',
      edge: '#5f3a1c',
      blurb: 'Cheap, light, dependable.'
    },
    stone: {
      key: 'stone',
      name: 'Stone',
      hotkey: 2,
      cost: 70,
      density: 2.35,
      restitution: 0.02,
      friction: 0.84,
      linearDamping: 0.12,
      angularDamping: 0.6,
      color: '#8c9298',
      dark: '#5c6268',
      light: '#c3c9ce',
      edge: '#454a4f',
      blurb: 'Heavy. Loves to stay put.'
    },
    metal: {
      key: 'metal',
      name: 'Metal',
      hotkey: 3,
      cost: 120,
      density: 5.6,
      restitution: 0.03,
      friction: 0.62,
      linearDamping: 0.1,
      angularDamping: 0.5,
      color: '#9fb6c9',
      dark: '#5d7386',
      light: '#e6f2fb',
      edge: '#3d4e5c',
      blurb: 'Very heavy. Anchors a base.'
    },
    glass: {
      key: 'glass',
      name: 'Glass',
      hotkey: 4,
      cost: 45,
      density: 1.0,
      restitution: 0.04,
      friction: 0.3,
      linearDamping: 0.12,
      angularDamping: 0.4,
      shatterSpeed: 4.1,
      color: '#9ee8ff',
      dark: '#4ba8c9',
      light: '#e9feff',
      edge: '#2f7f9c',
      blurb: 'Shatters on hard impact.'
    },
    balloon: {
      key: 'balloon',
      name: 'Balloon',
      hotkey: 5,
      cost: 65,
      density: 0.12,
      restitution: 0.28,
      friction: 0.2,
      linearDamping: 1.15,
      angularDamping: 1.6,
      buoyancy: 78,
      maxRise: 4.6,
      color: '#ff7595',
      dark: '#c93f62',
      light: '#ffc2d1',
      edge: '#8e2542',
      blurb: 'Floats upward. Builds lift.'
    },
    tnt: {
      key: 'tnt',
      name: 'TNT',
      hotkey: 6,
      cost: 90,
      density: 0.8,
      restitution: 0.05,
      friction: 0.66,
      linearDamping: 0.12,
      angularDamping: 0.5,
      explodeSpeed: 4.3,
      color: '#d94b46',
      dark: '#8e2522',
      light: '#ff8f7d',
      edge: '#5f1715',
      blurb: 'Detonates on impact.'
    },
    bouncy: {
      key: 'bouncy',
      name: 'Bouncy',
      hotkey: 7,
      cost: 55,
      density: 0.42,
      restitution: 0.93,
      friction: 0.38,
      linearDamping: 0.05,
      angularDamping: 0.28,
      color: '#4fe39a',
      dark: '#1d9c62',
      light: '#b6ffd8',
      edge: '#116c43',
      blurb: 'Springy. Extremely boingy.'
    }
  };

  GF.CONFIG = {
    TITLE: 'Gravity Forge',
    GOAL_HEIGHT: 11.6,
    HOLD_TIME: 3.0,
    START_BUDGET: 1500,
    WIN_BONUS: 500,
    SCORE_PER_METER: 40,
    DELETE_REFUND: 0.5,
    BLOCK: { w: 1.1, h: 0.42 },
    WORLD: {
      halfWidth: 9.2,
      placeHalfWidth: 7.55,
      groundTop: 0,
      groundHalfWidth: 12
    },
    PHYSICS: {
      gravity: 14,
      fixedDt: 1 / 120,
      iterations: 12,
      maxStepsPerFrame: 4,
      maxSpeed: 40
    },
    MATERIAL_ORDER: MATERIAL_ORDER,
    MATERIALS: MATERIALS
  };
})();
