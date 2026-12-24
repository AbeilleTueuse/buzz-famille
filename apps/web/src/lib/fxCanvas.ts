export const MAX_FX_PARTICLES = 160;
export const MAX_FX_RINGS = 6;

const DEFAULT_CONFETTI_COLORS = [
  '#FFD166',
  '#FF5A5F',
  '#00C2FF',
  '#06D6A0',
  '#9B5DE5',
  '#FFFFFF',
] as const;

export type FxParticleKind = 'confetti' | 'spark' | 'portal';

export interface FxParticle {
  active: boolean;
  kind: FxParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  height: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  rotation: number;
  vRot: number;
  tilt: number;
  vTilt: number;
}

export interface FxRing {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
}

export interface FxPoolState {
  particles: FxParticle[];
  rings: FxRing[];
  activeCount: number;
  activeRingCount: number;
  cursor: number;
  ringCursor: number;
}

function createEmptyParticle(): FxParticle {
  return {
    active: false,
    kind: 'confetti',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    size: 8,
    height: 5,
    color: '#FFFFFF',
    alpha: 1,
    life: 0,
    maxLife: 1,
    gravity: 380,
    drag: 0.98,
    rotation: 0,
    vRot: 0,
    tilt: 0,
    vTilt: 0,
  };
}

function createEmptyRing(): FxRing {
  return {
    active: false,
    x: 0,
    y: 0,
    radius: 0,
    maxRadius: 200,
    color: '#FFFFFF',
    alpha: 1,
    life: 0,
    maxLife: 0.5,
  };
}

export function createFxPool(capacity = MAX_FX_PARTICLES, ringCapacity = MAX_FX_RINGS): FxPoolState {
  const particles: FxParticle[] = [];
  for (let i = 0; i < capacity; i += 1) {
    particles.push(createEmptyParticle());
  }
  const rings: FxRing[] = [];
  for (let i = 0; i < ringCapacity; i += 1) {
    rings.push(createEmptyRing());
  }
  return {
    particles,
    rings,
    activeCount: 0,
    activeRingCount: 0,
    cursor: 0,
    ringCursor: 0,
  };
}

function allocateParticle(pool: FxPoolState): FxParticle {
  const capacity = pool.particles.length;
  for (let attempt = 0; attempt < capacity; attempt += 1) {
    const idx = (pool.cursor + attempt) % capacity;
    const candidate = pool.particles[idx];
    if (candidate && !candidate.active) {
      pool.cursor = (idx + 1) % capacity;
      candidate.active = true;
      pool.activeCount += 1;
      return candidate;
    }
  }
  // Pool saturé : recycle le slot le plus ancien sans allouer
  const recycled = pool.particles[pool.cursor];
  pool.cursor = (pool.cursor + 1) % capacity;
  if (recycled) {
    if (!recycled.active) {
      pool.activeCount += 1;
    }
    recycled.active = true;
    return recycled;
  }
  return createEmptyParticle();
}

function allocateRing(pool: FxPoolState): FxRing {
  const capacity = pool.rings.length;
  const ring = pool.rings[pool.ringCursor];
  pool.ringCursor = (pool.ringCursor + 1) % capacity;
  if (ring) {
    if (!ring.active) {
      pool.activeRingCount += 1;
    }
    ring.active = true;
    return ring;
  }
  return createEmptyRing();
}

export function spawnConfettiBurst(
  pool: FxPoolState,
  xPx: number,
  yPx: number,
  count: number,
  colors: readonly string[] = DEFAULT_CONFETTI_COLORS,
  rng: () => number = Math.random,
): void {
  const safeCount = Math.max(0, Math.min(count, pool.particles.length));
  for (let i = 0; i < safeCount; i += 1) {
    const p = allocateParticle(pool);
    const angle = -Math.PI / 2 + (rng() - 0.5) * 1.9;
    const speed = 260 + rng() * 520;
    p.kind = 'confetti';
    p.x = xPx + (rng() - 0.5) * 28;
    p.y = yPx + (rng() - 0.5) * 18;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed - 90;
    p.size = 7 + rng() * 7;
    p.height = 4 + rng() * 5;
    p.color = colors[i % colors.length] ?? '#FFD166';
    p.alpha = 1;
    p.life = 0;
    p.maxLife = 1.6 + rng() * 1.1;
    p.gravity = 520 + rng() * 180;
    p.drag = 0.985;
    p.rotation = rng() * Math.PI * 2;
    p.vRot = (rng() - 0.5) * 9;
    p.tilt = rng() * Math.PI * 2;
    p.vTilt = 4 + rng() * 6;
  }
}

