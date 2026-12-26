import { buildRoundProps } from './scene/roundProps';
import { SeatAssets, instanceSeats } from './scene/batching';
import type { GameStateSnapshot } from '@buzz/shared';
import * as THREE from 'three';
import type { StudioMood } from '../components/BuzzStudioBackdrop';
import { evaluateBenchmarkFrame } from './benchmarkScenario';
import { getQualityPreset, type Stage3DQuality } from './config';
import { LiveStage3DTracker } from './liveAdapter';
import { createCameraDirector } from './scene/cameraDirector';
import { buildCharacter3D, buildRickHost3D, type CharacterRig } from './scene/characterBuilder';
import {
  buildDesk3D,
  buildDeskPlates,
  getSeatArcTransform,
  type DeskRig,
} from './scene/deskBuilder';
import { createFbxAssetLibrary } from './scene/fbxCharacterLoader';
import { buildPieThrowController } from './scene/pieThrowController';
import { buildStudio3D } from './scene/studioBuilder';
import { createContactShadowTexture } from './scene/textures';
import {
  detectWebGLRendererInfo,
  Stage3DTelemetryTracker,
  type Stage3DBenchmarkReport,
  type Stage3DTelemetrySnapshot,
} from './telemetry';
import type { Stage3DBenchmarkHudState, Stage3DSceneState } from './types';

export interface LiveInputRef {
  snapshot: GameStateSnapshot | null;
  studioMood: StudioMood;
  isHostSpeaking: boolean;
}

export interface Stage3DEngineOptions {
  canvas: HTMLCanvasElement;
  quality: Stage3DQuality;
  benchmark: boolean;
  liveInputRef: { current: LiveInputRef };
  onTelemetrySample: (sample: Stage3DTelemetrySnapshot) => void;
  onBenchmarkHudUpdate?: (hud: Stage3DBenchmarkHudState) => void;
  onBenchmarkComplete?: (report: Stage3DBenchmarkReport) => void;
  onContextLost: () => void;
  onContextRestored?: () => void;
}

export interface Stage3DEngineHandle {
  restartBenchmark: () => void;
  dispose: () => void;
}

function disposeSceneResources(root: THREE.Object3D, retained?: THREE.Texture): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  const seenTex = new Set<THREE.Texture>();

  const collectTexture = (val: unknown): void => {
    if (val instanceof THREE.Texture && val !== retained) {
      seenTex.add(val);
    }
  };

  root.traverse((obj) => {
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    if (obj instanceof THREE.Light) obj.dispose();
    if (obj instanceof THREE.Mesh) {
      seenGeos.add(obj.geometry);
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        seenMats.add(m);
        if (m instanceof THREE.MeshStandardMaterial) {
          collectTexture(m.map);
          collectTexture(m.roughnessMap);
          collectTexture(m.bumpMap);
          collectTexture(m.normalMap);
          collectTexture(m.emissiveMap);
        } else if (m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshBasicMaterial) {
          collectTexture(m.map);
        }
      }
    }
  });

  for (const t of seenTex) t.dispose();
  for (const m of seenMats) m.dispose();
  for (const g of seenGeos) g.dispose();
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Moteur WebGL Three.js totalement découplé de React / Socket.IO.
 * Lit l'état live via `liveInputRef`, zéro `setState` par frame.
 */
