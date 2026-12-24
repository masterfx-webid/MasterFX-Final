import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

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

const _tempColor = new THREE.Color();
const _targetColor = new THREE.Color();
const _dummy = new THREE.Object3D();

const STATUS_HEX = {
  emerald: 0x10b981,
  emeraldBright: 0x34d399,
  amber: 0xf59e0b,
  orange: 0xea580c,
  crimson: 0xef4444,
  cyan: 0x06b6d4,
  slate: 0x475569,
} as const;

function detectThemeMode(): ThemeMode {
  if (typeof document === 'undefined') return 'light';
  const el = document.documentElement;
  const attr = el.getAttribute('data-theme');
  if (attr === 'black' || el.classList.contains('black')) return 'black';
  if (attr === 'dark' || el.classList.contains('dark')) return 'dark';
  return 'light';
}

function detectSoftwareGl(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererStr = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return true;
  }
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

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8b929d';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y++) {
      const n = Math.sin(y * 12.9898) * 43758.5453;
      const frac = n - Math.floor(n);
      const v = Math.round(128 + (frac - 0.5) * 26);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(0, y, 512, 1);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < 420; i++) {
      const x = ((i * 73) % 512);
      const y = ((i * 197) % 512);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 48 + (i % 60), y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createLouverGrilleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#181c24';
    ctx.fillRect(0, 0, 512, 128);
    // Machined horizontal louver slots
    for (let row = 0; row < 5; row++) {
      const y = 14 + row * 22;
      ctx.fillStyle = '#07090d';
      ctx.fillRect(16, y, 480, 12);
      ctx.fillStyle = '#2d3442';
      ctx.fillRect(16, y + 12, 480, 2);
    }
    // Vertical hex rib accents
    ctx.fillStyle = '#222834';
    for (let x = 84; x < 460; x += 84) {
      ctx.fillRect(x, 8, 6, 112);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 248);
    grad.addColorStop(0, 'rgba(10, 14, 24, 0.56)');
    grad.addColorStop(0.45, 'rgba(10, 14, 24, 0.28)');
    grad.addColorStop(0.75, 'rgba(10, 14, 24, 0.08)');
    grad.addColorStop(1, 'rgba(10, 14, 24, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFloorRingTexture(isDark: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    const cx = 256;
    const cy = 256;
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(19,23,34,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 232, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = isDark ? 'rgba(234,88,12,0.28)' : 'rgba(234,88,12,0.34)';
    ctx.lineWidth = 3;
    ctx.setLineDash([18, 12]);
    ctx.beginPath();
    ctx.arc(cx, cy, 212, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(19,23,34,0.08)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const r0 = i % 3 === 0 ? 186 : 194;
      const r1 = 202;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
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

function drawOledScreen(canvas: HTMLCanvasElement, props: VpsMachine3DProps, state: OverallState): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;

  // Deep matte OLED base
  ctx.fillStyle = '#06090f';
  ctx.fillRect(0, 0, W, H);

  // Subtle diagnostic grid lines
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let x = 28; x < W; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 28; y < H; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  const accent =
    state === 'optimal'
      ? '#10b981'
      : state === 'warning'
        ? props.hasExecutionError
          ? '#f97316'
          : '#f59e0b'
        : state === 'error'
          ? '#ef4444'
          : '#64748b';

  // Top accent bar
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 6);

  // Left Column: Brand + Host + MT + Bottom Mini Telemetry Strip
  ctx.font = '900 28px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('MASTER', 22, 42);
  const masterW = ctx.measureText('MASTER').width;
  ctx.fillStyle = '#ea580c';
  ctx.fillText('FX', 22 + masterW + 2, 42);

  ctx.font = 'bold 12px monospace';
  ctx.fillStyle = '#64748b';
  ctx.fillText('MFX-Q24', 22 + masterW + 46, 39);

  // Host IP
  ctx.font = 'bold 18px monospace';
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(props.host.slice(0, 24), 22, 74);

  // MT Account Line
  ctx.font = 'bold 15px monospace';
  ctx.fillStyle =
    props.mtStatus === 'connected'
      ? '#34d399'
      : props.mtStatus === 'reconnecting'
        ? '#fbbf24'
        : '#f87171';
  const mtText = props.mtAccountNumber
    ? `${(props.mtPlatform || 'mt5').toUpperCase()} #${props.mtAccountNumber} · ${props.mtStatus.toUpperCase()}`
    : `${(props.mtPlatform || 'mt5').toUpperCase()} ${props.mtStatus.toUpperCase()}`;
  ctx.fillText(mtText.slice(0, 30), 22, 99);

  // Bottom mini telemetry strip on left column
  ctx.fillStyle = 'rgba(255,255,255,0.055)';
  drawRoundedRect(ctx, 20, 118, 304, 62, 8);
  ctx.fill();

  ctx.font = 'bold 11px monospace';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('UPTIME', 32, 138);
  ctx.fillText('AUTO', 120, 138);
  ctx.fillText('FEED', 186, 138);
  ctx.fillText('TICK', 248, 138);

  ctx.font = 'bold 14px monospace';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(props.uptimeLabel.slice(0, 8), 32, 162);
  ctx.fillStyle = props.autoTradeEnabled ? '#34d399' : '#94a3b8';
  ctx.fillText(props.autoTradeEnabled ? 'ARMED' : 'OFF', 120, 162);
  ctx.fillStyle =
    props.marketFeedStatus === 'live'
      ? '#38bdf8'
      : props.marketFeedStatus === 'stale'
        ? '#fbbf24'
        : '#f87171';
  ctx.fillText(props.marketFeedStatus.slice(0, 5).toUpperCase(), 186, 162);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(props.lastTickLabel.slice(0, 8), 248, 162);

  // Vertical divider between left & right columns
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(342, 20);
  ctx.lineTo(342, H - 20);
  ctx.stroke();

  // Right Column: Status Badge + CPU/RAM Bars + Execution/Scanner Status
  const badgeText =
    state === 'optimal'
      ? 'ONLINE 24/7'
      : state === 'warning'
        ? props.hasExecutionError
          ? 'WARN · EXEC ERR'
          : 'RECONNECTING'
        : state === 'error'
          ? 'CONN ALERT'
          : 'STOPPED';
  ctx.font = 'bold 14px monospace';
  const bw = Math.min(296, ctx.measureText(badgeText).width + 24);
  ctx.fillStyle = `${accent}26`;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, W - bw - 22, 20, bw, 30, 7);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.fillText(badgeText, W - bw - 10, 40);

  // CPU & RAM Bars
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
    const bx = 362;
    const barW = W - bx - 22;
    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(label, bx, y);
    ctx.fillStyle = '#f8fafc';
    const pctText = `${Math.round(pct)}%`;
    ctx.fillText(pctText, W - 22 - ctx.measureText(pctText).width, y);

    const by = y + 7;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    drawRoundedRect(ctx, bx, by, barW, 12, 6);
    ctx.fill();

    ctx.fillStyle = barColor;
    drawRoundedRect(ctx, bx, by, Math.max(8, (barW * pct) / 100), 12, 6);
    ctx.fill();
  };

  drawBar('CPU LOAD', cpuVal, 76, cpuVal > 80 ? '#ef4444' : cpuVal > 55 ? '#f59e0b' : '#10b981');
  drawBar('MEMORY', ramVal, 120, ramVal > 85 ? '#ef4444' : '#38bdf8');

  // Footer strip on right column (Scanner / Error status)
  ctx.fillStyle = props.hasExecutionError ? 'rgba(239,68,68,0.18)' : 'rgba(16,185,129,0.12)';
  drawRoundedRect(ctx, 362, 150, W - 384, 30, 6);
  ctx.fill();

  ctx.font = 'bold 12px monospace';
  if (props.hasExecutionError) {
    ctx.fillStyle = '#fca5a5';
    const errPreview = (props.executionErrorText || 'Execution error detected').replace(/\s+/g, ' ').slice(0, 32);
    ctx.fillText(`ERR: ${errPreview}`, 372, 169);
  } else {
    ctx.fillStyle = props.scannerRunning ? '#6ee7b7' : '#94a3b8';
    const scanLabel = props.scannerRunning
      ? `SCANNER ACTIVE · ${props.activeSignalCount} SIG`
      : 'SCANNER STANDBY';
    ctx.fillText(scanLabel, 372, 169);
  }

  if (props.hasExecutionError) {
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(0, H - 5, W, 5);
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

function buildTurbineImpeller(
  hubMat: THREE.Material,
  bladeMat: THREE.Material,
  rimMat: THREE.Material
): THREE.Group {
  const fan = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.08, 24), hubMat);
  hub.rotation.x = Math.PI / 2;
  fan.add(hub);

  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.095, 20), rimMat);
  cap.rotation.x = Math.PI / 2;
  fan.add(cap);

  const bladeGeo = new THREE.BoxGeometry(0.24, 0.075, 0.018);
  const bladeCount = 7;
  for (let i = 0; i < bladeCount; i++) {
    const angle = (i / bladeCount) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.z = angle;
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    blade.position.set(0.19, 0, 0);
    blade.rotation.x = 0.52;
    pivot.add(blade);
    fan.add(pivot);
  }
  return fan;
}

