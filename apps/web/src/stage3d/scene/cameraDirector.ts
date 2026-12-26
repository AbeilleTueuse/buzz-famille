import { ease } from '../sequence';
import * as THREE from 'three';
import type { Stage3DSceneState } from '../types';

export interface CameraDirector {
  triggerShake: (strength: number) => void;
  update: (
    dtSec: number,
    state: Stage3DSceneState,
    seatPositions: readonly THREE.Vector3[],
    rickPos: THREE.Vector3,
    piePos: THREE.Vector3,
  ) => void;
}

/**
 * Réalisateur caméra 3D avec travellings, gros plans, changements d'axe
 * et suivi d'entartage fluide (tous les vecteurs sont pré-alloués).
 */
export function createCameraDirector(camera: THREE.PerspectiveCamera): CameraDirector {
  const desiredPos = new THREE.Vector3(0, 3.6, 10.6);
  const desiredLook = new THREE.Vector3(0, 1.35, -0.6);
  const currentLook = new THREE.Vector3(0, 1.35, -0.6);
  let lastPreset: Stage3DSceneState['cameraPreset'] | null = null;
  let desiredFov = 46;
  let shakeTime = 0;
  let shakeStrength = 0;

  camera.position.copy(desiredPos);
  camera.lookAt(currentLook);

  const triggerShake = (strength: number): void => {
    shakeStrength = Math.max(shakeStrength, strength);
    shakeTime = 0.34;
  };

  const update = (
    dtSec: number,
    state: Stage3DSceneState,
    seatPositions: readonly THREE.Vector3[],
    rickPos: THREE.Vector3,
    piePos: THREE.Vector3,
  ): void => {
    const t = state.cameraTimeSec;
    const preset = state.cameraPreset;

    switch (preset) {
      case 'wide_establish': {
        const swayX = Math.sin(t * 0.32) * 1.4;
        const bobY = Math.sin(t * 0.45) * 0.2;
        desiredPos.set(swayX, 3.35 + bobY, 10.4 + Math.cos(t * 0.28) * 0.55);
        desiredLook.set(-0.35 + Math.sin(t * 0.22) * 0.3, 1.35, -0.7);
        desiredFov = 46;
        break;
      }
      case 'question_wide': {
        // Cadrage stable et dégagé pour que les pupitres restent entre les panneaux
        const wide = seatPositions.length > 4;
        desiredPos.set(0, 2.68, wide ? 14.45 : 10.65);
        desiredLook.set(wide ? -0.27 : 0, 1.32, -0.7);
        desiredFov = 46;
        break;
      }
      case 'player_closeup': {
        const target = seatPositions[state.cameraFocusSeatIndex] ?? seatPositions[0];
        if (target) {
          const sideSign = state.cameraFocusSeatIndex % 2 === 0 ? 1 : -1;
          desiredPos.set(
            target.x + sideSign * 0.95 + Math.sin(t * 0.65) * 0.16,
            1.78,
            target.z + 3.05,
          );
          desiredLook.set(target.x, 1.28, target.z - 0.12);
          desiredFov = 40;
        }
        break;
      }
      case 'host_closeup': {
        desiredPos.set(rickPos.x + 1.45, 1.85, rickPos.z + 2.75);
        desiredLook.set(rickPos.x, 1.36, rickPos.z);
        desiredFov = 39;
        break;
      }
      case 'pie_track': {
        const pie = state.activePie;
        if (pie) {
          const actorPos = seatPositions[pie.actorSeatIndex] ?? seatPositions[0];
          const targetPos = seatPositions[pie.targetSeatIndex] ?? seatPositions[1];
          if (actorPos && targetPos) {
            if (pie.isAiming) {
              // Plan moyen dynamique sur le lanceur orienté vers sa victime
              const dirSign = targetPos.x >= actorPos.x ? -1 : 1;
              desiredPos.set(actorPos.x + dirSign * 1.45, 1.92, actorPos.z + 3.65);
              desiredLook.set(
                actorPos.x * 0.72 + targetPos.x * 0.28,
                1.28,
                actorPos.z * 0.72 + targetPos.z * 0.28,
              );
              desiredFov = 44;
            } else if (!pie.impacted) {
              // Travelling de suivi de la tarte 3D en vol
              desiredPos.set(piePos.x * 0.62, 2.3 + piePos.y * 0.18, 6.2);
              desiredLook.set(piePos.x * 0.85, Math.max(1.25, piePos.y * 0.75), piePos.z);
              desiredFov = 46;
            } else {
              // Contre-plan rapproché sur la victime qui encaisse
              const side = targetPos.x >= 0 ? -0.8 : 0.8;
              desiredPos.set(targetPos.x + side, 1.72, targetPos.z + 2.95);
              desiredLook.set(targetPos.x, 1.32, targetPos.z - 0.12);
              desiredFov = 39;
            }
          }
        }
        break;
      }
      case 'sprint': {
        // Gros plan dramatique sur le joueur qui tombe dans sa trappe (Screens 6 -> 7)
        let fallingIdx = -1;
        let fallingCount = 0;
        let maxFall = 0;
        if (!state.reducedMotion) {
          for (let i = 0; i < state.seats.length; i += 1) {
            const fp = state.seats[i]?.tower?.fallProgress ?? 0;
            if (fp > 0 && fp < 0.98) fallingCount++;
            if (fp > 0 && fp < 0.98 && fp > maxFall) {
              maxFall = fp;
              fallingIdx = i;
            }
          }
        }
        if (fallingIdx >= 0 && fallingCount === 1) {
          const n = state.seats.length;
          const normX = n > 1 ? (fallingIdx / (n - 1)) * 2 - 1 : 0;
          const fx = normX * Math.min(4.0, (n - 1) * 0.56);
          const fz = -0.35 + normX * normX * 0.72;
          desiredPos.set(fx, 1.38, fz + 3.6);
          desiredLook.set(fx, 0.72, fz);
          desiredFov = 42;
          break;
        }
        // Cadre dramatique façon Photo 1 embrassant toutes les colonnes hautes et les trappes au sol
        const duel = (state.aliveCount ?? 8) <= 2;
        const distance = duel ? 9.8 : 11.4;
        const half = distance * Math.tan(THREE.MathUtils.degToRad(23));
        const x = -half * camera.aspect * 0.3;
        desiredPos.set(x, half * 0.72, distance);
        desiredLook.set(x, half * 0.62, -0.2);
        desiredFov = 46;
        break;
      }
      case 'podium':
        desiredPos.set(
          0,
          2.4,
          state.reducedMotion ? 7.3 : 6.1 + 1.6 * ease(state.phaseAgeSec ?? 0, 1.3, 4),
        );
        desiredLook.set(0, 1.65, 0);
        desiredFov = 46;
        break;
      case 'podium_sweep': {
        const show = state.show;
        if (show) {
          const p = show.t;
          const orbit = (1 - ease(p, 0, 0.32)) * 0.54;
          const distance = seatPositions.length > 4 ? 9.5 : 7.8;
          const target = seatPositions[show.focus];
          const push = target
            ? show.comment
              ? 0.72
              : show.hero
                ? ease(p, 0.61, 0.74) * (1 - ease(p, 0.88, 1))
                : show.reaction
                  ? 0.6
                  : 0
            : 0;
          desiredPos.set(
            Math.sin(orbit) * distance,
            2.1 + ease(p, 0, 0.32) * 1.25,
            Math.cos(orbit) * distance,
          );
          desiredLook.set(0, 1.24, -0.62);
          if (target && push > 0) {
            desiredPos.x += (target.x * 0.91 - desiredPos.x) * push;
            desiredPos.z += (target.z + 3.75 - desiredPos.z) * push;
            desiredPos.y += (1.62 - desiredPos.y) * push;
            desiredLook.x = target.x * push;
            desiredLook.y += 0.32 * push;
            desiredLook.z += (target.z - desiredLook.z) * push;
          }
          desiredFov = 44 - 6 * push;
          break;
        }
        const orbit = Math.sin(t * 0.42) * 3.8;
        desiredPos.set(orbit, 3.0 + Math.cos(t * 0.5) * 0.4, 8.6 + Math.abs(orbit) * 0.25);
        desiredLook.set(0, 1.25, -0.75);
        desiredFov = 46;
        break;
      }
    }

    if (state.closingProgress) {
      const amount = state.closingProgress;
      const distance = seatPositions.length > 4 ? 9.5 : 7.8;
      desiredPos.x += (Math.sin(0.54) * distance - desiredPos.x) * amount;
      desiredPos.y += (2.1 - desiredPos.y) * amount;
      desiredPos.z += (Math.cos(0.54) * distance - desiredPos.z) * amount;
      desiredLook.x *= 1 - amount;
      desiredLook.y += (1.24 - desiredLook.y) * amount;
      desiredLook.z += (-0.62 - desiredLook.z) * amount;
      desiredFov += (44 - desiredFov) * amount;
    }
    if (state.introProgress !== undefined && !state.reducedMotion) {
      const fly = ease(state.introProgress, 0.17, 0.78);
      desiredPos.set(
        rickPos.x + 1.3 + (1.5 - rickPos.x) * fly,
        1.92 + 2.35 * fly,
        rickPos.z + 3.8 + (6 - rickPos.z) * fly,
      );
      desiredLook.set(
        rickPos.x + (0.1 - rickPos.x) * fly,
        1.25,
        -0.6 * fly + rickPos.z * (1 - fly),
      );
      desiredFov = 41 + 5 * fly;
      const settle = ease(state.introProgress, 0.68, 0.97);
      const wide = seatPositions.length > 4;
      desiredPos.x *= 1 - settle;
      desiredPos.y += (2.68 - desiredPos.y) * settle;
      desiredPos.z += ((wide ? 14.45 : 10.65) - desiredPos.z) * settle;
      desiredLook.x += ((wide ? -0.27 : 0) - desiredLook.x) * settle;
      desiredLook.y += (1.32 - desiredLook.y) * settle;
      desiredLook.z += (-0.7 - desiredLook.z) * settle;
    }
    const cut =
      lastPreset === null ||
      (preset !== lastPreset &&
        (preset === 'sprint' || preset === 'question_wide') &&
        lastPreset !== 'player_closeup' &&
        lastPreset !== 'host_closeup' &&
        lastPreset !== 'wide_establish');
    lastPreset = preset;
    const alpha =
      state.paused && !cut
        ? 0
        : cut || state.reducedMotion
          ? 1
          : 1 - Math.exp(-state.cameraLerpSpeed * Math.max(0.001, Math.min(0.1, dtSec)));
    camera.position.lerp(desiredPos, alpha);
    currentLook.lerp(desiredLook, alpha);

    if (Math.abs(camera.fov - desiredFov) > 0.05) {
      camera.fov += (desiredFov - camera.fov) * alpha;
      camera.updateProjectionMatrix();
    }

    // Micro-secousse amortie à l'impact de la tarte (désactivée en reduced-motion)
    if (shakeTime > 0 && !state.reducedMotion) {
      shakeTime = Math.max(0, shakeTime - dtSec);
      const decay = shakeTime / 0.34;
      const sx = Math.sin(t * 68) * shakeStrength * decay;
      const sy = Math.cos(t * 54) * shakeStrength * decay * 0.8;
      camera.position.x += sx;
      camera.position.y += sy;
    } else if (shakeTime > 0) {
      shakeTime = 0;
    }

    camera.lookAt(currentLook);
  };

  return { triggerShake, update };
}
