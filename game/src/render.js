// Gravity Forge drawing: the world's state and the current screen in, pixels out.
// The 1280x800 playfield is scaled to fit the window and centred, the margin filled
// with the backdrop colour. Blocks are drawn as rotated rectangles with a material
// face (grain, speckles, shine, fuse, spring), the toolbar along the bottom, the goal
// line across the sky, and panels for the title, pause, win and lose screens.
import { BLOCK_BUDGET, FIELD, FONT, MATERIALS, MATERIAL_ORDER, PALETTE, PX_PER_METRE, WIN_HOLD_SECONDS } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_WON = 'won';
export const SCREEN_LOST = 'lost';

const SLOT = { width: 96, height: 56, gap: 10 };
const PANEL = { width: 640, top: 150, line: 34, bottom: 76 };

function cachedLabel(prefix) {
  let value = null;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const scoreLabel = cachedLabel('Score ');
  const heightLabel = cachedLabel('Height ');
  const blocksLabel = cachedLabel('Blocks ');
  const structuresLabel = cachedLabel('Towers ');
  const bestLabel = cachedLabel('Best ');
  const finalLabel = cachedLabel('Score ');
  const budgetLabel = cachedLabel('');

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  /** Convert a client (screen) point to logical field coordinates. */
  function toLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (canvas.width / rect.width);
    const y = (clientY - rect.top) * (canvas.height / rect.height);
    return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale };
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align) {
    if (!fonts.has(size)) fonts.set(size, `bold ${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function plainText(value, x, y, size, color, align) {
    if (!fonts.has(`p${size}`)) fonts.set(`p${size}`, `${size}px ${FONT}`);
    context.font = fonts.get(`p${size}`);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function drawSky() {
    const gradient = context.createLinearGradient(0, 0, 0, FIELD.groundY);
    gradient.addColorStop(0, PALETTE.skyTop);
    gradient.addColorStop(1, PALETTE.skyBottom);
    context.fillStyle = gradient;
    context.fillRect(0, 0, FIELD.width, FIELD.groundY);
    // Stars.
    context.fillStyle = 'rgba(255, 255, 255, 0.5)';
    const stars = [[90, 60], [260, 110], [430, 44], [620, 90], [800, 50], [980, 120], [1150, 70], [180, 180], [700, 150], [1080, 190]];
    for (let i = 0; i < stars.length; i += 1) {
      context.fillRect(stars[i][0], stars[i][1], 2, 2);
    }
    // Distant hills.
    context.fillStyle = '#141c30';
    context.beginPath();
    context.moveTo(0, FIELD.groundY);
    context.quadraticCurveTo(320, FIELD.groundY - 90, 640, FIELD.groundY);
    context.quadraticCurveTo(960, FIELD.groundY - 70, FIELD.width, FIELD.groundY);
    context.closePath();
    context.fill();
  }

  function drawTargetLine(state) {
    const y = FIELD.targetY;
    const reached = state.currentHeightPx >= FIELD.groundY - FIELD.targetY;
    context.save();
    context.strokeStyle = reached ? PALETTE.good : PALETTE.targetLine;
    context.globalAlpha = 0.9;
    context.setLineDash([14, 10]);
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(FIELD.width, y);
    context.stroke();
    context.setLineDash([]);
    context.globalAlpha = 1;
    // Flag at the right end.
    context.fillStyle = reached ? PALETTE.good : PALETTE.targetLine;
    context.fillRect(FIELD.width - 34, y - 34, 4, 34);
    context.beginPath();
    context.moveTo(FIELD.width - 30, y - 34);
    context.lineTo(FIELD.width - 4, y - 26);
    context.lineTo(FIELD.width - 30, y - 18);
    context.closePath();
    context.fill();
    text('GOAL', FIELD.width - 44, y - 42, 18, reached ? PALETTE.good : PALETTE.targetLine, 'right');
    context.restore();
  }

  function drawHeightRuler(state) {
    context.save();
    context.strokeStyle = 'rgba(238, 241, 245, 0.25)';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(28, FIELD.groundY);
    context.lineTo(28, FIELD.targetY);
    context.stroke();
    context.fillStyle = 'rgba(238, 241, 245, 0.55)';
    for (let metres = 2; metres <= 12; metres += 2) {
      const y = FIELD.groundY - metres * PX_PER_METRE;
      if (y < FIELD.targetY - 4) break;
      context.fillRect(22, y, 12, 2);
      plainText(`${metres}m`, 40, y + 5, 14, 'rgba(238, 241, 245, 0.6)', 'left');
    }
    // The tower's current height marker.
    const hy = FIELD.groundY - state.currentHeightPx;
    context.fillStyle = PALETTE.accent;
    context.beginPath();
    context.moveTo(28, hy);
    context.lineTo(44, hy - 7);
    context.lineTo(44, hy + 7);
    context.closePath();
    context.fill();
    context.restore();
  }

  function drawGround() {
    context.fillStyle = PALETTE.groundTop;
    context.fillRect(0, FIELD.groundY, FIELD.width, 10);
    context.fillStyle = PALETTE.ground;
    context.fillRect(0, FIELD.groundY + 10, FIELD.width, FIELD.toolbarY - FIELD.groundY - 10);
    context.fillStyle = 'rgba(0, 0, 0, 0.25)';
    for (let x = 24; x < FIELD.width; x += 90) {
      context.fillRect(x, FIELD.groundY + 22, 46, 6);
    }
  }

  /** The face of one material inside its rectangle, drawn in local space. */
  function drawMaterialFace(material, w, h) {
    const hw = w / 2;
    const hh = h / 2;
    context.fillStyle = material.fill;
    context.fillRect(-hw, -hh, w, h);
    context.strokeStyle = material.edge;
    context.lineWidth = 3;
    context.strokeRect(-hw + 1.5, -hh + 1.5, w - 3, h - 3);
    context.strokeStyle = material.detail;
    context.lineWidth = 2;
    if (material.key === 'wood') {
      context.beginPath();
      context.moveTo(-hw + 8, -hh / 3);
      context.lineTo(hw - 8, -hh / 3);
      context.moveTo(-hw + 8, hh / 3);
      context.lineTo(hw - 8, hh / 3);
      context.stroke();
    } else if (material.key === 'stone') {
      context.fillStyle = material.detail;
      context.fillRect(-hw + 12, -hh + 10, 8, 8);
      context.fillRect(hw - 24, -hh + 12, 7, 7);
      context.fillRect(-hw + 20, hh - 18, 9, 7);
      context.fillRect(hw - 34, hh - 16, 6, 6);
    } else if (material.key === 'metal') {
      context.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      context.beginPath();
      context.moveTo(-hw + 10, hh - 8);
      context.lineTo(hw - 10, -hh + 8);
      context.stroke();
      context.fillStyle = material.detail;
      for (let i = 0; i < 3; i += 1) {
        context.beginPath();
        context.arc(-hw + 12 + i * 18, -hh + 10, 2.5, 0, Math.PI * 2);
        context.fill();
      }
    } else if (material.key === 'glass') {
      context.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      context.beginPath();
      context.moveTo(-hw + 10, hh - 6);
      context.lineTo(-hw + 26, -hh + 6);
      context.moveTo(-hw + 22, hh - 6);
      context.lineTo(-hw + 38, -hh + 6);
      context.stroke();
    } else if (material.key === 'balloon') {
      context.fillStyle = 'rgba(255, 255, 255, 0.35)';
      context.beginPath();
      context.arc(-w * 0.18, -h * 0.2, w * 0.16, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = material.edge;
      context.beginPath();
      context.moveTo(0, hh - 2);
      context.quadraticCurveTo(6, hh + 12, 0, hh + 20);
      context.stroke();
    } else if (material.key === 'explosive') {
      context.fillStyle = material.detail;
      context.font = `bold ${Math.round(h * 0.5)}px ${FONT}`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText('TNT', 0, 1);
      context.textBaseline = 'alphabetic';
      context.strokeStyle = '#5a3a1a';
      context.beginPath();
      context.moveTo(0, -hh);
      context.quadraticCurveTo(8, -hh - 12, 16, -hh - 8);
      context.stroke();
      context.fillStyle = '#ffb703';
      context.beginPath();
      context.arc(16, -hh - 8, 3.5, 0, Math.PI * 2);
      context.fill();
    } else if (material.key === 'bouncy') {
      context.strokeStyle = material.edge;
      context.beginPath();
      context.moveTo(-hw + 12, 0);
      context.lineTo(-hw + 22, -hh + 10);
      context.lineTo(-hw + 32, hh - 10);
      context.lineTo(-hw + 42, -hh + 10);
      context.lineTo(-hw + 52, 0);
      context.stroke();
    }
  }

  function drawBlock(body) {
    context.save();
    context.translate(body.x, body.y);
    context.rotate(body.angle);
    drawMaterialFace(body.material, body.width, body.height);
    context.restore();
    if (body.sleeping) {
      // Sleeping blocks show a faint calm dot so the player can see what is settled.
      context.fillStyle = 'rgba(238, 241, 245, 0.18)';
      context.beginPath();
      context.arc(body.x, body.y, 3, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawParticles(state) {
    for (let i = 0; i < state.particles.length; i += 1) {
      const p = state.particles[i];
      if (!p.active) continue;
      context.globalAlpha = Math.max(0, p.life / p.maxLife);
      context.fillStyle = p.color;
      context.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    context.globalAlpha = 1;
  }

  function drawGhost(ui, state) {
    if (!ui.mouseInField || state.status !== 'play') return;
    const material = MATERIALS[state.selectedMaterial];
    const ok = ui.canPlace;
    context.save();
    context.translate(ui.mouseX, ui.mouseY);
    context.rotate(ui.ghostAngle);
    context.globalAlpha = 0.75;
    context.fillStyle = ok ? PALETTE.ghostOk : PALETTE.ghostBad;
    context.fillRect(-material.width / 2, -material.height / 2, material.width, material.height);
    context.globalAlpha = 1;
    context.strokeStyle = ok ? PALETTE.good : PALETTE.danger;
    context.lineWidth = 2;
    context.setLineDash([6, 4]);
    context.strokeRect(-material.width / 2, -material.height / 2, material.width, material.height);
    context.setLineDash([]);
    context.restore();
  }

  function drawToolbar(state, ui) {
    const totalWidth = MATERIAL_ORDER.length * SLOT.width + (MATERIAL_ORDER.length - 1) * SLOT.gap;
    const startX = (FIELD.width - totalWidth) / 2;
    const y = FIELD.toolbarY + 10;
    context.fillStyle = PALETTE.toolbar;
    context.fillRect(0, FIELD.toolbarY, FIELD.width, FIELD.height - FIELD.toolbarY);
    context.fillStyle = PALETTE.toolbarEdge;
    context.fillRect(0, FIELD.toolbarY, FIELD.width, 2);
    for (let i = 0; i < MATERIAL_ORDER.length; i += 1) {
      const key = MATERIAL_ORDER[i];
      const material = MATERIALS[key];
      const x = startX + i * (SLOT.width + SLOT.gap);
      const selected = state.selectedMaterial === key;
      context.fillStyle = selected ? '#2c3a58' : PALETTE.slot;
      context.fillRect(x, y, SLOT.width, SLOT.height);
      context.strokeStyle = selected ? PALETTE.slotSelected : PALETTE.toolbarEdge;
      context.lineWidth = selected ? 3 : 1;
      context.strokeRect(x + 1, y + 1, SLOT.width - 2, SLOT.height - 2);
      // Mini block preview.
      context.save();
      context.translate(x + 26, y + SLOT.height / 2);
      const scale = Math.min(30 / material.width, 26 / material.height);
      context.scale(scale, scale);
      drawMaterialFace(material, material.width, material.height);
      context.restore();
      plainText(material.name, x + 48, y + 22, 15, PALETTE.text, 'left');
      plainText(`[${material.hotkey}]`, x + 48, y + 42, 13, selected ? PALETTE.accent : PALETTE.muted, 'left');
    }
    // Hints at the right of the toolbar, kept short so they clear the last slot.
    const hintX = FIELD.width - 24;
    plainText('Click place · drag rotate', hintX, y + 20, 13, PALETTE.muted, 'right');
    plainText('Right-click delete · R rotate · C clear', hintX, y + 42, 13, PALETTE.muted, 'right');
    void ui;
  }

  function drawHud(state, best) {
    context.textBaseline = 'top';
    text(scoreLabel(state.score), 24, 16, 26, PALETTE.text, 'left');
    text(heightLabel(`${(state.currentHeightPx / PX_PER_METRE).toFixed(1)}m / ${( (FIELD.groundY - FIELD.targetY) / PX_PER_METRE).toFixed(1)}m`), FIELD.width / 2, 16, 26, PALETTE.text, 'center');
    text(blocksLabel(`${state.budgetUsed}/${BLOCK_BUDGET}`), FIELD.width - 24, 16, 26, PALETTE.text, 'right');
    plainText(structuresLabel(`${state.structures} structure${state.structures === 1 ? '' : 's'}`), FIELD.width - 24, 48, 16, PALETTE.muted, 'right');
    plainText(bestLabel(best), 24, 50, 16, PALETTE.muted, 'left');
    // Win-hold progress bar while a block sits above the line.
    if (state.stableTime > 0 && state.status === 'play') {
      const barW = 220;
      const barX = (FIELD.width - barW) / 2;
      const barY = 52;
      context.fillStyle = 'rgba(0, 0, 0, 0.4)';
      context.fillRect(barX, barY, barW, 14);
      context.fillStyle = PALETTE.good;
      context.fillRect(barX, barY, barW * Math.min(1, state.stableTime / WIN_HOLD_SECONDS), 14);
      plainText('HOLDING THE LINE…', FIELD.width / 2, barY + 22, 13, PALETTE.good, 'center');
    }
  }

  function drawPanel(title, lines, prompt, accent) {
    const height = PANEL.top + lines.length * PANEL.line + PANEL.bottom;
    const x = (FIELD.width - PANEL.width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = PALETTE.panel;
    context.fillRect(x, y, PANEL.width, height);
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.strokeRect(x + 1, y + 1, PANEL.width - 2, height - 2);
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 76, 46, accent || PALETTE.text, 'center');
    for (let index = 0; index < lines.length; index += 1) {
      plainText(lines[index], FIELD.width / 2, y + PANEL.top + index * PANEL.line, 20, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 38, 22, PALETTE.accent, 'center');
  }

  const TITLE_LINES = [
    'Build a tower that reaches the golden line — and holds it.',
    'Wood is light, stone is heavy, metal is heaviest of all.',
    'Balloons float up. TNT blows up. Glass shatters. Bouncy bounces.',
    '40 blocks. One tower. Don\'t let it fall.',
    '',
  ];
  const PAUSED_LINES = ['The tower waits for you.'];
  const WON_LINES = ['', '', ''];
  const LOST_LINES = ['', ''];

  /** Paint one frame: the field, the HUD and toolbar, and a panel for the screen. */
  function draw(state, screen, best, ui) {
    const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
    const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake : 0;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x + shakeX * view.scale, view.y + shakeY * view.scale);
    drawSky();
    drawTargetLine(state);
    drawHeightRuler(state);
    drawGround();
    for (let i = 0; i < state.bodies.length; i += 1) {
      if (!state.bodies[i].dead) drawBlock(state.bodies[i]);
    }
    drawParticles(state);
    drawGhost(ui, state);
    drawToolbar(state, ui);
    if (screen === SCREEN_TITLE) {
      TITLE_LINES[4] = bestLabel(best);
      drawPanel('GRAVITY FORGE', TITLE_LINES, 'Click or press Space to start building', PALETTE.accent);
      return;
    }
    drawHud(state, best);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', PAUSED_LINES, 'Press P or Space to resume');
    } else if (screen === SCREEN_WON) {
      WON_LINES[0] = finalLabel(state.score);
      WON_LINES[1] = `Height ${(state.maxHeightPx / PX_PER_METRE).toFixed(1)}m · ${state.blocksPlaced} blocks placed`;
      WON_LINES[2] = bestLabel(best);
      drawPanel('TOWER COMPLETE!', WON_LINES, 'Press Space or click to build again', PALETTE.good);
    } else if (screen === SCREEN_LOST) {
      LOST_LINES[0] = state.statusMessage;
      LOST_LINES[1] = `Peak height ${(state.maxHeightPx / PX_PER_METRE).toFixed(1)}m · Score ${state.score}`;
      drawPanel('COLLAPSED', LOST_LINES, 'Press Space or click to try again', PALETTE.danger);
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, toLogical };
}