export const VpsMachine3D: React.FC<VpsMachine3DProps> = (props) => {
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
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const initialTheme = themeRef.current;
    const width = Math.max(240, container.clientWidth);
    const height = Math.max(220, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'pan-y';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 40);
    camera.position.set(3.35, 2.45, 5.45);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.5, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.enableZoom = false;
    controls.minPolarAngle = Math.PI * 0.22;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.autoRotate = !isSoftwareGl;
    controls.autoRotateSpeed = 0.85;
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
      if (!isSoftwareGl) {
        if (resumeRotateTimer !== null) window.clearTimeout(resumeRotateTimer);
        resumeRotateTimer = window.setTimeout(() => {
          if (!userInteracting) controls.autoRotate = true;
        }, 3200);
      }
    });

    // Balanced warm/cool studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0xdce8f7, 0x3b3532, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e8, 2.35);
    keyLight.position.set(4.5, 7.2, 5.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 20;
      keyLight.shadow.camera.left = -3.4;
      keyLight.shadow.camera.right = 3.4;
      keyLight.shadow.camera.top = 4.2;
      keyLight.shadow.camera.bottom = -1.2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xa5c8ff, 0.85);
    fillLight.position.set(-4.8, 3.2, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(STATUS_HEX.emerald, 1.35);
    rimLight.position.set(-1.5, 4.0, -4.8);
    scene.add(rimLight);

    const chamberLight = new THREE.PointLight(STATUS_HEX.emeraldBright, 2.2, 3.4, 2);
    chamberLight.position.set(0, 2.35, 0.55);
    scene.add(chamberLight);

    // Procedural Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const brushedTex = createBrushedMetalTexture();
    brushedTex.anisotropy = maxAniso;
    const grilleTex = createLouverGrilleTexture();
    grilleTex.anisotropy = maxAniso;
    const contactShadowTex = createContactShadowTexture();
    const floorRingDarkTex = createFloorRingTexture(true);
    const floorRingLightTex = createFloorRingTexture(false);
    floorRingDarkTex.anisotropy = maxAniso;
    floorRingLightTex.anisotropy = maxAniso;

    const oledCanvas = document.createElement('canvas');
    oledCanvas.width = 682;
    oledCanvas.height = 200;
    const oledTex = new THREE.CanvasTexture(oledCanvas);
    oledTex.colorSpace = THREE.SRGBColorSpace;
    oledTex.anisotropy = maxAniso;

    // Shared PBR Materials
    const brushedTitaniumMat = new THREE.MeshPhysicalMaterial({
      color: 0xbac2ce,
      map: brushedTex,
      metalness: 0.9,
      roughness: 0.24,
      anisotropy: 0.65,
      anisotropyRotation: 0,
      clearcoat: 0.2,
      clearcoatRoughness: 0.25,
    });
    const darkAnodizedMat = new THREE.MeshStandardMaterial({
      color: 0x1c212c,
      metalness: 0.72,
      roughness: 0.36,
    });
    const matteCoreMat = new THREE.MeshStandardMaterial({
      color: 0x11151d,
      metalness: 0.32,
      roughness: 0.72,
    });
    const orangeAccentMat = new THREE.MeshPhysicalMaterial({
      color: 0xea580c,
      metalness: 0.78,
      roughness: 0.22,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
    });
    const copperPipeMat = new THREE.MeshStandardMaterial({
      color: 0xd97742,
      metalness: 0.92,
      roughness: 0.2,
    });
    const rubberFootMat = new THREE.MeshStandardMaterial({
      color: 0x14171d,
      metalness: 0.08,
      roughness: 0.92,
    });
    const grilleMat = new THREE.MeshStandardMaterial({
      map: grilleTex,
      metalness: 0.55,
      roughness: 0.52,
    });
    const oledMat = new THREE.MeshStandardMaterial({
      map: oledTex,
      emissiveMap: oledTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.88,
      roughness: 0.18,
      metalness: 0.1,
    });
    const glassVisorMat = new THREE.MeshPhysicalMaterial({
      color: 0x1a2638,
      metalness: 0.05,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: isSoftwareGl ? 0.34 : 0.42,
      transmission: isSoftwareGl ? 0 : 0.35,
      thickness: 0.15,
      ior: 1.5,
      depthWrite: false,
    });

    const crownLedMat = new THREE.MeshStandardMaterial({
      color: STATUS_HEX.emerald,
      emissive: STATUS_HEX.emerald,
      emissiveIntensity: 2.2,
      roughness: 0.2,
      metalness: 0.1,
    });
    const pipeCollarMat = new THREE.MeshStandardMaterial({
      color: STATUS_HEX.emeraldBright,
      emissive: STATUS_HEX.emeraldBright,
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.3,
    });
    const bladeLedMats = [
      new THREE.MeshStandardMaterial({ color: STATUS_HEX.emerald, emissive: STATUS_HEX.emerald, emissiveIntensity: 2.0, roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ color: STATUS_HEX.emerald, emissive: STATUS_HEX.emerald, emissiveIntensity: 2.0, roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ color: STATUS_HEX.emerald, emissive: STATUS_HEX.emerald, emissiveIntensity: 2.0, roughness: 0.25 }),
      new THREE.MeshStandardMaterial({ color: STATUS_HEX.emerald, emissive: STATUS_HEX.emerald, emissiveIntensity: 2.0, roughness: 0.25 }),
    ];
    const fanRimMat = new THREE.MeshStandardMaterial({
      color: STATUS_HEX.emeraldBright,
      emissive: STATUS_HEX.emeraldBright,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.4,
    });

    // Grounded Stage (contact shadow + telemetry floor ring)
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4.9, 4.9),
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: initialTheme === 'light' ? 0.55 : 0.72,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.004;
    scene.add(shadowPlane);

    const floorRingMat = new THREE.MeshBasicMaterial({
      map: initialTheme === 'light' ? floorRingLightTex : floorRingDarkTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const floorRing = new THREE.Mesh(new THREE.PlaneGeometry(4.25, 4.25), floorRingMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 0.008;
    scene.add(floorRing);

    // MasterFX VPS Quantum-Blade Tower Group (bottom-center pivot at y = 0)
    const machine = new THREE.Group();
    scene.add(machine);

    // 1. Isolation feet (flush at y = 0)
    const footGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.09, 20);
    const footPositions: Array<[number, number]> = [
      [-0.84, -0.58],
      [0.84, -0.58],
      [-0.84, 0.58],
      [0.84, 0.58],
    ];
    for (const [fx, fz] of footPositions) {
      const foot = new THREE.Mesh(footGeo, rubberFootMat);
      foot.position.set(fx, 0.045, fz);
      foot.castShadow = !isSoftwareGl;
      machine.add(foot);
    }

    // 2. Beveled pedestal plinth deck
    const plinthShape = createRoundedRectShape(2.26, 1.66, 0.22);
    const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.035,
      bevelSegments: 3,
    });
    plinthGeo.rotateX(Math.PI / 2);
    const plinth = new THREE.Mesh(plinthGeo, darkAnodizedMat);
    plinth.position.y = 0.265;
    plinth.castShadow = !isSoftwareGl;
    plinth.receiveShadow = !isSoftwareGl;
    machine.add(plinth);

    // Underglow rim collar around plinth
    const underglowGeo = new THREE.ExtrudeGeometry(createRoundedRectShape(2.14, 1.54, 0.18), {
      depth: 0.025,
      bevelEnabled: false,
    });
    underglowGeo.rotateX(Math.PI / 2);
    const underglow = new THREE.Mesh(underglowGeo, crownLedMat);
    underglow.position.y = 0.292;
    machine.add(underglow);

    // 3. Recessed matte graphite core tower
    const coreMesh = new THREE.Mesh(new THREE.BoxGeometry(1.78, 2.38, 1.18), matteCoreMat);
    coreMesh.position.set(0, 1.48, 0);
    coreMesh.castShadow = !isSoftwareGl;
    coreMesh.receiveShadow = !isSoftwareGl;
    machine.add(coreMesh);

    // 4. Sculpted brushed titanium side pillars (4 vertical corner frames)
    const pillarShape = createRoundedRectShape(0.24, 1.38, 0.08);
    const pillarGeo = new THREE.ExtrudeGeometry(pillarShape, {
      depth: 2.52,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 3,
    });
    pillarGeo.rotateX(Math.PI / 2);
    const leftPillar = new THREE.Mesh(pillarGeo, brushedTitaniumMat);
    leftPillar.position.set(-0.98, 2.74, 0);
    leftPillar.castShadow = !isSoftwareGl;
    leftPillar.receiveShadow = !isSoftwareGl;
    machine.add(leftPillar);

    const rightPillar = new THREE.Mesh(pillarGeo, brushedTitaniumMat);
    rightPillar.position.set(0.98, 2.74, 0);
    rightPillar.castShadow = !isSoftwareGl;
    rightPillar.receiveShadow = !isSoftwareGl;
    machine.add(rightPillar);

    // Signature MasterFX orange anodized corner bevel trim strips
    const trimGeo = new THREE.BoxGeometry(0.038, 2.42, 0.045);
    const trimCoords: Array<[number, number]> = [
      [-1.12, 0.65],
      [1.12, 0.65],
      [-1.12, -0.65],
      [1.12, -0.65],
    ];
    for (const [tx, tz] of trimCoords) {
      const trim = new THREE.Mesh(trimGeo, orangeAccentMat);
      trim.position.set(tx, 1.48, tz);
      machine.add(trim);
    }

    // 5. Four Hot-Swap Compute Blade Bays (lower half: y = 0.46 .. 1.36)
    const bladeBayGeo = new THREE.BoxGeometry(1.66, 0.22, 0.14);
    const handleGeo = new THREE.BoxGeometry(0.32, 0.042, 0.055);
    const ledStripGeo = new THREE.BoxGeometry(0.72, 0.024, 0.025);

    for (let i = 0; i < 4; i++) {
      const by = 0.46 + i * 0.265;
      const blade = new THREE.Mesh(bladeBayGeo, darkAnodizedMat);
      blade.position.set(0, by, 0.56);
      blade.castShadow = !isSoftwareGl;
      machine.add(blade);

      // Louver intake face
      const grille = new THREE.Mesh(new THREE.PlaneGeometry(1.06, 0.15), grilleMat);
      grille.position.set(0.24, by, 0.632);
      machine.add(grille);

      // Pull latch handle on left
      const handle = new THREE.Mesh(handleGeo, i === 0 ? orangeAccentMat : brushedTitaniumMat);
      handle.position.set(-0.56, by, 0.648);
      machine.add(handle);

      // Subsystem status LED bar across bottom bevel of each blade
      const led = new THREE.Mesh(ledStripGeo, bladeLedMats[i]);
      led.position.set(0.24, by - 0.09, 0.632);
      machine.add(led);
    }

    // 6. Middle Band: Recessed Angled OLED Telemetry Console (y = 1.42 .. 1.92)
    const oledMount = new THREE.Group();
    oledMount.position.set(0, 1.67, 0.61);
    oledMount.rotation.x = -0.1;
    machine.add(oledMount);

    const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.5, 0.08), darkAnodizedMat);
    oledMount.add(bezel);
    const oledPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.44), oledMat);
    oledPlane.position.z = 0.042;
    oledMount.add(oledPlane);

    // Orange top trim accent bar on OLED bezel
    const bezelTrim = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.022, 0.092), orangeAccentMat);
    bezelTrim.position.set(0, 0.258, 0.004);
    oledMount.add(bezelTrim);

    // 7. Upper Chamber: Twin Exposed Cooling Turbines + Smoked Glass Visor (y = 1.99 .. 2.71)
    const cavityBack = new THREE.Mesh(new THREE.PlaneGeometry(1.62, 0.72), matteCoreMat);
    cavityBack.position.set(0, 2.35, 0.44);
    machine.add(cavityBack);

    // Turbine shroud rings
    const shroudGeo = new THREE.TorusGeometry(0.27, 0.026, 12, 32);
    const leftShroud = new THREE.Mesh(shroudGeo, fanRimMat);
    leftShroud.position.set(-0.39, 2.35, 0.52);
    machine.add(leftShroud);

    const rightShroud = new THREE.Mesh(shroudGeo, fanRimMat);
    rightShroud.position.set(0.39, 2.35, 0.52);
    machine.add(rightShroud);

    const leftFan = buildTurbineImpeller(darkAnodizedMat, brushedTitaniumMat, fanRimMat);
    leftFan.scale.setScalar(0.88);
    leftFan.position.set(-0.39, 2.35, 0.51);
    machine.add(leftFan);

    const rightFan = buildTurbineImpeller(darkAnodizedMat, brushedTitaniumMat, fanRimMat);
    rightFan.scale.setScalar(0.88);
    rightFan.position.set(0.39, 2.35, 0.51);
    machine.add(rightFan);

    // Smoked optical glass security visor in front of turbines
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.72, 0.036), glassVisorMat);
    visor.position.set(0, 2.35, 0.63);
    visor.renderOrder = 4;
    machine.add(visor);

    // 7. Side Heat-Sink Fin Stack (InstancedMesh for crisp silhouette & low draw calls)
    const finGeo = new THREE.BoxGeometry(0.08, 0.035, 0.86);
    const finsPerSide = 22;
    const finMesh = new THREE.InstancedMesh(finGeo, brushedTitaniumMat, finsPerSide * 2);
    let finIdx = 0;
    for (let side of [-1, 1]) {
      for (let i = 0; i < finsPerSide; i++) {
        _dummy.position.set(side * 1.135, 0.52 + i * 0.095, 0);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        finMesh.setMatrixAt(finIdx++, _dummy.matrix);
      }
    }
    finMesh.instanceMatrix.needsUpdate = true;
    finMesh.computeBoundingSphere();
    machine.add(finMesh);

    // 8. Curved Liquid-Cooling Manifold Tubes (TubeGeometry) arching on both flanks
    for (const side of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.72, 2.74, 0.14),
        new THREE.Vector3(side * 1.05, 2.92, 0.06),
        new THREE.Vector3(side * 1.27, 2.35, -0.04),
        new THREE.Vector3(side * 1.25, 1.08, -0.06),
        new THREE.Vector3(side * 1.04, 0.58, -0.08),
      ]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.042, 12, false), copperPipeMat);
      machine.add(tube);

      // Glowing thermal collar rings around manifolds
      for (const cy of [2.15, 1.5, 0.85]) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.014, 10, 20), pipeCollarMat);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(side * 1.26, cy, -0.05);
        machine.add(collar);
      }
    }

    // 9. Rear Radiator / Exhaust Grille Panel (looks awesome when rotated 360°!)
    const rearGrille = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 2.08), grilleMat);
    rearGrille.position.set(0, 1.48, -0.595);
    rearGrille.rotation.y = Math.PI;
    machine.add(rearGrille);

    const rearFan = buildTurbineImpeller(darkAnodizedMat, brushedTitaniumMat, fanRimMat);
    rearFan.position.set(0, 1.88, -0.62);
    rearFan.rotation.y = Math.PI;
    machine.add(rearFan);

    // 10. Sculpted Top Crown Cap + 360° Status Halo Ring
    const crownShape = createRoundedRectShape(2.18, 1.52, 0.2);
    const crownGeo = new THREE.ExtrudeGeometry(crownShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.035,
      bevelSegments: 3,
    });
    crownGeo.rotateX(Math.PI / 2);
    const crown = new THREE.Mesh(crownGeo, darkAnodizedMat);
    crown.position.y = 2.94;
    crown.castShadow = !isSoftwareGl;
    machine.add(crown);

    // Glowing recessed crown status halo ring
    const crownHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.028, 14, 56),
      crownLedMat
    );
    crownHalo.rotation.x = Math.PI / 2;
    crownHalo.position.set(0, 2.985, 0);
    machine.add(crownHalo);

    // Sculpted inner machined dome hub + MasterFX orange chevron crest
    const crownHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.54, 0.12, 32),
      brushedTitaniumMat
    );
    crownHub.position.set(0, 3.01, 0);
    machine.add(crownHub);

    const crestLeft = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.1), orangeAccentMat);
    crestLeft.position.set(-0.1, 3.09, 0.04);
    crestLeft.rotation.z = 0.42;
    machine.add(crestLeft);

    const crestRight = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.06, 0.1), orangeAccentMat);
    crestRight.position.set(0.1, 3.09, -0.04);
    crestRight.rotation.z = -0.42;
    machine.add(crestRight);

    // 11. Chassis Hex Bolts (InstancedMesh)
    const boltGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.028, 6);
    boltGeo.rotateX(Math.PI / 2);
    const boltPositions: Array<[number, number, number]> = [
      [-0.98, 2.66, 0.72],
      [0.98, 2.66, 0.72],
      [-0.98, 0.36, 0.72],
      [0.98, 0.36, 0.72],
      [-0.98, 1.5, 0.72],
      [0.98, 1.5, 0.72],
      [-0.98, 2.66, -0.72],
      [0.98, 2.66, -0.72],
      [-0.98, 0.36, -0.72],
      [0.98, 0.36, -0.72],
      [-0.98, 1.5, -0.72],
      [0.98, 1.5, -0.72],
    ];
    const bolts = new THREE.InstancedMesh(boltGeo, brushedTitaniumMat, boltPositions.length);
    boltPositions.forEach(([x, y, z], idx) => {
      _dummy.position.set(x, y, z);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      bolts.setMatrixAt(idx, _dummy.matrix);
    });
    bolts.instanceMatrix.needsUpdate = true;
    bolts.computeBoundingSphere();
    machine.add(bolts);

    // 12. Orbiting Data-Flow Pips around the base ring (InstancedMesh)
    const pipCount = 12;
    const pipMat = new THREE.MeshBasicMaterial({ color: STATUS_HEX.emeraldBright });
    const pipMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.036, 0), pipMat, pipCount);
    pipMesh.frustumCulled = false;
    scene.add(pipMesh);

    // Dynamic State Machine
    let targetFanSpeed = 3.2;
    let currentFanSpeed = 3.2;
    let targetCrownHex: number = STATUS_HEX.emerald;
    let targetPipeHex: number = STATUS_HEX.emeraldBright;
    let targetBladeHexes: number[] = [
      STATUS_HEX.emerald,
      STATUS_HEX.emerald,
      STATUS_HEX.emerald,
      STATUS_HEX.emerald,
    ];
    let targetPipHex: number = STATUS_HEX.emeraldBright;
    let pipsActive = true;

    const applyTheme = (mode: ThemeMode) => {
      if (mode === 'light') {
        hemiLight.color.setHex(0xeef4fb);
        hemiLight.groundColor.setHex(0x8891a0);
        hemiLight.intensity = 1.05;
        (shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.52;
        floorRingMat.map = floorRingLightTex;
        floorRingMat.needsUpdate = true;
        brushedTitaniumMat.color.setHex(0xb8c1ce);
      } else if (mode === 'black') {
        hemiLight.color.setHex(0xc8daf0);
        hemiLight.groundColor.setHex(0x161920);
        hemiLight.intensity = 0.85;
        (shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.78;
        floorRingMat.map = floorRingDarkTex;
        floorRingMat.needsUpdate = true;
        brushedTitaniumMat.color.setHex(0xc8d0db);
      } else {
        hemiLight.color.setHex(0xd4e2f4);
        hemiLight.groundColor.setHex(0x232834);
        hemiLight.intensity = 0.92;
        (shadowPlane.material as THREE.MeshBasicMaterial).opacity = 0.7;
        floorRingMat.map = floorRingDarkTex;
        floorRingMat.needsUpdate = true;
        brushedTitaniumMat.color.setHex(0xc2cbd7);
      }
    };

    const applyVpsProps = (p: VpsMachine3DProps) => {
      const state = resolveOverallState(p);
      drawOledScreen(oledCanvas, p, state);
      oledTex.needsUpdate = true;

      if (state === 'optimal') {
        targetCrownHex = STATUS_HEX.emerald;
        targetPipeHex = STATUS_HEX.emeraldBright;
        targetPipHex = STATUS_HEX.emeraldBright;
        pipsActive = true;
      } else if (state === 'warning') {
        targetCrownHex = p.hasExecutionError ? STATUS_HEX.orange : STATUS_HEX.amber;
        targetPipeHex = STATUS_HEX.amber;
        targetPipHex = STATUS_HEX.amber;
        pipsActive = p.vpsRunning;
      } else if (state === 'error') {
        targetCrownHex = STATUS_HEX.crimson;
        targetPipeHex = STATUS_HEX.crimson;
        targetPipHex = STATUS_HEX.crimson;
        pipsActive = false;
      } else {
        targetCrownHex = STATUS_HEX.slate;
        targetPipeHex = STATUS_HEX.slate;
        targetPipHex = STATUS_HEX.slate;
        pipsActive = false;
      }

      const cpuNorm =
        typeof p.cpuUsagePct === 'number' && Number.isFinite(p.cpuUsagePct)
          ? Math.max(0, Math.min(1, p.cpuUsagePct / 100))
          : 0.25;
      targetFanSpeed = p.vpsRunning ? 2.4 + cpuNorm * 7.2 : 0;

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
    };

    updateVisualStateRef.current = applyVpsProps;
    updateThemeRef.current = applyTheme;

    applyTheme(initialTheme);
    applyVpsProps(propsRef.current);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ResizeObserver for crisp responsive scaling
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(240, Math.round(entry.contentRect.width));
      const h = Math.max(220, Math.round(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    // Animation loop with software-WebGL pacing & zero GC
    let frameId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let elapsed = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      elapsed += dt;

      controls.update();

      // Smoothly damp fan speed to match live CPU / running state
      currentFanSpeed = THREE.MathUtils.damp(currentFanSpeed, targetFanSpeed, 2.5, dt);
      leftFan.rotation.z -= currentFanSpeed * dt;
      rightFan.rotation.z += currentFanSpeed * dt;
      rearFan.rotation.z -= currentFanSpeed * 0.8 * dt;

      // Subtle breathing pulse on LED halo (gentle hardware power signature)
      const pulse = targetFanSpeed > 0 ? 0.88 + Math.sin(elapsed * 2.4) * 0.18 : 0.45;
      _targetColor.setHex(targetCrownHex);
      crownLedMat.color.lerp(_targetColor, 1 - Math.exp(-4 * dt));
      crownLedMat.emissive.lerp(_targetColor, 1 - Math.exp(-4 * dt));
      crownLedMat.emissiveIntensity = (targetFanSpeed > 0 ? 1.9 : 0.65) * pulse;
      rimLight.color.lerp(_targetColor, 1 - Math.exp(-3 * dt));

      _targetColor.setHex(targetPipeHex);
      pipeCollarMat.color.lerp(_targetColor, 1 - Math.exp(-4 * dt));
      pipeCollarMat.emissive.lerp(_targetColor, 1 - Math.exp(-4 * dt));
      pipeCollarMat.emissiveIntensity = (targetFanSpeed > 0 ? 1.55 : 0.4) * pulse;

      fanRimMat.color.lerp(_targetColor, 1 - Math.exp(-4 * dt));
      fanRimMat.emissive.lerp(_targetColor, 1 - Math.exp(-4 * dt));
      chamberLight.color.lerp(_targetColor, 1 - Math.exp(-4 * dt));
      chamberLight.intensity = targetFanSpeed > 0 ? 2.0 * pulse : 0.2;

      for (let i = 0; i < 4; i++) {
        _targetColor.setHex(targetBladeHexes[i]);
        bladeLedMats[i].color.lerp(_targetColor, 1 - Math.exp(-5 * dt));
        bladeLedMats[i].emissive.lerp(_targetColor, 1 - Math.exp(-5 * dt));
        bladeLedMats[i].emissiveIntensity = targetFanSpeed > 0 ? 1.7 + (i === 2 ? Math.sin(elapsed * 5) * 0.35 : 0) : 0.6;
      }

      // Orbiting telemetry data pips along the floor ring
      _tempColor.setHex(targetPipHex);
      pipMat.color.lerp(_tempColor, 1 - Math.exp(-4 * dt));
      const orbitRadius = 1.76;
      for (let i = 0; i < pipCount; i++) {
        const angle = (i / pipCount) * Math.PI * 2 + elapsed * (pipsActive ? 0.45 : 0);
        const yOff = pipsActive ? 0.08 + Math.sin(elapsed * 2.2 + i * 0.8) * 0.045 : -2;
        _dummy.position.set(Math.cos(angle) * orbitRadius, yOff, Math.sin(angle) * orbitRadius);
        _dummy.rotation.set(elapsed + i, elapsed * 0.7, 0);
        const s = pipsActive ? 0.85 + Math.sin(elapsed * 3 + i) * 0.25 : 0.001;
        _dummy.scale.set(s, s, s);
        _dummy.updateMatrix();
        pipMesh.setMatrixAt(i, _dummy.matrix);
      }
      pipMesh.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      updateVisualStateRef.current = null;
      updateThemeRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (resumeRotateTimer !== null) window.clearTimeout(resumeRotateTimer);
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
      brushedTex.dispose();
      grilleTex.dispose();
      contactShadowTex.dispose();
      floorRingDarkTex.dispose();
      floorRingLightTex.dispose();
      oledTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const badgeConfig =
    overallState === 'optimal'
      ? {
          label: 'VPS OPTIMAL · 24/7 ONLINE',
          cls: 'border-[#089981]/35 bg-[#089981]/12 text-[#059669] dark:text-[#34d399]',
        }
      : overallState === 'warning'
        ? {
            label: props.hasExecutionError
              ? 'PERINGATAN · ERROR EKSEKUSI'
              : 'SINKRONISASI / RECONNECTING',
            cls: 'border-[#ea580c]/35 bg-[#ea580c]/12 text-[#c2410c] dark:text-[#fb923c]',
          }
        : overallState === 'error'
          ? {
              label: 'GANGGUAN KONEKSI BROKER / MT',
              cls: 'border-[#dc2626]/35 bg-[#dc2626]/12 text-[#dc2626] dark:text-[#f87171]',
            }
          : {
              label: 'VPS OFFLINE / BERHENTI',
              cls: 'border-[#737373]/30 bg-[#737373]/12 text-[#525252] dark:text-[#a3a3a3]',
            };

  const stageBgClass =
    themeMode === 'black'
      ? 'bg-gradient-to-b from-[#0b0e16] via-[#06080d] to-[#000000]'
      : themeMode === 'dark'
        ? 'bg-gradient-to-b from-[#1e2534] via-[#151a26] to-[#0f131c]'
        : 'bg-gradient-to-b from-[#f6f8fb] via-[#eef2f7] to-[#e4eaf2]';

  return (
    <section
      aria-label="Visualisasi 3D Mesin VPS MasterFX"
      className={`relative w-full rounded-2xl overflow-hidden border border-[#e5e5e5] dark:border-[#2a2e39] ${stageBgClass}`}
    >
      {/* Top Centered Brand & State Label (Static, zero backdrop-filter) */}
      <div className="pointer-events-none absolute top-3 inset-x-3 z-10 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[9px] font-mono-num font-bold tracking-[0.16em] uppercase text-[#ea580c] dark:text-[#fb923c] leading-none">
            MFX-Q24 QUANTUM BLADE
          </div>
          <div className="text-[12px] font-sans font-black tracking-tight text-[#131722] dark:text-[#f1f5f9] mt-0.5 truncate">
            {props.host}
          </div>
        </div>

        <span
          className={`px-2.5 py-1 rounded-lg border text-[9px] font-mono-num font-extrabold uppercase tracking-wider shrink-0 whitespace-nowrap ${badgeConfig.cls}`}
        >
          {badgeConfig.label}
        </span>
      </div>

      {/* Dedicated Isolated 3D WebGL Canvas Mount */}
      <div
        ref={mountRef}
        className="w-full h-[300px] sm:h-[360px] cursor-grab active:cursor-grabbing select-none"
      />

      {/* Minimal Bottom Centered Caption Bar (Zero Viewport Occlusion) */}
      <div className="pointer-events-none absolute bottom-2.5 inset-x-3 z-10 flex items-center justify-center">
        <div className="px-3 py-1 rounded-full border border-[#131722]/10 dark:border-white/10 bg-[#ffffff]/80 dark:bg-[#131722]/80 text-[9.5px] font-mono-num font-bold text-[#525252] dark:text-[#cbd5e1] tracking-wide whitespace-nowrap">
          Geser untuk putar 3D · 4 Blade Live
        </div>
      </div>
    </section>
  );
};