export function spawnSparksBurst(
  pool: FxPoolState,
  xPx: number,
  yPx: number,
  count: number,
  color = '#00E5FF',
  rng: () => number = Math.random,
): void {
  const safeCount = Math.max(0, Math.min(count, pool.particles.length));
  for (let i = 0; i < safeCount; i += 1) {
    const p = allocateParticle(pool);
    const angle = rng() * Math.PI * 2;
    const speed = 180 + rng() * 420;
    p.kind = 'spark';
    p.x = xPx;
    p.y = yPx;
    p.vx = Math.cos(angle) * speed;
    p.vy = Math.sin(angle) * speed;
    p.size = 8 + rng() * 8;
    p.height = 3;
    p.color = i % 3 === 0 ? '#FFFFFF' : color;
    p.alpha = 1;
    p.life = 0;
    p.maxLife = 0.42 + rng() * 0.28;
    p.gravity = 160;
    p.drag = 0.92;
    p.rotation = angle;
    p.vRot = 0;
    p.tilt = 0;
    p.vTilt = 0;
  }

  const ring = allocateRing(pool);
  ring.x = xPx;
  ring.y = yPx;
  ring.radius = 16;
  ring.maxRadius = 150;
  ring.color = color;
  ring.alpha = 0.9;
  ring.life = 0;
  ring.maxLife = 0.36;
}

export function spawnClashShock(
  pool: FxPoolState,
  xPx: number,
  yPx: number,
  rng: () => number = Math.random,
): void {
  const ring = allocateRing(pool);
  ring.x = xPx;
  ring.y = yPx;
  ring.radius = 22;
  ring.maxRadius = 280;
  ring.color = '#FF4D6D';
  ring.alpha = 0.95;
  ring.life = 0;
  ring.maxLife = 0.48;

  const portalRing = allocateRing(pool);
  portalRing.x = xPx;
  portalRing.y = yPx;
  portalRing.radius = 12;
  portalRing.maxRadius = 210;
  portalRing.color = '#7CFC00';
  portalRing.alpha = 0.8;
  portalRing.life = 0;
  portalRing.maxLife = 0.56;

  spawnSparksBurst(pool, xPx, yPx, 28, '#FF5A5F', rng);
}

export function stepFxPool(pool: FxPoolState, dtSec: number): void {
  const dt = Math.max(0, Math.min(0.05, dtSec));
  const dragFactor = dt * 60;

  let activeParticles = 0;
  for (let i = 0; i < pool.particles.length; i += 1) {
    const p = pool.particles[i];
    if (!p || !p.active) {
      continue;
    }
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      continue;
    }
    const damping = Math.pow(p.drag, dragFactor);
    p.vx *= damping;
    p.vy = p.vy * damping + p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rotation += p.vRot * dt;
    p.tilt += p.vTilt * dt;
    const progress = p.life / p.maxLife;
    p.alpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
    activeParticles += 1;
  }
  pool.activeCount = activeParticles;

  let activeRings = 0;
  for (let i = 0; i < pool.rings.length; i += 1) {
    const r = pool.rings[i];
    if (!r || !r.active) {
      continue;
    }
    r.life += dt;
    if (r.life >= r.maxLife) {
      r.active = false;
      continue;
    }
    const t = r.life / r.maxLife;
    const eased = 1 - Math.pow(1 - t, 3);
    r.radius = r.maxRadius * eased;
    r.alpha = Math.max(0, (1 - t) * 0.9);
    activeRings += 1;
  }
  pool.activeRingCount = activeRings;
}

export function clearFxPool(pool: FxPoolState): void {
  for (let i = 0; i < pool.particles.length; i += 1) {
    const p = pool.particles[i];
    if (p) {
      p.active = false;
    }
  }
  for (let i = 0; i < pool.rings.length; i += 1) {
    const r = pool.rings[i];
    if (r) {
      r.active = false;
    }
  }
  pool.activeCount = 0;
  pool.activeRingCount = 0;
}

class TvFxEngine {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 1920;
  private height = 1080;
  private pool: FxPoolState = createFxPool(MAX_FX_PARTICLES, MAX_FX_RINGS);
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private scheduledTimeouts: number[] = [];

