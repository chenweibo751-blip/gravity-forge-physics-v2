// Gravity Forge — tuning values and the seven materials.
// Everything here is plain data: the engine, the block factory and the
// renderer read from SETTINGS and MATERIALS and never hard-code a number.

var SETTINGS = {
  title: 'Gravity Forge',
  summit: 10.0,          // metres: the golden line the tower must reach
  holdNeed: 2.5,         // seconds the tower top must stay above the line
  budget0: 1200,         // starting build budget
  winBonus: 400,         // points added on a win
  ptsPerMetre: 30,       // score for tower height
  ptsPerBlock: 5,        // score for each block still standing
  refund: 0.5,           // fraction of cost returned when a block is removed
  gravity: 13.5,         // m/s^2, downward
  stepHz: 120,           // fixed physics steps per second
  substeps: 2,           // solver passes per fixed step
  maxBlocks: 60,         // hard cap on blocks in the world
  placeHalf: 6.8,        // metres left/right of centre where blocks may spawn
  groundHalf: 11.0,      // half width of the ground slab
  blockW: 1.05,          // default block width in metres
  blockH: 0.38,          // default block height in metres
  cameraZoom: 54,        // pixels per metre at rest
  fogDensity: 0.55,      // how much mist hangs over the scene
  goalPulse: 1.6         // seconds per glow pulse on the summit line
};

// One entry per material. density drives mass; rest is bounciness;
// grip is surface friction; special names the behaviour in blocks.js.
var MATERIALS = [
  {
    id: 'pine', name: 'Pine', key: '1', cost: 35,
    density: 0.55, rest: 0.08, grip: 0.75,
    fill: '#8a6a45', edge: '#6b4f31', text: '#f4e3c2', special: 'none'
  },
  {
    id: 'granite', name: 'Granite', key: '2', cost: 60,
    density: 1.5, rest: 0.02, grip: 0.9,
    fill: '#7d838d', edge: '#5a6069', text: '#eef1f4', special: 'heavy'
  },
  {
    id: 'steel', name: 'Steel', key: '3', cost: 100,
    density: 2.4, rest: 0.05, grip: 0.55,
    fill: '#aab4c0', edge: '#7e8894', text: '#22303c', special: 'heavy'
  },
  {
    id: 'glass', name: 'Glass', key: '4', cost: 40,
    density: 0.8, rest: 0.12, grip: 0.3,
    fill: 'rgba(178, 214, 228, 0.55)', edge: '#8fb8c9', text: '#10303e',
    special: 'fragile', breakSpeed: 3.9
  },
  {
    id: 'balloon', name: 'Balloon', key: '5', cost: 55,
    density: 0.12, rest: 0.35, grip: 0.2,
    fill: '#d95f6e', edge: '#a83a48', text: '#fff3f4',
    special: 'float', lift: 68, ceiling: 4.2
  },
  {
    id: 'bomb', name: 'Bomb', key: '6', cost: 80,
    density: 0.9, rest: 0.1, grip: 0.6,
    fill: '#3c3f46', edge: '#232529', text: '#ffd35e',
    special: 'blast', tripSpeed: 4.1, radius: 2.6, power: 26
  },
  {
    id: 'spring', name: 'Spring', key: '7', cost: 50,
    density: 0.7, rest: 0.88, grip: 0.4,
    fill: '#7fb069', edge: '#557d43', text: '#f2fbe9', special: 'bouncy'
  }
];

function materialById(id) {
  for (var i = 0; i < MATERIALS.length; i++) {
    if (MATERIALS[i].id === id) return MATERIALS[i];
  }
  return MATERIALS[0];
}

function materialByKey(key) {
  for (var i = 0; i < MATERIALS.length; i++) {
    if (MATERIALS[i].key === key) return MATERIALS[i];
  }
  return null;
}
