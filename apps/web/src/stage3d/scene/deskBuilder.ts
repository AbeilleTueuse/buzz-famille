import { directMeshes, mergeRigid, type SeatAssets } from './batching';
import * as THREE from 'three';
import type { QualityPresetConfig } from '../config';
import type { Stage3DSeatViewModel } from '../types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createDeskPlateAtlas, redrawDeskPlate, type DeskPlateHandle } from './textures';

export interface DeskRig {
  group: THREE.Group;
  seatIndex: number;
  basePosition: THREE.Vector3;
  baseYaw: number;
  plateHandle: DeskPlateHandle;
  buzzerButton: THREE.Mesh;
  buzzerMat: THREE.MeshBasicMaterial;
  haloMat: THREE.MeshBasicMaterial;
  catapultGroup: THREE.Group;
  catapultArmPivot: THREE.Group;
  catapultPieMesh: THREE.Group;
  launchAnchor: THREE.Object3D;
  hitAnchor: THREE.Object3D;
  update: (timeSec: number, seat: Stage3DSeatViewModel, showReadyPie: boolean) => void;
  getLaunchWorldPos: (out: THREE.Vector3) => THREE.Vector3;
  getHitTargetWorldPos: (out: THREE.Vector3) => THREE.Vector3;
}

const BUZZ_COLORS = ['#FF5A5F', '#00C2FF', '#FFD166', '#06D6A0'] as const;

export function getSeatArcTransform(
  seatIndex: number,
  totalSeats: number,
): { position: THREE.Vector3; yaw: number } {
  if (totalSeats <= 4) {
    const spread = 1.72;
    const center = (totalSeats - 1) / 2;
    const offset = seatIndex - center;
    const x = offset * spread;
    const z = -0.95 + Math.abs(offset) * Math.abs(offset) * 0.28;
    const yaw = -offset * 0.14;
    return { position: new THREE.Vector3(x, 0, z), yaw };
  }
  // Disposition compacte jusqu'à 8 sièges
  const spread = 1.05;
  const center = (totalSeats - 1) / 2;
  const offset = seatIndex - center;
  const x = offset * spread;
  const z = -1.2 + Math.abs(offset) * Math.abs(offset) * 0.14;
  const yaw = -offset * 0.08;
  return { position: new THREE.Vector3(x, 0, z), yaw };
}

function createDeskMat(
  usePbr: boolean,
  color: string,
  roughness = 0.4,
  metalness = 0.45,
): THREE.Material {
  if (usePbr) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }
  return new THREE.MeshLambertMaterial({ color });
}

export function buildMiniPieMesh(segs: number): THREE.Group {
  const pie = new THREE.Group();
  const tinMat = new THREE.MeshLambertMaterial({ color: '#dfa33e' });
  const tin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.13, 0.06, Math.max(10, segs)),
    tinMat,
  );
  pie.add(tin);

  const creamMat = new THREE.MeshLambertMaterial({ color: '#fffdf7' });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, Math.max(10, segs), Math.max(6, Math.floor(segs * 0.6))),
    creamMat,
  );
  dome.scale.set(1, 0.56, 1);
  dome.position.y = 0.04;
  pie.add(dome);

  const cherryMat = new THREE.MeshLambertMaterial({ color: '#ff2442' });
  const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), cherryMat);
  cherry.position.y = 0.14;
  pie.add(cherry);

  mergeRigid(pie, directMeshes(pie), true);
  return pie;
}

// Plaques fixes : une texture, un seul appel, une zone redessinée par siège modifié.
export function buildDeskPlates(root: THREE.Group, count: number): DeskPlateHandle[] {
  if (count === 0) return [];
  const handles = createDeskPlateAtlas(count);
  const planes = handles.map(({ row }) => {
    const { position, yaw } = getSeatArcTransform(row, count);
    const geo = new THREE.PlaneGeometry(0.82, 0.41);
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      // Rester dans la ligne de la plaque, même avec le filtrage bilinéaire.
      uv.setY(i, 1 - (row + (0.5 + (1 - uv.getY(i)) * 127) / 128) / count);
    }
    return geo
      .translate(0, 0, 0.027)
      .rotateX(-0.16)
      .translate(0, 0.72, 0.56)
      .rotateY(yaw)
      .translate(position.x, position.y, position.z);
  });
  const merged = mergeGeometries(planes);
  if (!merged) throw Error('Fusion des plaques impossible');
  const labels = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ map: handles[0]!.texture }));
  const vertices = merged.getAttribute('position');
  for (const handle of handles) {
    const start = handle.row * 4;
    const y = Array.from({ length: 4 }, (_, i) => vertices.getY(start + i));
    let last = 0;
    handle.liftTo = (height) => {
      if (height === last) return;
      last = height;
      for (let j = 0; j < 4; j++) vertices.setY(start + j, y[j]! + height);
      vertices.needsUpdate = true;
    };
  }
  labels.userData['furniture'] = true;
  root.add(labels);
  return handles;
}

