import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export interface VpsMachine3DProps {
  host: string;
  vpsRunning: boolean;
  reachableExternally: boolean;
  autoTradeEnabled: boolean;
  brokerStatus: 'connected' | 'disconnected' | 'reconnecting';
  mtStatus: 'connected' | 'disconnected' | 'reconnecting';
  mtPlatform?: 'mt4' | 'mt5';
  mtAccountNumber?: string;
  marketFeedStatus: 'live' | 'stale' | 'offline';
  scannerRunning: boolean;
  activeSignalCount: number;
  hasExecutionError: boolean;
  executionErrorText?: string | null;
  cpuUsagePct?: number | null;
  ramUsedPct?: number | null;
  uptimeLabel: string;
  lastTickLabel: string;
  syncConfirmed: boolean;
}

type ThemeMode = 'light' | 'dark' | 'black';
type OverallState = 'optimal' | 'warning' | 'error' | 'offline';

const _targetColor = new THREE.Color();

const STATUS_HEX = {
  emerald: 0x10b981,
  emeraldBright: 0x34d399,
  amber: 0xf59e0b,
  orange: 0xf97316,
  crimson: 0xef4444,
  cyan: 0x06b6d4,
  slate: 0x64748b,
} as const;

function detectThemeMode(): ThemeMode {
  if (typeof document === 'undefined') return 'light';
  const el = document.documentElement;
  const attr = el.getAttribute('data-theme');
  if (attr === 'black' || el.classList.contains('black')) return 'black';
  if (attr === 'dark' || el.classList.contains('dark')) return 'dark';
  return 'light';
}

function resolveOverallState(props: VpsMachine3DProps): OverallState {
  if (!props.vpsRunning && !props.reachableExternally) return 'offline';
  if (!props.vpsRunning) return 'offline';
  if (props.hasExecutionError) return 'warning';
  if (
    props.brokerStatus === 'disconnected' ||
    props.mtStatus === 'disconnected' ||
    props.marketFeedStatus === 'offline'
  ) {
    return 'error';
  }
  if (
    props.brokerStatus === 'reconnecting' ||
    props.mtStatus === 'reconnecting' ||
    props.marketFeedStatus === 'stale' ||
    !props.syncConfirmed
  ) {
    return 'warning';
  }
  return 'optimal';
}