export function createStage3DEngine(options: Stage3DEngineOptions): Stage3DEngineHandle {
  const {
    canvas,
    quality,
    benchmark,
    liveInputRef,
    onTelemetrySample,
    onBenchmarkHudUpdate,
    onBenchmarkComplete,
    onContextLost,
    onContextRestored,
  } = options;

  const preset = getQualityPreset(quality);
  const reducedMotion = prefersReducedMotion();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: preset.antialias,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = preset.enableShadows;
  if (preset.enableShadows) {
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  const telemetry = new Stage3DTelemetryTracker(quality);
  telemetry.setRendererInfo(detectWebGLRendererInfo(renderer.getContext()));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#070d22');
  scene.fog = new THREE.Fog('#070d22', 16, 30);

  const camera = new THREE.PerspectiveCamera(46, 16 / 9, 0.25, 60);
  const cameraDirector = createCameraDirector(camera);

  const resize = (): void => {
    const parent = canvas.parentElement;
    const width = Math.max(320, parent?.clientWidth ?? window.innerWidth);
    const height = Math.max(240, parent?.clientHeight ?? window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxPixelRatio);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const gl = renderer.getContext();
    telemetry.setResolution(gl.drawingBufferWidth, gl.drawingBufferHeight, dpr);
  };
  resize();

  // Construction du studio 3D, de la bibliothèque FBX Mixamo (medium/high), de Rick 3D et de la tarte
  // En low, on conserve les personnages procéduraux légers pour garantir la fluidité maximale.
  const fbxLibrary = quality !== 'low' ? createFbxAssetLibrary() : undefined;
  const sharedContactShadowTex = createContactShadowTexture();
  const studio = buildStudio3D(preset);
  scene.add(studio.group);

  const rick = buildRickHost3D(preset, sharedContactShadowTex, fbxLibrary);
  scene.add(rick.group);

  const props = buildRoundProps();
  scene.add(props.group);
  const pieController = buildPieThrowController(preset, sharedContactShadowTex);
  scene.add(pieController.group);

  // Gestion dynamique des 4..8 pupitres & personnages
  const seatsContainer = new THREE.Group();
  seatsContainer.name = 'seats-and-players';
  scene.add(seatsContainer);

  let desks: DeskRig[] = [];
  let characters: CharacterRig[] = [];
  let seatPositions: THREE.Vector3[] = [];

  let updateSeats: (lifted: boolean) => void = () => {};
  const ensureSeatCount = (seats: Stage3DSceneState['seats']): void => {
    const count = seats.length;
    if (desks.length === count) {
      return;
    }
    for (const c of characters) {
      c.disposeFbx();
    }
    disposeSceneResources(seatsContainer, sharedContactShadowTex);
    seatsContainer.clear();
    const assets = new SeatAssets(count);
    const plates = buildDeskPlates(seatsContainer, count);
    desks = [];
    characters = [];
    seatPositions = [];

    for (let i = 0; i < count; i += 1) {
      const arc = getSeatArcTransform(i, count);
      const desk = buildDesk3D(i, count, preset, sharedContactShadowTex, assets, plates[i]!);
      const char = buildCharacter3D(
        i,
        seats[i]!.avatarId,
        arc.position,
        arc.yaw,
        preset,
        sharedContactShadowTex,
        assets,
        fbxLibrary,
      );
      seatsContainer.add(desk.group);
      seatsContainer.add(char.group);
      desks.push(desk);
      characters.push(char);
      seatPositions.push(arc.position.clone());
    }
    updateSeats = instanceSeats(seatsContainer);
  };

  const liveTracker = new LiveStage3DTracker();
  const launchScratch = new THREE.Vector3();
  const targetScratch = new THREE.Vector3();

  let disposed = false;
  let contextLost = false;
  let rafId = 0;
  let lastPerfMs = performance.now();
  let startPerfMs = lastPerfMs;
  let lastHudEmitMs = 0;
  let lastBenchEmitKey = '';
  let benchCompleted = false;
  let benchReportEmitted = false;

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    contextLost = true;
    onContextLost();
  };
  const handleContextRestored = (): void => {
    contextLost = false;
    lastPerfMs = performance.now();
    onContextRestored?.();
  };

  canvas.addEventListener('webglcontextlost', handleContextLost, false);
  canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
  window.addEventListener('resize', resize, { passive: true });

  const restartBenchmark = (): void => {
    telemetry.resetBenchmark();
    telemetry.resetRolling();
    startPerfMs = performance.now();
    lastPerfMs = startPerfMs;
    lastBenchEmitKey = '';
    benchCompleted = false;
    benchReportEmitted = false;
  };

  const emitTelemetry = (): void => {
    onTelemetrySample(telemetry.getSnapshot());
  };

  // Premier échantillon immédiat (pour afficher résolution et moteur WebGL dès le départ)
  emitTelemetry();

  // Précompile les shaders WebGL pour éliminer le freeze d'ouverture (1% low à froid)
  renderer.compile(scene, camera);
  lastPerfMs = performance.now();
  startPerfMs = lastPerfMs;

  const loop = (nowPerfMs: number): void => {
    if (disposed) {
      return;
    }
    rafId = window.requestAnimationFrame(loop);

    if (contextLost) {
      return;
    }

    const frameMs = Math.max(0.1, nowPerfMs - lastPerfMs);
    lastPerfMs = nowPerfMs;
    const dtSec = Math.min(0.05, frameMs / 1000);
    const elapsedSec = Math.max(0, (nowPerfMs - startPerfMs) / 1000);

    let sceneState: Stage3DSceneState;
    let benchSeg: { id: string; label: string } | undefined;

    if (benchmark) {
      const evalRes = evaluateBenchmarkFrame(elapsedSec, reducedMotion);
      sceneState = evalRes.scene;
      if (!benchCompleted) {
        benchSeg = { id: evalRes.segmentId, label: evalRes.segmentLabel };
      }

      // Throttler les updates React de l'overlay benchmark (10 Hz max ou changement segment/mode)
      const emitKey = `${evalRes.segmentId}|${evalRes.hud.mode}|${Math.floor(evalRes.hud.elapsedSec * 5)}|${evalRes.hud.pieBanner?.statusText ?? ''}|${evalRes.done}`;
      if (emitKey !== lastBenchEmitKey) {
        lastBenchEmitKey = emitKey;
        onBenchmarkHudUpdate?.(evalRes.hud);
      }

      if (evalRes.done && !benchReportEmitted) {
        benchCompleted = true;
        benchReportEmitted = true;
        const report = telemetry.buildBenchmarkReport(60);
        onBenchmarkComplete?.(report);
      }
    } else {
      const live = liveInputRef.current;
      sceneState = liveTracker.derive({
        snapshot: live.snapshot,
        studioMood: live.studioMood,
        isHostSpeaking: live.isHostSpeaking,
        nowMs: Date.now(),
        elapsedSec,
        reducedMotion,
      });
    }

    ensureSeatCount(sceneState.seats);

    // Mise à jour du studio, des pupitres et des personnages
    const freeze = reducedMotion || sceneState.paused;
    const poseTime = reducedMotion
      ? 0
      : sceneState.show
        ? sceneState.show.t * 10
        : sceneState.introProgress !== undefined
          ? sceneState.introProgress * 5
          : elapsedSec;

    rick.update(poseTime, freeze ? 0 : dtSec, sceneState.rick);

    const activePie = sceneState.activePie;
    for (let i = 0; i < sceneState.seats.length; i += 1) {
      const seat = sceneState.seats[i];
      const desk = desks[i];
      const char = characters[i];
      if (!seat || !desk || !char) continue;
      const showReadyPie = Boolean(
        activePie && activePie.isAiming && activePie.actorSeatIndex === i,
      );
      desk.update(poseTime, seat, showReadyPie);
      char.update(poseTime, freeze ? 0 : dtSec, seat, seatPositions);
    }

    const raised = sceneState.cameraPreset === 'sprint' || !!sceneState.podium;
    rick.group.visible = !raised;
    props.update(sceneState, seatPositions, characters, desks);
    for (const child of seatsContainer.children)
      if (child.userData['furniture']) child.visible = !raised;
    updateSeats(raised || Boolean(sceneState.show));
    // Mise à jour du projectile 3D et de la gerbe de crème
    if (activePie) {
      const actorDesk = desks[activePie.actorSeatIndex] ?? desks[0];
      const targetDesk = desks[activePie.targetSeatIndex] ?? desks[1] ?? desks[0];
      if (actorDesk && targetDesk) {
        actorDesk.getLaunchWorldPos(launchScratch);
        if (!characters[activePie.targetSeatIndex]?.fbxTarget(targetScratch))
          targetDesk.getHitTargetWorldPos(targetScratch);
        const justImpacted = pieController.update(dtSec, activePie, launchScratch, targetScratch);
        if (justImpacted) {
          cameraDirector.triggerShake(0.24);
        }
      }
    } else {
      pieController.update(dtSec, null, launchScratch, targetScratch);
    }

    // Caméra dynamique + rendu
    cameraDirector.update(
      dtSec,
      sceneState,
      seatPositions,
      rick.position,
      pieController.projectileWorldPos,
    );
    studio.update(poseTime, sceneState, camera);
    renderer.render(scene, camera);

    // Télémétrie GPU sans allocation
    telemetry.recordFrame(
      frameMs,
      renderer.info.render.calls,
      renderer.info.render.triangles,
      benchSeg,
    );

    if (nowPerfMs - lastHudEmitMs >= 250) {
      lastHudEmitMs = nowPerfMs;
      emitTelemetry();
    }
  };

  rafId = window.requestAnimationFrame(loop);

  return {
    restartBenchmark,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      rick.disposeFbx();
      for (const c of characters) {
        c.disposeFbx();
      }
      fbxLibrary?.dispose();
      disposeSceneResources(scene);

      renderer.dispose();
    },
  };
}