export function buildDesk3D(
  seatIndex: number,
  totalSeats: number,
  preset: QualityPresetConfig,
  shadowTex: THREE.CanvasTexture,
  assets: SeatAssets,
  plateHandle: DeskPlateHandle,
): DeskRig {
  const { position, yaw } = getSeatArcTransform(seatIndex, totalSeats);
  const group = new THREE.Group();
  group.name = `desk-${seatIndex}`;
  group.position.copy(position);
  group.rotation.y = yaw;

  const usePbr = preset.id === 'high';
  const segs =
    totalSeats > 4 && preset.id !== 'high'
      ? Math.min(12, preset.cylinderSegments)
      : preset.cylinderSegments;

  // Halo lumineux au sol
  const haloGeo = assets.geometry(
    'halo',
    () => new THREE.RingGeometry(0.46, 0.62, Math.max(18, segs)),
  );
  const haloMat = new THREE.MeshBasicMaterial({
    color: '#00C2FF',
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });
  haloMat.forceSinglePass = true;
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(0, 0.014, 0.34);
  group.add(halo);

  group.add(
    assets.copy('desk', () => {
      const group = new THREE.Group();
      // Socle métallique circulaire fin (laisse voir les jambes et chaussures du candidat)
      const metalMat = createDeskMat(usePbr, '#3a4a75', 0.32, 0.72);
      const darkMat = createDeskMat(usePbr, '#121c3b', 0.5, 0.3);
      const brassMat = createDeskMat(usePbr, '#FFD166', 0.28, 0.78);

      const baseGeo = new THREE.CylinderGeometry(0.42, 0.48, 0.07, segs);
      baseGeo.translate(0, 0.035, 0.38);
      const stemGeo = new THREE.CylinderGeometry(0.065, 0.085, 0.88, segs);
      stemGeo.translate(0, 0.49, 0.38);
      const frameGeo = new THREE.BoxGeometry(0.88, 0.46, 0.05);
      frameGeo.rotateX(-0.16);
      frameGeo.translate(0, 0.72, 0.56);

      for (const geo of [baseGeo, stemGeo, frameGeo]) {
        const part = new THREE.Mesh(geo, metalMat);
        part.castShadow = part.receiveShadow = preset.enableShadows;
        group.add(part);
      }

      // Collerette dorée
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 6, segs), brassMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.88, 0.38);
      group.add(collar);

      // Plateau supérieur du pupitre en volume
      const topBox = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.1, 0.48), darkMat);
      topBox.position.set(0, 0.94, 0.38);
      topBox.castShadow = preset.enableShadows;
      topBox.receiveShadow = preset.enableShadows;
      group.add(topBox);

      // Gros bouton buzzer central
      const buzzerBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.19, 0.045, segs),
        brassMat,
      );
      buzzerBase.position.set(0, 1.0, 0.34);
      group.add(buzzerBase);

      // 4 mini-LEDs aux couleurs exactes Buzz sur la tranche avant du plateau
      for (let i = 0; i < 4; i += 1) {
        const ledColor = BUZZ_COLORS[i] ?? '#00C2FF';
        const led = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, 0.036, 0.025),
          new THREE.MeshBasicMaterial({ color: ledColor }),
        );
        led.position.set(-0.24 + i * 0.16, 0.94, 0.625);
        group.add(led);
      }

      mergeRigid(group, directMeshes(group), true);
      group.add(assets.contactShadow(shadowTex, 1.45, 0.008, 0.12));

      return group;
    }),
  );

  const buzzerMat = new THREE.MeshBasicMaterial({ color: '#FF3B4E' });
  const buzzerButton = new THREE.Mesh(
    assets.geometry('buzzer', () => new THREE.CylinderGeometry(0.158, 0.169, 0.092, segs)),
    buzzerMat,
  );
  buzzerButton.position.set(0, 1.045, 0.34);
  group.add(buzzerButton);

  // === CATAPULTE À TARTE INTÉGRÉE ===
  const catapultGroup = new THREE.Group();
  catapultGroup.position.set(0.32, 0.99, 0.36);
  group.add(catapultGroup);

  const catapultArmPivot = new THREE.Group();
  catapultGroup.add(catapultArmPivot);

  catapultArmPivot.add(
    assets.copy('spoon', () => {
      const catapultArmPivot = new THREE.Group();
      const metalMat = createDeskMat(usePbr, '#3a4a75', 0.32, 0.72);
      const brassMat = createDeskMat(usePbr, '#FFD166', 0.28, 0.78);
      const armMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.36), brassMat);
      armMesh.position.set(0, 0.06, -0.14);
      catapultArmPivot.add(armMesh);

      const spoonMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.09, 0.035, 10), metalMat);
      spoonMesh.position.set(0, 0.08, -0.32);
      catapultArmPivot.add(spoonMesh);

      mergeRigid(catapultArmPivot, directMeshes(catapultArmPivot), true);
      return catapultArmPivot;
    }),
  );
  const catapultPieMesh = assets.copy('pie', () => buildMiniPieMesh(preset.cylinderSegments));
  catapultPieMesh.scale.setScalar(0.82);
  catapultPieMesh.position.set(0, 0.13, -0.32);
  catapultArmPivot.add(catapultPieMesh);

  // Ancres précises pour trajectoire de tarte et impact buste
  const launchAnchor = new THREE.Object3D();
  launchAnchor.position.set(0.32, 1.38, 0.36);
  group.add(launchAnchor);

  const hitAnchor = new THREE.Object3D();
  hitAnchor.position.set(0, 1.28, -0.26);
  group.add(hitAnchor);

  const tempColor = new THREE.Color();
  const tempPos = new THREE.Vector3();

  const update = (timeSec: number, seat: Stage3DSeatViewModel, showReadyPie: boolean): void => {
    plateHandle.liftTo?.(seat.lift ?? 0);
    redrawDeskPlate(
      plateHandle,
      seat.name,
      seat.podiumColor,
      seat.score,
      seat.lives,
      seat.maxLives,
      seat.eliminated,
      seat.revealVerdict,
      seat.lift !== undefined ? seat.rank : undefined,
    );

    // Enfoncement physique du buzzer quand le joueur verrouille son choix
    const targetBtnY = seat.buzzPressed ? 1.015 : 1.045;
    buzzerButton.position.y += (targetBtnY - buzzerButton.position.y) * 0.25;

    if (seat.eliminated) {
      buzzerMat.color.set('#334155');
      haloMat.color.set('#334155');
      haloMat.opacity = 0.25;
    } else if (seat.revealVerdict === 'correct') {
      buzzerMat.color.set('#06D6A0');
      haloMat.color.set('#06D6A0');
      haloMat.opacity = 0.85 + 0.12 * Math.sin(timeSec * 8);
    } else if (seat.revealVerdict === 'wrong') {
      buzzerMat.color.set('#FF5A5F');
      haloMat.color.set('#FF5A5F');
      haloMat.opacity = 0.72;
    } else if (seat.buzzPressed) {
      buzzerMat.color.set('#e5ffff');
      tempColor.set('#00C2FF');
      haloMat.color.copy(tempColor);
      haloMat.opacity = 0.9;
    } else if (seat.highlighted) {
      buzzerMat.color.set('#FFD166');
      haloMat.color.set('#FFD166');
      haloMat.opacity = 0.82 + 0.18 * Math.sin(timeSec * 6);
    } else {
      buzzerMat.color.set('#FF3B4E');
      tempColor.set(seat.podiumColor);
      haloMat.color.copy(tempColor);
      if (seat.rank === 1 && seat.score > 0) {
        haloMat.color.lerp(tempColor.set('#FFD166'), 0.65);
        haloMat.opacity = 0.78;
      } else haloMat.opacity = 0.45;
    }

    // Catapulte visible et animée pendant la visée / tir
    catapultGroup.visible = showReadyPie || seat.animState === 'aiming';
    catapultPieMesh.visible = showReadyPie;
    if (seat.animState === 'aiming') {
      const cockAngle = -0.35 - Math.sin(seat.animProgress * Math.PI * 0.5) * 0.85;
      catapultArmPivot.rotation.x = cockAngle;
    } else if (!showReadyPie && catapultGroup.visible) {
      // Claque vers l'avant au tir
      catapultArmPivot.rotation.x = 0.6;
    } else {
      catapultArmPivot.rotation.x = -0.15;
    }
  };

  return {
    group,
    seatIndex,
    basePosition: position.clone(),
    baseYaw: yaw,
    plateHandle,
    buzzerButton,
    buzzerMat,
    haloMat,
    catapultGroup,
    catapultArmPivot,
    catapultPieMesh,
    launchAnchor,
    hitAnchor,
    update,
    getLaunchWorldPos: (out: THREE.Vector3) =>
      launchAnchor.getWorldPosition(tempPos) && out.copy(tempPos),
    getHitTargetWorldPos: (out: THREE.Vector3) =>
      hitAnchor.getWorldPosition(tempPos) && out.copy(tempPos),
  };
}