  attach(canvas: HTMLCanvasElement): () => void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true, desynchronized: true });
    this.resize();

    const onResize = (): void => {
      this.resize();
    };
    window.addEventListener('resize', onResize, { passive: true });

    return () => {
      window.removeEventListener('resize', onResize);
      this.clear();
      if (this.canvas === canvas) {
        this.canvas = null;
        this.ctx = null;
      }
    };
  }

  private resize(): void {
    if (!this.canvas) {
      return;
    }
    // DPR verrouillé à 1 (cible 1080p PS4 Fat Mesa) pour éviter la surcharge mémoire et fill-rate
    const w = Math.min(1920, Math.max(320, Math.round(window.innerWidth)));
    const h = Math.min(1080, Math.max(240, Math.round(window.innerHeight)));
    this.width = w;
    this.height = h;
    if (this.canvas.width !== w) {
      this.canvas.width = w;
    }
    if (this.canvas.height !== h) {
      this.canvas.height = h;
    }
  }

  private ensureLoop(): void {
    if (this.rafId !== null || !this.ctx) {
      return;
    }
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number): void => {
      const dtSec = (nowMs - this.lastFrameMs) / 1000;
      this.lastFrameMs = nowMs;
      stepFxPool(this.pool, dtSec);
      this.render();
      if (this.pool.activeCount > 0 || this.pool.activeRingCount > 0) {
        this.rafId = window.requestAnimationFrame(tick);
      } else {
        this.rafId = null;
      }
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private render(): void {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, this.width, this.height);

    // Anneaux d'onde de choc
    for (let i = 0; i < this.pool.rings.length; i += 1) {
      const r = this.pool.rings[i];
      if (!r || !r.active) {
        continue;
      }
      ctx.globalAlpha = r.alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(2, 10 * r.alpha);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Particules pré-allouées
    for (let i = 0; i < this.pool.particles.length; i += 1) {
      const p = this.pool.particles[i];
      if (!p || !p.active) {
        continue;
      }
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;

      if (p.kind === 'confetti') {
        const tiltScale = Math.cos(p.tilt);
        const w = p.size;
        const h = Math.max(1.5, Math.abs(p.height * tiltScale));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
        ctx.restore();
      } else {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillRect(-p.size * 0.5, -p.height * 0.5, p.size, p.height);
        ctx.restore();
      }
    }

    ctx.globalAlpha = 1;
  }

  private clearScheduled(): void {
    for (const id of this.scheduledTimeouts) {
      window.clearTimeout(id);
    }
    this.scheduledTimeouts = [];
  }

  burstConfetti(
    originXNorm = 0.5,
    originYNorm = 0.55,
    count = 64,
    colors: readonly string[] = DEFAULT_CONFETTI_COLORS,
  ): void {
    if (!this.ctx) {
      return;
    }
    spawnConfettiBurst(this.pool, this.width * originXNorm, this.height * originYNorm, count, colors);
    this.ensureLoop();
  }

  burstSpeedSparks(originXNorm = 0.5, originYNorm = 0.5, color = '#00E5FF', count = 24): void {
    if (!this.ctx) {
      return;
    }
    spawnSparksBurst(this.pool, this.width * originXNorm, this.height * originYNorm, count, color);
    this.ensureLoop();
  }

  burstClashShock(originXNorm = 0.5, originYNorm = 0.45): void {
    if (!this.ctx) {
      return;
    }
    spawnClashShock(this.pool, this.width * originXNorm, this.height * originYNorm);
    this.ensureLoop();
  }

  burstPodiumCelebration(): void {
    if (!this.ctx) {
      return;
    }
    this.clearScheduled();
    this.burstConfetti(0.5, 0.48, 72);
    const wave2 = window.setTimeout(() => {
      this.burstConfetti(0.22, 0.56, 44, ['#FFD166', '#FFFFFF', '#00C2FF']);
      this.burstConfetti(0.78, 0.56, 44, ['#FFD166', '#FFFFFF', '#FF5A5F']);
    }, 520);
    const wave3 = window.setTimeout(() => {
      this.burstConfetti(0.5, 0.35, 56, ['#FFD166', '#FDE047', '#06D6A0', '#FFFFFF']);
    }, 1150);
    this.scheduledTimeouts.push(wave2, wave3);
  }

  clear(): void {
    this.clearScheduled();
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    clearFxPool(this.pool);
    if (this.ctx) {
      this.ctx.clearRect(0, 0, this.width, this.height);
    }
  }
}

export const tvFx = new TvFxEngine();
