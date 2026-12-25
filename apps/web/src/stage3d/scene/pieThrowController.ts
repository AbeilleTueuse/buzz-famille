import * as THREE from 'three';
import type { QualityPresetConfig } from '../config';
import type { Stage3DPieEvent } from '../types';
import { buildMiniPieMesh } from './deskBuilder';

interface CreamParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
}

export interface PieThrowRig {
  group: THREE.Group;
  projectileWorldPos: THREE.Vector3;
  isProjectileVisible: boolean;
  update: (
    dtSec: number,
    pie: Stage3DPieEvent | null,
    launchPos: THREE.Vector3,
    targetPos: THREE.Vector3,
  ) => boolean;
}

/**
 * Contrôleur de lancer de tarte 3D parabolique (4h*u*(1-u)) avec ombre au sol
 * et gerbe de crème InstancedMesh pré-allouée (zéro allocation par frame).
 */
export function buildPieThrowController(
  preset: QualityPresetConfig,
  shadowTex: THREE.CanvasTexture,
): PieThrowRig {
  const group = new THREE.Group();
  group.name = 'pie-throw-fx';

  const projectile = buildMiniPieMesh(preset.cylinderSegments);
  projectile.scale.setScalar(1.38);
  projectile.visible = false;
  group.add(projectile);

  // Ombre de contact projetée au sol sous la tarte en vol
  const groundShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.9),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    }),
  );
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.y = 0.02;
  groundShadow.visible = false;
  group.add(groundShadow);

  // Pool InstancedMesh de particules de crème
  const maxParticles = preset.creamBurstParticles;
  const partGeo = new THREE.SphereGeometry(0.085, 7, 6);
  const partMat = new THREE.MeshLambertMaterial({ color: '#fffdf7' });
  const particlesMesh = new THREE.InstancedMesh(partGeo, partMat, maxParticles);
  particlesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  particlesMesh.count = 0;
  group.add(particlesMesh);

  const particles: CreamParticle[] = [];
  for (let i = 0; i < maxParticles; i += 1) {
    particles.push({
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 1,
      scale: 1,
    });
  }

  let lastImpactedPieId: string | null = null;
  const projectileWorldPos = new THREE.Vector3();
  const tempObj = new THREE.Object3D();

  const triggerBurst = (origin: THREE.Vector3): void => {
    for (let i = 0; i < maxParticles; i += 1) {
      const p = particles[i];
      if (!p) continue;
      // Répartition déterministe (pas de Math.random pour reproductibilité benchmark)
      const angle = (i / maxParticles) * Math.PI * 2;
      const elev = 0.25 + ((i * 37) % 10) * 0.1;
      const speed = 1.6 + ((i * 19) % 7) * 0.42;
      p.pos.copy(origin);
      p.vel.set(
        Math.cos(angle) * speed * 0.85,
        elev * speed * 1.4 + 1.0,
        Math.sin(angle) * speed * 0.65 + 0.9,
      );
      p.maxLife = 0.65 + ((i * 13) % 5) * 0.12;
      p.life = p.maxLife;
      p.scale = 0.55 + ((i * 23) % 6) * 0.14;
    }
  };

  const update = (
    dtSec: number,
    pie: Stage3DPieEvent | null,
    launchPos: THREE.Vector3,
    targetPos: THREE.Vector3,
  ): boolean => {
    let justImpacted = false;

    if (pie && !pie.isAiming && !pie.impacted) {
      const u = Math.max(0, Math.min(1, pie.progress));
      const arcHeight = 1.45 + Math.abs(targetPos.x - launchPos.x) * 0.22;
      projectileWorldPos.lerpVectors(launchPos, targetPos, u);
      projectileWorldPos.y += 4 * arcHeight * u * (1 - u);

      projectile.visible = true;
      projectile.position.copy(projectileWorldPos);
      projectile.rotation.set(u * Math.PI * 3.5, u * Math.PI * 2.2, u * 1.4);

      groundShadow.visible = true;
      groundShadow.position.set(projectileWorldPos.x, 0.022, projectileWorldPos.z);
      const shadowScale = Math.max(0.35, 1.0 - projectileWorldPos.y * 0.18);
      groundShadow.scale.setScalar(shadowScale);
    } else {
      projectile.visible = false;
      groundShadow.visible = false;
      if (pie?.impacted) {
        projectileWorldPos.copy(targetPos);
        if (lastImpactedPieId !== pie.id) {
          lastImpactedPieId = pie.id;
          if (pie.timeSinceImpactSec < 0.8) {
            triggerBurst(targetPos);
            justImpacted = true;
          }
        }
      } else if (!pie) {
        lastImpactedPieId = null;
      }
    }

    // Simulation de la gerbe de crème (pool fixe, zéro allocation)
    let aliveCount = 0;
    for (let i = 0; i < maxParticles; i += 1) {
      const p = particles[i];
      if (!p || p.life <= 0) continue;
      p.life -= dtSec;
      if (p.life <= 0) continue;

      p.vel.y -= 7.8 * dtSec;
      p.pos.addScaledVector(p.vel, dtSec);
      if (p.pos.y < 0.05) {
        p.pos.y = 0.05;
        p.vel.y *= -0.15;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
      }

      const lifeRatio = Math.max(0, p.life / p.maxLife);
      tempObj.position.copy(p.pos);
      tempObj.scale.setScalar(p.scale * (0.45 + lifeRatio * 0.55));
      tempObj.rotation.set(0, 0, 0);
      tempObj.updateMatrix();
      particlesMesh.setMatrixAt(aliveCount, tempObj.matrix);
      aliveCount += 1;
    }
    particlesMesh.count = aliveCount;
    if (aliveCount > 0) {
      particlesMesh.instanceMatrix.needsUpdate = true;
    }

    return justImpacted;
  };

  return {
    group,
    projectileWorldPos,
    get isProjectileVisible() {
      return projectile.visible;
    },
    update,
  };
}
