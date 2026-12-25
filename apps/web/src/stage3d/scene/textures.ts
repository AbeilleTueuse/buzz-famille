import * as THREE from 'three';

function createCanvas(
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossible de créer un contexte Canvas 2D pour les textures 3D.');
  }
  return { canvas, ctx };
}

export function createStageFloorTexture(size: number): THREE.CanvasTexture {
  const { canvas, ctx } = createCanvas(size, size);
  const c = size / 2;
  const r = size / 2;

  // Base bleu studio profond brillant
  const grad = ctx.createRadialGradient(c, c, r * 0.05, c, c, r);
  grad.addColorStop(0, '#2a468c');
  grad.addColorStop(0.32, '#182b60');
  grad.addColorStop(0.68, '#0f1c44');
  grad.addColorStop(1, '#09112b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Reflets des rampes peints au chargement, sans passe de réflexion.
  ctx.save();
  ctx.translate(c, c);
  for (let i = 0; i < 16; i++) {
    ctx.rotate(Math.PI / 8);
    const streak = ctx.createLinearGradient(0, -r, 0, -r * 0.26);
    streak.addColorStop(0, i % 2 ? 'rgba(26,209,255,.36)' : 'rgba(255,87,184,.24)');
    streak.addColorStop(1, 'rgba(61,82,211,0)');
    ctx.fillStyle = streak;
    ctx.beginPath();
    ctx.moveTo(-r * 0.075, -r);
    ctx.lineTo(r * 0.075, -r);
    ctx.lineTo(r * 0.014, -r * 0.26);
    ctx.lineTo(-r * 0.014, -r * 0.26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.36)';
    ctx.lineWidth = Math.max(1, size / 512);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.91, i * 0.003, Math.PI * 0.105);
    ctx.stroke();
  }
  ctx.restore();
  // Rayons géométriques subtils façon plateau TV
  ctx.save();
  ctx.translate(c, c);
  const rayCount = 24;
  for (let i = 0; i < rayCount; i += 1) {
    const a0 = (i / rayCount) * Math.PI * 2;
    const a1 = a0 + Math.PI / rayCount;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r * 0.96, a0, a1);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 194, 255, 0.08)' : 'rgba(255, 209, 102, 0.03)';
    ctx.fill();
  }
  ctx.restore();

  // Anneaux concentriques cyan & laiton or
  const rings: { radius: number; width: number; color: string }[] = [
    { radius: r * 0.96, width: size * 0.018, color: '#FFD166' },
    { radius: r * 0.88, width: size * 0.008, color: 'rgba(0, 194, 255, 0.72)' },
    { radius: r * 0.71, width: size * 0.006, color: 'rgba(255, 209, 102, 0.45)' },
    { radius: r * 0.52, width: size * 0.007, color: 'rgba(0, 194, 255, 0.55)' },
    { radius: r * 0.34, width: size * 0.006, color: 'rgba(255, 209, 102, 0.55)' },
    { radius: r * 0.16, width: size * 0.008, color: '#FFD166' },
  ];
  for (const ring of rings) {
    ctx.beginPath();
    ctx.arc(c, c, ring.radius, 0, Math.PI * 2);
    ctx.lineWidth = ring.width;
    ctx.strokeStyle = ring.color;
    ctx.stroke();
  }

  // Étoile centrale stylisée
  ctx.save();
  ctx.translate(c, c);
  ctx.beginPath();
  const spikes = 8;
  for (let i = 0; i < spikes * 2; i += 1) {
    const rad = i % 2 === 0 ? r * 0.14 : r * 0.065;
    const angle = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(angle) * rad;
    const y = Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 209, 102, 0.25)';
  ctx.fill();
  ctx.lineWidth = Math.max(2, size * 0.004);
  ctx.strokeStyle = 'rgba(255, 232, 160, 0.72)';
  ctx.stroke();
  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createFloorRoughnessTexture(size: number): THREE.CanvasTexture {
  const { canvas, ctx } = createCanvas(size, size);
  const c = size / 2;
  const r = size / 2;

  ctx.fillStyle = '#555555';
  ctx.fillRect(0, 0, size, size);

  const grad = ctx.createRadialGradient(c, c, r * 0.04, c, c, r);
  grad.addColorStop(0, '#2c2c2c');
  grad.addColorStop(0.65, '#424242');
  grad.addColorStop(1, '#787878');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();

  for (const frac of [0.34, 0.52, 0.71, 0.88]) {
    ctx.beginPath();
    ctx.arc(c, c, r * frac, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(2, size * 0.012);
    ctx.strokeStyle = '#1b1b1b';
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const { canvas, ctx } = createCanvas(size, size);
  const c = size / 2;
  const grad = ctx.createRadialGradient(c, c, size * 0.06, c, c, c);
  grad.addColorStop(0, 'rgba(3, 6, 18, 0.72)');
  grad.addColorStop(0.45, 'rgba(3, 6, 18, 0.42)');
  grad.addColorStop(0.8, 'rgba(3, 6, 18, 0.1)');
  grad.addColorStop(1, 'rgba(3, 6, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export function createSpotlightBeamTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const { canvas, ctx } = createCanvas(w, h);

  const vert = ctx.createLinearGradient(0, 0, 0, h);
  vert.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
  vert.addColorStop(0.35, 'rgba(255, 255, 255, 0.16)');
  vert.addColorStop(0.85, 'rgba(255, 255, 255, 0.03)');
  vert.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = vert;
  ctx.fillRect(0, 0, w, h);

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export interface PanoramicScreenHandle {
  texture: THREE.CanvasTexture;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  lastKey: string;
}

export function createPanoramicScreenTexture(width: number): PanoramicScreenHandle {
  const height = Math.round(width * 0.36);
  const { canvas, ctx } = createCanvas(width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const handle: PanoramicScreenHandle = { texture, canvas, ctx, lastKey: '' };
  redrawPanoramicScreen(handle, 'BUZZ FAMILY', 'LE GRAND PLATEAU 3D', '#FFD166');
  return handle;
}

export function redrawPanoramicScreen(
  handle: PanoramicScreenHandle,
  title: string,
  subtitle: string,
  accentHex: string,
  themeId?: string,
): void {
  const key = `${title}|${subtitle}|${accentHex}|${themeId ?? ''}`;
  if (handle.lastKey === key) {
    return;
  }
  handle.lastKey = key;

  const { ctx, canvas } = handle;
  const w = canvas.width;
  const h = canvas.height;

  const isCrimsonIntro = themeId === 'final-countdown' && accentHex.toUpperCase() === '#FF1E38';
  const isFinalArena = themeId === 'final-countdown' && !isCrimsonIntro;
  const isPieFight = themeId === 'pie-fight';
  const isBomb = themeId === 'pass-the-bomb';
  const isEmerald = themeId === 'stop-the-clock' || themeId === 'high-stakes';
  const isSpeed = themeId === 'speed-buzzer';

  // Dégradé thématique par manche (repeint uniquement sur changement d'état, zéro coût/frame)
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  if (isCrimsonIntro) {
    bg.addColorStop(0, '#2a040a');
    bg.addColorStop(0.45, '#8f0d1c');
    bg.addColorStop(0.72, '#c81426');
    bg.addColorStop(1, '#1e0207');
  } else if (isFinalArena) {
    bg.addColorStop(0, '#02040d');
    bg.addColorStop(0.55, '#071430');
    bg.addColorStop(1, '#030612');
  } else if (isPieFight) {
    bg.addColorStop(0, '#3a2204');
    bg.addColorStop(0.5, '#9c6308');
    bg.addColorStop(1, '#261502');
  } else if (isBomb) {
    bg.addColorStop(0, '#2b0904');
    bg.addColorStop(0.5, '#7c2408');
    bg.addColorStop(1, '#1a0502');
  } else if (isEmerald) {
    bg.addColorStop(0, '#04261e');
    bg.addColorStop(0.5, '#0c5c46');
    bg.addColorStop(1, '#031a14');
  } else if (isSpeed) {
    bg.addColorStop(0, '#1e0938');
    bg.addColorStop(0.5, '#5b1a7a');
    bg.addColorStop(1, '#120524');
  } else {
    bg.addColorStop(0, '#0a1433');
    bg.addColorStop(0.5, '#172b66');
    bg.addColorStop(1, '#081029');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Motif graphique spécifique à la manche
  if (isFinalArena) {
    // Nuit étoilée façon Buzz! Quiz TV Final Countdown (Screens 2-7)
    ctx.fillStyle = 'rgba(220, 240, 255, 0.72)';
    for (let i = 0; i < 90; i += 1) {
      const sx = ((i * 97) % 100) * 0.01 * w;
      const sy = ((i * 53) % 88) * 0.01 * h;
      const sr = (i % 4 === 0 ? 2.4 : 1.3) * (w / 1024);
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (isPieFight) {
    // Taches pop festives ambre/crème pour L'Entartage
    ctx.fillStyle = 'rgba(255, 242, 180, 0.14)';
    for (let i = 0; i < 12; i += 1) {
      const sx = ((i * 83 + 11) % 100) * 0.01 * w;
      const sy = ((i * 47 + 15) % 80) * 0.01 * h;
      const sr = h * (0.06 + (i % 3) * 0.035);
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Halo central couleur accent
  const glow = ctx.createRadialGradient(w / 2, h * 0.55, w * 0.04, w / 2, h * 0.55, w * 0.48);
  glow.addColorStop(0, isCrimsonIntro ? '#ff334b' : accentHex);
  glow.addColorStop(0.22, isCrimsonIntro ? 'rgba(255, 30, 56, 0.45)' : `${accentHex}44`);
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Lignes radiales dynamiques
  ctx.save();
  ctx.translate(w / 2, h * 0.62);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = Math.max(2, w * 0.004);
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(angle) * w * 0.6, Math.sin(angle) * w * 0.6);
    ctx.stroke();
  }
  ctx.restore();

  // Bandes LED horizontales haut/bas
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, w, Math.max(4, h * 0.032));
  ctx.fillRect(0, h - Math.max(4, h * 0.032), w, Math.max(4, h * 0.032));

  // Colonnes d'ampoules décoratives latérales
  const bulbR = Math.max(3, h * 0.018);
  ctx.fillStyle = 'rgba(255, 232, 160, 0.65)';
  for (let row = 0; row < 5; row += 1) {
    const y = h * 0.18 + row * h * 0.16;
    ctx.beginPath();
    ctx.arc(w * 0.06, y, bulbR, 0, Math.PI * 2);
    ctx.arc(w * 0.94, y, bulbR, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!title && !subtitle) {
    handle.texture.needsUpdate = true;
    return;
  }

  // Titre principal net et contrasté
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const titleSize = Math.round(h * 0.28);
  ctx.font = `900 ${titleSize}px "Segoe UI", system-ui, sans-serif`;
  ctx.lineWidth = Math.max(4, Math.round(titleSize * 0.14));
  ctx.strokeStyle = '#070c1e';
  ctx.strokeText(title, w / 2, h * 0.44, w * 0.88);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(title, w / 2, h * 0.44, w * 0.88);

  // Sous-titre dans bandeau coloré
  const subSize = Math.round(h * 0.105);
  ctx.font = `900 ${subSize}px "Segoe UI", system-ui, sans-serif`;
  const subMetrics = ctx.measureText(subtitle);
  const pillW = Math.min(w * 0.78, subMetrics.width + subSize * 1.9);
  const pillH = subSize * 1.75;
  const pillX = (w - pillW) / 2;
  const pillY = h * 0.72 - pillH / 2;

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, pillH * 0.35);
  ctx.fill();
  ctx.lineWidth = Math.max(2, h * 0.012);
  ctx.strokeStyle = '#070c1e';
  ctx.stroke();

  ctx.fillStyle = '#0B132B';
  ctx.fillText(subtitle, w / 2, h * 0.725, pillW - subSize);

  handle.texture.needsUpdate = true;
}

export interface DeskPlateHandle {
  liftTo?: (height: number) => void;
  texture: THREE.CanvasTexture;
  row: number;
  ctx: CanvasRenderingContext2D;
  lastKey: string;
}

export function createDeskPlateAtlas(count: number): DeskPlateHandle[] {
  const { canvas, ctx } = createCanvas(512, 256 * count);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return Array.from({ length: count }, (_, row) => ({ texture, ctx, row, lastKey: '' }));
}

export function redrawDeskPlate(
  handle: DeskPlateHandle,
  name: string,
  colorHex: string,
  score: number,
  lives: number | null,
  maxLives: number | null,
  eliminated: boolean,
  revealVerdict: 'none' | 'correct' | 'wrong',
  rank?: number,
): void {
  const key = `${name}|${colorHex}|${score}|${lives ?? 'n'}|${maxLives ?? 'n'}|${eliminated}|${revealVerdict}|${rank}`;
  if (handle.lastKey === key) {
    return;
  }
  handle.lastKey = key;

  const { ctx, row } = handle;
  const w = 256;
  const h = 128;
  ctx.save();
  ctx.scale(2, 2);
  ctx.translate(0, row * h);
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  ctx.fillStyle = '#080a0d';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#515966';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 46px "Segoe UI", sans-serif';
  ctx.fillStyle = eliminated ? '#94a3b8' : '#fff';
  ctx.fillText(name, w / 2, rank ? 35 : h / 2, w - 18);
  if (rank) {
    ctx.fillStyle = rank === 1 ? '#ffe477' : '#a6efff';
    ctx.font = 'bold 44px "Segoe UI",sans-serif';
    ctx.fillText('#' + rank + '   ' + score, w / 2, 91, w - 12);
  }
  ctx.restore();
  handle.texture.needsUpdate = true;
}
