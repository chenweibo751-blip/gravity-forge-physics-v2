// Gravity Forge — every tuning number, colour and material in one place.
// The playfield is a fixed 1280x800 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size. The ground sits at y=664,
// a toolbar strip runs along the bottom (y=720..800), and the goal line the tower
// must reach hangs at y=170.

export const FIELD = { width: 1280, height: 800, groundY: 664, toolbarY: 720, targetY: 200 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Downward acceleration in px/s^2. Balloon blocks use their own lift instead. */
export const GRAVITY = 1500;

/** How many blocks one round may hold at once; deleting a block refunds its slot. */
export const BLOCK_BUDGET = 40;

/** Seconds a block must sit above the goal line, stable, before the round is won. */
export const WIN_HOLD_SECONDS = 3;

/** A collapse this far below the round's peak height, while pieces are still tumbling, loses the round. */
export const COLLAPSE_DROP = 220;

/** Peak height (px above the ground) a tower must have reached before a collapse can lose the round. */
export const COLLAPSE_MIN_PEAK = 250;

/** Pixels per metre for the height readout. */
export const PX_PER_METRE = 40;

/**
 * The seven build materials. density is mass per 1000 px^2 (negative lifts: balloons
 * rise instead of falling). restitution is bounciness, friction is surface grip,
 * breakSpeed is the impact speed (px/s) that shatters the block, and explosive blocks
 * detonate instead of breaking when they are hit that hard.
 */
export const MATERIALS = {
  wood: {
    key: 'wood', name: 'Wood', hotkey: '1',
    width: 64, height: 40, density: 0.6, restitution: 0.2, friction: 0.6,
    breakSpeed: 950, explosive: false, buoyant: false,
    fill: '#b07a3f', edge: '#7d5222', detail: '#8f6228',
  },
  stone: {
    key: 'stone', name: 'Stone', hotkey: '2',
    width: 64, height: 40, density: 1.7, restitution: 0.1, friction: 0.85,
    breakSpeed: 1500, explosive: false, buoyant: false,
    fill: '#8d939e', edge: '#5d636e', detail: '#6e7480',
  },
  metal: {
    key: 'metal', name: 'Metal', hotkey: '3',
    width: 56, height: 36, density: 2.6, restitution: 0.15, friction: 0.45,
    breakSpeed: 2200, explosive: false, buoyant: false,
    fill: '#c8ccd4', edge: '#7e838d', detail: '#9aa0ab',
  },
  glass: {
    key: 'glass', name: 'Glass', hotkey: '4',
    width: 64, height: 40, density: 0.4, restitution: 0.3, friction: 0.3,
    breakSpeed: 330, explosive: false, buoyant: false,
    fill: '#a8d8e8', edge: '#5f9db3', detail: '#d8f0f8',
  },
  balloon: {
    key: 'balloon', name: 'Balloon', hotkey: '5',
    width: 54, height: 54, density: -0.55, restitution: 0.4, friction: 0.2,
    breakSpeed: 520, explosive: false, buoyant: true,
    fill: '#e85d75', edge: '#a83248', detail: '#f7a8b5',
  },
  explosive: {
    key: 'explosive', name: 'TNT', hotkey: '6',
    width: 48, height: 48, density: 0.9, restitution: 0.2, friction: 0.5,
    breakSpeed: 380, explosive: true, buoyant: false,
    fill: '#d23c2e', edge: '#7e1d13', detail: '#f2f2f2',
  },
  bouncy: {
    key: 'bouncy', name: 'Bouncy', hotkey: '7',
    width: 56, height: 56, density: 0.5, restitution: 0.86, friction: 0.2,
    breakSpeed: 1300, explosive: false, buoyant: false,
    fill: '#f2c94c', edge: '#a8861a', detail: '#ffe27a',
  },
};

/** The toolbar order: the keys 1..7 select these in order. */
export const MATERIAL_ORDER = ['wood', 'stone', 'metal', 'glass', 'balloon', 'explosive', 'bouncy'];

/** Solver passes per fixed step; more passes stack steadier. */
export const SOLVER_ITERATIONS = 20;

/** Physics substeps per fixed step: each halves the gravity added per solve, which is what lets tall stacks settle instead of sinking. */
export const SUBSTEPS = 2;

/** Speed below which a block counts as resting, for sleep and for the win hold. */
export const REST_SPEED = 26;

/** Seconds a slow block must rest before it sleeps (frozen until something hits it). */
export const SLEEP_SECONDS = 0.6;

/** Blast radius of a detonating TNT block, in px, and its peak shove. */
export const BLAST_RADIUS = 170;
export const BLAST_IMPULSE = 620;

/** How many particles the pools hold; they are allocated once, at boot. */
export const PARTICLE_POOL = 420;

export const PALETTE = {
  backdrop: '#0d1220',
  skyTop: '#1b2a4a',
  skyBottom: '#0d1220',
  ground: '#3a2f26',
  groundTop: '#57453a',
  targetLine: '#ffd166',
  targetGlow: 'rgba(255, 209, 102, 0.25)',
  toolbar: '#161d2e',
  toolbarEdge: '#2a3550',
  slot: '#202a40',
  slotSelected: '#ffd166',
  text: '#eef1f5',
  muted: '#8b93a3',
  panel: '#1a2233',
  panelEdge: '#33405e',
  accent: '#ffd166',
  danger: '#e5534b',
  good: '#6fcf97',
  ghostOk: 'rgba(111, 207, 151, 0.45)',
  ghostBad: 'rgba(229, 83, 75, 0.45)',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'gravity-forge.best';