/** Tiny 4-band stepped toon ramp for crisp anime cel-shading */
function createToonGradientMap(): THREE.DataTexture {
  const colors = new Uint8Array([
    115, 115, 115, 255,
    168, 168, 168, 255,
    218, 218, 218, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(colors, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Tiny 128x128 anime cel floor shadow (soft flat oval feel, zero shadow map cost) */
function createAnimeShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(20, 27, 45, 0.14)';
    ctx.beginPath();
    ctx.ellipse(64, 64, 58, 46, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(20, 27, 45, 0.18)';
    ctx.beginPath();
    ctx.ellipse(64, 64, 42, 33, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/** Razor-sharp, high-contrast anime HUD console drawn on 680x200 CanvasTexture */
function drawOledScreen(
  canvas: HTMLCanvasElement,
  props: VpsMachine3DProps,
  state: OverallState
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;

  // Deep crisp comic-navy background for maximum text contrast
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, W, H);

  // Inner anime bezel border
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 4, 4, W - 8, H - 8, 12);
  ctx.stroke();

  const accent =
    state === 'optimal'
      ? '#10b981'
      : state === 'warning'
        ? props.hasExecutionError
          ? '#f97316'
          : '#fbbf24'
        : state === 'error'
          ? '#ef4444'
          : '#94a3b8';

  // Vibrant top status stripe
  ctx.fillStyle = accent;
  drawRoundedRect(ctx, 14, 12, W - 28, 7, 4);
  ctx.fill();

  // LEFT COLUMN: Brand + Host + MT + Mini pills
  ctx.font = '900 30px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('MASTER', 22, 54);
  const mw = ctx.measureText('MASTER').width;
  ctx.fillStyle = '#fb923c';
  ctx.fillText('FX', 22 + mw + 2, 54);

  // Host IP (bright white, bold)
  ctx.font = '800 20px monospace';
  ctx.fillStyle = '#f1f5f9';
  ctx.fillText(props.host.slice(0, 22), 22, 84);

  // MT status line
  ctx.font = '800 16px monospace';
  ctx.fillStyle =
    props.mtStatus === 'connected'
      ? '#34d399'
      : props.mtStatus === 'reconnecting'
        ? '#fde047'
        : '#f87171';
  const mtText = props.mtAccountNumber
    ? `${(props.mtPlatform || 'mt5').toUpperCase()} #${props.mtAccountNumber}`
    : `${(props.mtPlatform || 'mt5').toUpperCase()} ${props.mtStatus.toUpperCase()}`;
  ctx.fillText(mtText.slice(0, 24), 22, 108);

  // Bottom mini telemetry block (Left)
  ctx.fillStyle = '#1e293b';
  drawRoundedRect(ctx, 20, 122, 312, 60, 10);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 20, 122, 312, 60, 10);
  ctx.stroke();

  const cols = [
    { label: 'UPTIME', val: props.uptimeLabel.slice(0, 7), color: '#ffffff', x: 32 },
    {
      label: 'AUTO',
      val: props.autoTradeEnabled ? 'ON' : 'OFF',
      color: props.autoTradeEnabled ? '#34d399' : '#94a3b8',
      x: 122,
    },
    {
      label: 'FEED',
      val: props.marketFeedStatus.slice(0, 4).toUpperCase(),
      color:
        props.marketFeedStatus === 'live'
          ? '#38bdf8'
          : props.marketFeedStatus === 'stale'
            ? '#fde047'
            : '#f87171',
      x: 184,
    },
    { label: 'TICK', val: props.lastTickLabel.slice(0, 8), color: '#e2e8f0', x: 248 },
  ];

  for (const col of cols) {
    ctx.font = '800 11px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(col.label, col.x, 143);
    ctx.font = '900 15px monospace';
    ctx.fillStyle = col.color;
    ctx.fillText(col.val, col.x, 168);
  }

  // Vertical crisp separator
  ctx.fillStyle = '#334155';
  ctx.fillRect(346, 28, 3, H - 46);

  // RIGHT COLUMN: Bold status badge + chunky CPU/RAM bars + footer
  const badgeText =
    state === 'optimal'
      ? 'ONLINE 24/7'
      : state === 'warning'
        ? props.hasExecutionError
          ? 'WARN · ERROR'
          : 'SYNCING'
        : state === 'error'
          ? 'CONN ALERT'
          : 'STOPPED';

  ctx.font = '900 16px monospace';
  const bw = Math.min(290, ctx.measureText(badgeText).width + 28);
  ctx.fillStyle = accent;
  drawRoundedRect(ctx, W - bw - 22, 28, bw, 32, 9);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.fillText(badgeText, W - bw - 8, 50);

  const cpuVal =
    typeof props.cpuUsagePct === 'number' && Number.isFinite(props.cpuUsagePct)
      ? Math.max(0, Math.min(100, props.cpuUsagePct))
      : props.vpsRunning
        ? 18
        : 0;
  const ramVal =
    typeof props.ramUsedPct === 'number' && Number.isFinite(props.ramUsedPct)
      ? Math.max(0, Math.min(100, props.ramUsedPct))
      : props.vpsRunning
        ? 38
        : 0;

  const drawBar = (label: string, pct: number, y: number, barColor: string) => {
    const bx = 364;
    const barW = W - bx - 22;
    ctx.font = '800 14px monospace';
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(label, bx, y);
    const pctStr = `${Math.round(pct)}%`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(pctStr, W - 22 - ctx.measureText(pctStr).width, y);

    const by = y + 7;
    ctx.fillStyle = '#1e293b';
    drawRoundedRect(ctx, bx, by, barW, 14, 7);
    ctx.fill();

    ctx.fillStyle = barColor;
    drawRoundedRect(ctx, bx, by, Math.max(12, (barW * pct) / 100), 14, 7);
    ctx.fill();
  };

  drawBar('CPU', cpuVal, 82, cpuVal > 80 ? '#ef4444' : cpuVal > 55 ? '#fbbf24' : '#34d399');
  drawBar('RAM', ramVal, 124, ramVal > 85 ? '#ef4444' : '#38bdf8');

  // Footer strip (Scanner / Error)
  ctx.fillStyle = props.hasExecutionError ? '#7f1d1d' : '#064e3b';
  drawRoundedRect(ctx, 364, 152, W - 386, 30, 8);
  ctx.fill();
  ctx.font = '900 13px monospace';
  if (props.hasExecutionError) {
    ctx.fillStyle = '#fecaca';
    const shortErr = (props.executionErrorText || 'Exec error').replace(/\s+/g, ' ').slice(0, 26);
    ctx.fillText(`! ${shortErr}`, 374, 172);
  } else {
    ctx.fillStyle = '#a7f3d0';
    ctx.fillText(
      props.scannerRunning ? `SCAN ACTIVE · ${props.activeSignalCount} SIG` : 'SCAN STANDBY',
      374,
      172
    );
  }
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/** Add a crisp cel-shaded mesh with an inverted BackSide comic/anime ink outline */
function createToonMeshWithOutline(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  outlineMaterial: THREE.Material,
  outlineScale = 1.032
): THREE.Group {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(geometry, material);
  group.add(mesh);
  const outline = new THREE.Mesh(geometry, outlineMaterial);
  outline.scale.setScalar(outlineScale);
  group.add(outline);
  return group;
}

/** Cute chunky anime turbine fan (bright, readable blades) */
function buildAnimeFan(
  hubMat: THREE.Material,
  bladeMat: THREE.Material,
  capMat: THREE.Material,
  outlineMat: THREE.Material
): THREE.Group {
  const fan = new THREE.Group();
  const hubGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 16);
  hubGeo.rotateX(Math.PI / 2);
  const hub = createToonMeshWithOutline(hubGeo, hubMat, outlineMat, 1.07);
  fan.add(hub);

  const capGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.095, 14);
  capGeo.rotateX(Math.PI / 2);
  fan.add(new THREE.Mesh(capGeo, capMat));

  const bladeGeo = new THREE.BoxGeometry(0.22, 0.09, 0.028);
  const bladeCount = 6;
  for (let i = 0; i < bladeCount; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.z = (i / bladeCount) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.set(0.18, 0, 0);
    blade.rotation.x = 0.42;
    pivot.add(blade);
    fan.add(pivot);
  }
  return fan;
}

export const VpsMachine3D: React.FC<VpsMachine3DProps> = (props) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef<VpsMachine3DProps>(props);
  propsRef.current = props;

  const [themeMode, setThemeMode] = useState<ThemeMode>(detectThemeMode);
  const themeRef = useRef<ThemeMode>(themeMode);
  themeRef.current = themeMode;

  const updateVisualStateRef = useRef<((next: VpsMachine3DProps) => void) | null>(null);
  const updateThemeRef = useRef<((mode: ThemeMode) => void) | null>(null);

  const overallState = resolveOverallState(props);

  useEffect(() => {
    const obs = new MutationObserver(() => {
      const next = detectThemeMode();
      setThemeMode(next);
      updateThemeRef.current?.(next);
    });
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    updateVisualStateRef.current?.(props);
  }, [
    props.host,
    props.vpsRunning,
    props.reachableExternally,
    props.autoTradeEnabled,
    props.brokerStatus,
    props.mtStatus,
    props.mtPlatform,
    props.mtAccountNumber,
    props.marketFeedStatus,
    props.scannerRunning,
    props.activeSignalCount,
    props.hasExecutionError,
    props.executionErrorText,
    props.cpuUsagePct,
    props.ramUsedPct,
    props.uptimeLabel,
    props.lastTickLabel,
    props.syncConfirmed,
  ]);

  useEffect(() => {
    const mountEl = mountRef.current;
    const observeEl = containerRef.current;
    if (!mountEl || !observeEl) return;

    const width = Math.max(240, mountEl.clientWidth);
    const height = Math.max(240, mountEl.clientHeight);

    // Lightweight WebGL renderer: alpha transparent, low-power, NoToneMapping for punchy anime colors
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'pan-y';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Framed cleanly with generous breathing room inside its box (zero clipping or overlap!)
    const camera = new THREE.PerspectiveCamera(30, width / height, 0.2, 30);
    camera.position.set(2.45, 2.15, 6.25);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.48, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.minPolarAngle = Math.PI * 0.26;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.9;
    controls.update();

    let userInteracting = false;
    let resumeRotateTimer: number | null = null;
    controls.addEventListener('start', () => {
      userInteracting = true;
      controls.autoRotate = false;
      if (resumeRotateTimer !== null) window.clearTimeout(resumeRotateTimer);
    });
    controls.addEventListener('end', () => {
      userInteracting = false;
      if (resumeRotateTimer !== null) window.clearTimeout(resumeRotateTimer);
      resumeRotateTimer = window.setTimeout(() => {
        if (!userInteracting) controls.autoRotate = true;
      }, 2800);
    });

    // Simple 2-light cel-shading rig (virtually zero GPU cost!)
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.45);
    scene.add(ambientLight);
    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
    keyLight.position.set(3.5, 5.5, 4.8);
    scene.add(keyLight);

    // Lightweight procedural textures
    const toonMap = createToonGradientMap();
    const shadowTex = createAnimeShadowTexture();

    const oledCanvas = document.createElement('canvas');
    oledCanvas.width = 680;
    oledCanvas.height = 200;
    const oledTex = new THREE.CanvasTexture(oledCanvas);
    oledTex.colorSpace = THREE.SRGBColorSpace;
    oledTex.minFilter = THREE.LinearFilter;
    oledTex.magFilter = THREE.LinearFilter;
    oledTex.generateMipmaps = false;

    // Stylized Anime / Cel-Shaded Materials
    const outlineMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      side: THREE.BackSide,
    });
    const bodyPearlMat = new THREE.MeshToonMaterial({
      color: 0xf1f5f9,
      gradientMap: toonMap,
    });
    const bodySlateMat = new THREE.MeshToonMaterial({
      color: 0x334155,
      gradientMap: toonMap,
    });
    const chassisDarkMat = new THREE.MeshToonMaterial({
      color: 0x1e293b,
      gradientMap: toonMap,
    });
    const orangeAccentMat = new THREE.MeshToonMaterial({
      color: 0xf97316,
      gradientMap: toonMap,
    });
    const pipeOrangeMat = new THREE.MeshToonMaterial({
      color: 0xfb923c,
      gradientMap: toonMap,
    });
    const fanBladeMat = new THREE.MeshToonMaterial({
      color: 0xe2e8f0,
      gradientMap: toonMap,
    });
    const footMat = new THREE.MeshToonMaterial({
      color: 0x0f172a,
      gradientMap: toonMap,
    });

    // Unwashed crisp screen material (No tone mapping!)
    const oledMat = new THREE.MeshBasicMaterial({
      map: oledTex,
      toneMapped: false,
    });

    // Dynamic status accent materials
    const statusHaloMat = new THREE.MeshBasicMaterial({
      color: STATUS_HEX.emerald,
      toneMapped: false,
    });
    const fanRingMat = new THREE.MeshBasicMaterial({
      color: STATUS_HEX.emeraldBright,
      toneMapped: false,
    });
    const pipeRingMat = new THREE.MeshBasicMaterial({
      color: STATUS_HEX.emeraldBright,
      toneMapped: false,
    });
    const bladeLedMats = [
      new THREE.MeshBasicMaterial({ color: STATUS_HEX.emerald, toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: STATUS_HEX.emerald, toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: STATUS_HEX.emerald, toneMapped: false }),
      new THREE.MeshBasicMaterial({ color: STATUS_HEX.emerald, toneMapped: false }),
    ];

    // Flat crisp anime ground shadow sitting directly under the machine
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.15, 2.35), shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.005;
    scene.add(shadowPlane);

    // MasterFX Anime Mecha VPS Tower (bottom-center grounded at y = 0)
    const machine = new THREE.Group();
    scene.add(machine);

    // 1. Chunky rubber isolation feet
    const footGeo = new THREE.CylinderGeometry(0.15, 0.18, 0.1, 14);
    const footCoords: Array<[number, number]> = [
      [-0.78, -0.52],
      [0.78, -0.52],
      [-0.78, 0.52],
      [0.78, 0.52],
    ];
    for (const [fx, fz] of footCoords) {
      const foot = createToonMeshWithOutline(footGeo, footMat, outlineMat, 1.08);
      foot.position.set(fx, 0.05, fz);
      machine.add(foot);
    }

    // 2. Chunky Base Plinth
    const plinthShape = createRoundedRectShape(2.14, 1.56, 0.22);
    const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    plinthGeo.rotateX(Math.PI / 2);
    const plinth = createToonMeshWithOutline(plinthGeo, chassisDarkMat, outlineMat, 1.028);
    plinth.position.y = 0.28;
    machine.add(plinth);

    // Status underglow rim bar right above plinth
    const baseGlowShape = createRoundedRectShape(2.04, 1.46, 0.18);
    const baseGlowGeo = new THREE.ExtrudeGeometry(baseGlowShape, {
      depth: 0.038,
      bevelEnabled: false,
    });
    baseGlowGeo.rotateX(Math.PI / 2);
    const baseGlow = new THREE.Mesh(baseGlowGeo, statusHaloMat);
    baseGlow.position.y = 0.32;
    machine.add(baseGlow);

    // 3. Core chassis body (dark slate inside pearl armor)
    const coreGeo = new THREE.BoxGeometry(1.76, 2.26, 1.12);
    const core = createToonMeshWithOutline(coreGeo, chassisDarkMat, outlineMat, 1.024);
    core.position.set(0, 1.45, 0);
    machine.add(core);

    // 4. Sculpted Pearl-White Anime Side Armor Pillars
    const pillarShape = createRoundedRectShape(0.26, 1.32, 0.09);
    const pillarGeo = new THREE.ExtrudeGeometry(pillarShape, {
      depth: 2.34,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.024,
      bevelSegments: 2,
    });
    pillarGeo.rotateX(Math.PI / 2);
    const leftPillar = createToonMeshWithOutline(pillarGeo, bodyPearlMat, outlineMat, 1.03);
    leftPillar.position.set(-0.96, 2.63, 0);
    machine.add(leftPillar);

    const rightPillar = createToonMeshWithOutline(pillarGeo, bodyPearlMat, outlineMat, 1.03);
    rightPillar.position.set(0.96, 2.63, 0);
    machine.add(rightPillar);

    // Bold orange corner accent stripes (MasterFX signature!)
    const stripGeo = new THREE.BoxGeometry(0.055, 2.22, 0.055);
    const stripCoords: Array<[number, number]> = [
      [-1.08, 0.62],
      [1.08, 0.62],
      [-1.08, -0.62],
      [1.08, -0.62],
    ];
    for (const [sx, sz] of stripCoords) {
      const strip = new THREE.Mesh(stripGeo, orangeAccentMat);
      strip.position.set(sx, 1.46, sz);
      machine.add(strip);
    }

    // 5. Four Hot-Swap Compute Blades (clean crisp anime slots: y = 0.48 .. 1.32)
    const bladeGeo = new THREE.BoxGeometry(1.64, 0.19, 0.12);
    const latchGeo = new THREE.BoxGeometry(0.3, 0.055, 0.05);
    const ventGeo = new THREE.BoxGeometry(0.96, 0.028, 0.02);
    const ledGeo = new THREE.BoxGeometry(0.96, 0.036, 0.028);

    for (let i = 0; i < 4; i++) {
      const by = 0.48 + i * 0.245;
      const blade = createToonMeshWithOutline(bladeGeo, bodySlateMat, outlineMat, 1.028);
      blade.position.set(0, by, 0.55);
      machine.add(blade);

      // Cute chunky pull handle latch
      const latch = createToonMeshWithOutline(
        latchGeo,
        i === 0 ? orangeAccentMat : bodyPearlMat,
        outlineMat,
        1.06
      );
      latch.position.set(-0.56, by, 0.62);
      machine.add(latch);

      // Top dark louver slot
      const vent = new THREE.Mesh(ventGeo, footMat);
      vent.position.set(0.24, by + 0.035, 0.615);
      machine.add(vent);

      // Vibrant subsystem LED bar
      const led = new THREE.Mesh(ledGeo, bladeLedMats[i]);
      led.position.set(0.24, by - 0.048, 0.616);
      machine.add(led);
    }

    // 6. Middle Band: Crisp Unwashed OLED Telemetry Console (y = 1.40 .. 1.92)
    const oledBezelGeo = new THREE.BoxGeometry(1.66, 0.52, 0.09);
    const oledBezel = createToonMeshWithOutline(oledBezelGeo, footMat, outlineMat, 1.028);
    oledBezel.position.set(0, 1.66, 0.58);
    machine.add(oledBezel);

    const oledScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.46), oledMat);
    oledScreen.position.set(0, 1.66, 0.632);
    machine.add(oledScreen);

    // Little orange brow tab above screen
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.032, 0.1), orangeAccentMat);
    brow.position.set(0, 1.925, 0.585);
    machine.add(brow);

    // 7. Upper Cooling Chamber: BRIGHT EXPOSED Twin Anime Turbines (NO opaque glass!)
    const recessBack = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.66), bodySlateMat);
    recessBack.position.set(0, 2.31, 0.49);
    machine.add(recessBack);

    const shroudGeo = new THREE.TorusGeometry(0.25, 0.034, 10, 24);
    const leftShroud = new THREE.Mesh(shroudGeo, fanRingMat);
    leftShroud.position.set(-0.39, 2.31, 0.55);
    machine.add(leftShroud);

    const rightShroud = new THREE.Mesh(shroudGeo, fanRingMat);
    rightShroud.position.set(0.39, 2.31, 0.55);
    machine.add(rightShroud);

    const leftFan = buildAnimeFan(chassisDarkMat, fanBladeMat, orangeAccentMat, outlineMat);
    leftFan.scale.setScalar(0.86);
    leftFan.position.set(-0.39, 2.31, 0.54);
    machine.add(leftFan);

    const rightFan = buildAnimeFan(chassisDarkMat, fanBladeMat, orangeAccentMat, outlineMat);
    rightFan.scale.setScalar(0.86);
    rightFan.position.set(0.39, 2.31, 0.54);
    machine.add(rightFan);

    // Clean slender horizontal anime safety bars across fan bay (lets fans shine!)
    const guardGeo = new THREE.BoxGeometry(1.64, 0.022, 0.022);
    const topGuard = new THREE.Mesh(guardGeo, bodyPearlMat);
    topGuard.position.set(0, 2.49, 0.63);
    machine.add(topGuard);

    const botGuard = new THREE.Mesh(guardGeo, bodyPearlMat);
    botGuard.position.set(0, 2.13, 0.63);
    machine.add(botGuard);

    // 8. Stylized Anime Side Cooling Conduits (chunky bright orange tubes + glowing rings)
    for (const side of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.72, 2.66, 0.06),
        new THREE.Vector3(side * 1.12, 2.8, 0.02),
        new THREE.Vector3(side * 1.24, 2.15, -0.02),
        new THREE.Vector3(side * 1.24, 0.96, -0.02),
        new THREE.Vector3(side * 1.0, 0.52, -0.02),
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, 18, 0.048, 8, false);
      const tube = createToonMeshWithOutline(tubeGeo, pipeOrangeMat, outlineMat, 1.08);
      machine.add(tube);

      for (const cy of [2.0, 1.45, 0.9]) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.018, 8, 16), pipeRingMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(side * 1.24, cy, -0.02);
        machine.add(collar);
      }
    }

    // 9. Clean Rear Cooling Panel (so 360° spin looks great too!)
    const rearPanelGeo = new THREE.BoxGeometry(1.48, 1.98, 0.04);
    const rearPanel = createToonMeshWithOutline(rearPanelGeo, bodySlateMat, outlineMat, 1.02);
    rearPanel.position.set(0, 1.45, -0.57);
    machine.add(rearPanel);

    const rearFanShroud = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.036, 10, 24), fanRingMat);
    rearFanShroud.position.set(0, 1.78, -0.61);
    machine.add(rearFanShroud);

    const rearFan = buildAnimeFan(chassisDarkMat, fanBladeMat, orangeAccentMat, outlineMat);
    rearFan.scale.setScalar(1.22);
    rearFan.position.set(0, 1.78, -0.6);
    rearFan.rotation.y = Math.PI;
    machine.add(rearFan);

    // 10. Sculpted Anime Top Crown Cap + Chunky Status Halo + MasterFX Orange Ears/Crest
    const crownShape = createRoundedRectShape(2.06, 1.48, 0.22);
    const crownGeo = new THREE.ExtrudeGeometry(crownShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    crownGeo.rotateX(Math.PI / 2);
    const crown = createToonMeshWithOutline(crownGeo, bodyPearlMat, outlineMat, 1.028);
    crown.position.y = 2.83;
    machine.add(crown);

    const crownHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.036, 10, 32),
      statusHaloMat
    );
    crownHalo.rotation.x = Math.PI / 2;
    crownHalo.position.set(0, 2.88, 0);
    machine.add(crownHalo);

    const domeGeo = new THREE.CylinderGeometry(0.38, 0.46, 0.14, 18);
    const dome = createToonMeshWithOutline(domeGeo, chassisDarkMat, outlineMat, 1.05);
    dome.position.set(0, 2.91, 0);
    machine.add(dome);

    // Cute bold orange chevron antenna crest on top
    const crestLeft = createToonMeshWithOutline(
      new THREE.BoxGeometry(0.32, 0.075, 0.1),
      orangeAccentMat,
      outlineMat,
      1.07
    );
    crestLeft.position.set(-0.11, 3.04, 0);
    crestLeft.rotation.z = 0.42;
    machine.add(crestLeft);

    const crestRight = createToonMeshWithOutline(
      new THREE.BoxGeometry(0.32, 0.075, 0.1),
      orangeAccentMat,
      outlineMat,
      1.07
    );
    crestRight.position.set(0.11, 3.04, 0);
    crestRight.rotation.z = -0.42;
    machine.add(crestRight);

    // Dynamic State Values
    let targetFanSpeed = 3.0;
    let currentFanSpeed = 3.0;
    let targetStatusHex: number = STATUS_HEX.emerald;
    let targetPipeHex: number = STATUS_HEX.emeraldBright;
    let targetBladeHexes: number[] = [
      STATUS_HEX.emerald,
      STATUS_HEX.emerald,
      STATUS_HEX.emerald,
      STATUS_HEX.emerald,
    ];

    const applyTheme = (mode: ThemeMode) => {
      if (mode === 'light') {
        outlineMat.color.setHex(0x1e293b);
        bodyPearlMat.color.setHex(0xf1f5f9);
        shadowMat.opacity = 0.9;
      } else {
        outlineMat.color.setHex(0x05070c);
        bodyPearlMat.color.setHex(0xdbe4f0);
        shadowMat.opacity = 0.45;
      }
    };

    const applyVpsProps = (p: VpsMachine3DProps) => {
      const state = resolveOverallState(p);
      drawOledScreen(oledCanvas, p, state);
      oledTex.needsUpdate = true;

      if (state === 'optimal') {
        targetStatusHex = STATUS_HEX.emerald;
        targetPipeHex = STATUS_HEX.emeraldBright;
      } else if (state === 'warning') {
        targetStatusHex = p.hasExecutionError ? STATUS_HEX.orange : STATUS_HEX.amber;
        targetPipeHex = STATUS_HEX.amber;
      } else if (state === 'error') {
        targetStatusHex = STATUS_HEX.crimson;
        targetPipeHex = STATUS_HEX.crimson;
      } else {
        targetStatusHex = STATUS_HEX.slate;
        targetPipeHex = STATUS_HEX.slate;
      }

      const cpuNorm =
        typeof p.cpuUsagePct === 'number' && Number.isFinite(p.cpuUsagePct)
          ? Math.max(0, Math.min(1, p.cpuUsagePct / 100))
          : 0.25;
      targetFanSpeed = p.vpsRunning ? 2.6 + cpuNorm * 5.8 : 0;

      targetBladeHexes = [
        p.vpsRunning ? STATUS_HEX.emerald : STATUS_HEX.crimson,
        p.mtStatus === 'connected'
          ? STATUS_HEX.emerald
          : p.mtStatus === 'reconnecting'
            ? STATUS_HEX.amber
            : STATUS_HEX.crimson,
        p.marketFeedStatus === 'live'
          ? STATUS_HEX.cyan
          : p.marketFeedStatus === 'stale'
            ? STATUS_HEX.amber
            : STATUS_HEX.crimson,
        p.autoTradeEnabled && p.scannerRunning
          ? p.hasExecutionError
            ? STATUS_HEX.orange
            : STATUS_HEX.emeraldBright
          : STATUS_HEX.slate,
      ];

      // Immediately snap LEDs on prop change so even while paused it's visually accurate
      statusHaloMat.color.setHex(targetStatusHex);
      fanRingMat.color.setHex(targetPipeHex);
      pipeRingMat.color.setHex(targetPipeHex);
      for (let i = 0; i < 4; i++) {
        bladeLedMats[i].color.setHex(targetBladeHexes[i]);
      }
      renderer.render(scene, camera);
    };

    updateVisualStateRef.current = applyVpsProps;
    updateThemeRef.current = applyTheme;

    applyTheme(themeRef.current);
    applyVpsProps(propsRef.current);

    // Responsive ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(240, Math.round(entry.contentRect.width));
      const h = Math.max(240, Math.round(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      renderer.render(scene, camera);
    });
    resizeObserver.observe(mountEl);

    // Auto-pause animation when scrolled off-screen or tab is hidden (0% CPU/GPU idle!)
    let isVisible = true;
    let isTabActive = !document.hidden;
    let disposed = false;
    let rafId = 0;
    let lastTs = performance.now();

    const startLoop = () => {
      if (disposed || rafId !== 0 || !isVisible || !isTabActive) return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = () => {
      rafId = 0;
      if (disposed || !isVisible || !isTabActive) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      controls.update();

      // Smooth fan spin reflecting live CPU/running state
      currentFanSpeed = THREE.MathUtils.damp(currentFanSpeed, targetFanSpeed, 3.0, dt);
      leftFan.rotation.z -= currentFanSpeed * dt;
      rightFan.rotation.z += currentFanSpeed * dt;
      rearFan.rotation.z -= currentFanSpeed * 0.75 * dt;

      // Soft color transition for status LEDs
      _targetColor.setHex(targetStatusHex);
      statusHaloMat.color.lerp(_targetColor, 1 - Math.exp(-5 * dt));

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        if (isVisible && isTabActive) startLoop();
        else stopLoop();
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(observeEl);

    const onVisibilityChange = () => {
      isTabActive = !document.hidden;
      if (isVisible && isTabActive) startLoop();
      else stopLoop();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    startLoop();

    return () => {
      disposed = true;
      stopLoop();
      updateVisualStateRef.current = null;
      updateThemeRef.current = null;
      if (resumeRotateTimer !== null) window.clearTimeout(resumeRotateTimer);
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      controls.dispose();

      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      scene.traverse((obj) => {
        const geo = (obj as THREE.Mesh).geometry;
        if (geo && !disposedGeos.has(geo)) {
          disposedGeos.add(geo);
          geo.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) {
          mat.forEach((m) => {
            if (!disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          });
        } else if (mat && !disposedMats.has(mat)) {
          disposedMats.add(mat);
          mat.dispose();
        }
      });

      toonMap.dispose();
      shadowTex.dispose();
      oledTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
    };
  }, []);

  const badgeConfig =
    overallState === 'optimal'
      ? {
          label: 'ONLINE 24/7',
          cls: 'border-[#089981]/35 bg-[#089981]/10 text-[#059669] dark:text-[#34d399]',
        }
      : overallState === 'warning'
        ? {
            label: props.hasExecutionError ? 'ERROR EKSEKUSI' : 'RECONNECTING',
            cls: 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]',
          }
        : overallState === 'error'
          ? {
              label: 'KONEKSI ALERT',
              cls: 'border-[#dc2626]/35 bg-[#dc2626]/10 text-[#dc2626] dark:text-[#f87171]',
            }
          : {
              label: 'OFFLINE',
              cls: 'border-[#737373]/30 bg-[#737373]/10 text-[#525252] dark:text-[#a3a3a3]',
            };

  return (
    <section
      ref={containerRef}
      aria-label="Visualisasi 3D Mesin VPS MasterFX"
      className="relative w-full bg-white dark:bg-transparent flex flex-col gap-1"
    >
      {/* Clean Header Row ABOVE the 3D Box (Zero overlap with the 3D machine!) */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <div className="text-[10px] font-mono-num font-black tracking-[0.14em] uppercase text-[#ea580c] dark:text-[#fb923c] leading-none">
            MFX-Q24
          </div>
          <div className="text-[13px] font-sans font-black tracking-tight text-[#131722] dark:text-[#f1f5f9] mt-0.5 truncate">
            {props.host}
          </div>
        </div>

        <span
          className={`px-2.5 py-1 rounded-lg border text-[9.5px] font-mono-num font-extrabold uppercase tracking-wider shrink-0 whitespace-nowrap ${badgeConfig.cls}`}
        >
          {badgeConfig.label}
        </span>
      </div>

      {/* Pure Transparent Three.js Box Sitting Directly on White */}
      <div
        ref={mountRef}
        className="w-full h-[290px] sm:h-[340px] cursor-grab active:cursor-grabbing select-none"
      />
    </section>
  );
};
