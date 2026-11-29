// Gravity Forge input: keyboard and pointer. Held keys select materials and rotate the
// ghost; one-shot presses (start, pause, clear) are queued as bit flags and taken once
// by the loop, so a press between two frames is never lost and never counted twice.
// Pointer: move aims the ghost, press-and-drag rotates it around the anchor point,
// release places the block, right-click deletes, and clicking a toolbar slot picks it.

import { FIELD, MATERIAL_ORDER } from './config.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_CLEAR = 4;

const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const CLEAR = new Set(['KeyC']);
const ROTATE = new Set(['KeyR']);

/** Toolbar slot rectangles, in logical coordinates — mirrors the renderer's layout. */
const SLOT = { width: 96, height: 56, gap: 10 };

export function createInput(canvas, toLogical) {
  let actions = 0;
  const pointer = {
    x: FIELD.width / 2,
    y: FIELD.groundY - 120,
    inField: false,
    down: false,
    dragDistance: 0,
    anchorX: 0,
    anchorY: 0,
  };
  let ghostAngle = 0;
  let selectedIndex = 0;
  const queued = [];

  function logicalFromEvent(event) {
    return toLogical(event.clientX, event.clientY);
  }

  function toolbarIndexAt(x, y) {
    const totalWidth = MATERIAL_ORDER.length * SLOT.width + (MATERIAL_ORDER.length - 1) * SLOT.gap;
    const startX = (FIELD.width - totalWidth) / 2;
    const top = FIELD.toolbarY + 10;
    if (y < top || y > top + SLOT.height) return -1;
    for (let i = 0; i < MATERIAL_ORDER.length; i += 1) {
      const slotX = startX + i * (SLOT.width + SLOT.gap);
      if (x >= slotX && x <= slotX + SLOT.width) return i;
    }
    return -1;
  }

  window.addEventListener('keydown', (event) => {
    if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (CLEAR.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CLEAR;
    } else if (ROTATE.has(event.code)) {
      if (!event.repeat) ghostAngle += Math.PI / 4;
    } else if (event.code.startsWith('Digit')) {
      const digit = Number(event.code.slice(5));
      if (digit >= 1 && digit <= MATERIAL_ORDER.length) selectedIndex = digit - 1;
    } else {
      return;
    }
    event.preventDefault();
  });
  window.addEventListener('blur', () => {
    pointer.down = false;
  });

  canvas.addEventListener('pointermove', (event) => {
    const pos = logicalFromEvent(event);
    pointer.x = pos.x;
    pointer.y = pos.y;
    pointer.inField = pos.y < FIELD.toolbarY && pos.x >= 0 && pos.x <= FIELD.width && pos.y >= 0;
    if (pointer.down) {
      const dx = pos.x - pointer.anchorX;
      const dy = pos.y - pointer.anchorY;
      pointer.dragDistance = Math.hypot(dx, dy);
      // Dragging in a circle around the anchor rotates the ghost to the drag direction.
      if (pointer.dragDistance > 14) ghostAngle = Math.atan2(dy, dx) + Math.PI / 2;
    }
  });

  canvas.addEventListener('pointerdown', (event) => {
    const pos = logicalFromEvent(event);
    pointer.x = pos.x;
    pointer.y = pos.y;
    if (event.button === 2) {
      queued.push({ type: 'delete', x: pos.x, y: pos.y });
      return;
    }
    if (event.button !== 0) return;
    const slot = toolbarIndexAt(pos.x, pos.y);
    if (slot >= 0) {
      selectedIndex = slot;
      return;
    }
    if (pos.y >= FIELD.toolbarY) return;
    pointer.down = true;
    pointer.dragDistance = 0;
    pointer.anchorX = pos.x;
    pointer.anchorY = pos.y;
    queued.push({ type: 'anchor', x: pos.x, y: pos.y });
  });

  canvas.addEventListener('pointerup', (event) => {
    if (event.button !== 0 || !pointer.down) return;
    pointer.down = false;
    const pos = logicalFromEvent(event);
    if (pos.y >= FIELD.toolbarY) return;
    queued.push({ type: 'place', x: pointer.anchorX, y: pointer.anchorY, angle: ghostAngle });
  });

  canvas.addEventListener('pointerleave', () => {
    pointer.inField = false;
  });

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    ghostAngle += (event.deltaY > 0 ? 1 : -1) * Math.PI / 12;
  }, { passive: false });

  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });

  return {
    /** The ghost preview's aim, in logical coordinates. */
    pointer,
    /** Current ghost rotation in radians. */
    ghostAngle() {
      return ghostAngle;
    },
    /** The selected material's key. */
    selectedMaterial() {
      return MATERIAL_ORDER[selectedIndex];
    },
    /** Pick a material by index (0-based). */
    selectMaterial(index) {
      if (index >= 0 && index < MATERIAL_ORDER.length) selectedIndex = index;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** Pointer events queued since the last call: anchor, place, delete. */
    takePointerEvents() {
      if (queued.length === 0) return queued;
      const taken = queued.slice();
      queued.length = 0;
      return taken;
    },
  };
}
