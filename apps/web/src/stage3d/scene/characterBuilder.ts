import { directMeshes, mergeRigid, type SeatAssets } from './batching';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityPresetConfig } from '../config';
import type { Stage3DRickViewModel, Stage3DSeatViewModel } from '../types';
import type { FbxAssetLibrary, FbxCharacterInstance } from './fbxCharacterLoader';

interface CharacterVisualSpec {
  skin: string;
  outfit: string;
  pants: string;
  shoes: string;
  hair: string;
}

const CHAR_SPECS: Record<string, CharacterVisualSpec> = {
  'char-1': {
    skin: '#fad2c2',
    outfit: '#f15bb5',
    pants: '#232946',
    shoes: '#ffd166',
    hair: '#f15bb5',
  },
  'char-2': {
    skin: '#f6c6a8',
    outfit: '#ff5a5f',
    pants: '#1a202c',
    shoes: '#e2e8f0',
    hair: '#1e1b2e',
  },
  'char-3': {
    skin: '#fbe0c8',
    outfit: '#e2e8f0',
    pants: '#cbd5e1',
    shoes: '#00c2ff',
    hair: '#5c4033',
  },
  'char-4': {
    skin: '#e9b48c',
    outfit: '#ff9f1c',
    pants: '#3b2f2f',
    shoes: '#1e1b2e',
    hair: '#1e1b2e',
  },
  'char-5': {
    skin: '#f8d6bf',
    outfit: '#06d6a0',
    pants: '#1e293b',
    shoes: '#ffffff',
    hair: '#f8fafc',
  },
  'char-6': {
    skin: '#e0a37e',
    outfit: '#9b5de5',
    pants: '#240046',
    shoes: '#ffd166',
    hair: '#9b5de5',
  },
  'char-7': {
    skin: '#f5cba7',
    outfit: '#c69363',
    pants: '#3b2f2f',
    shoes: '#1f1610',
    hair: '#4a3525',
  },
  'char-8': {
    skin: '#f9d3b4',
    outfit: '#f8fafc',
    pants: '#334155',
    shoes: '#1e1b2e',
    hair: '#5c4033',
  },
};

function mat(usePbr: boolean, color: string, roughness = 0.65, metalness = 0.08): THREE.Material {
  if (usePbr) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }
  return new THREE.MeshLambertMaterial({ color });
}

function mergeTransformedGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((geo) => {
    const out = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    return out;
  });
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) {
    g.dispose();
  }
  if (!merged) {
    throw new Error('Échec de la fusion des géométries 3D.');
  }
  return merged;
}

function buildCreamSplatGroup(segments: number, compact: boolean): THREE.Group {
  const g = new THREE.Group();
  const creamMat = new THREE.MeshLambertMaterial({ color: '#fffdf7' });
  const parts: THREE.BufferGeometry[] = [];

  const segs = compact ? 10 : segments;
  const centerGeo = new THREE.SphereGeometry(
    0.16,
    Math.max(8, segs),
    Math.max(6, Math.floor(segs * 0.6)),
  );
  centerGeo.scale(1.15, 0.9, 0.38);
  parts.push(centerGeo);

  // Éclaboussures satellites fusionnées en 1 seul draw call
  const blobs = [
    [-0.14, 0.09, 0.06],
    [0.15, 0.06, 0.055],
    [-0.11, -0.1, 0.065],
    [0.12, -0.11, 0.05],
    [0.0, 0.14, 0.048],
    [0.02, -0.16, 0.045],
  ];
  for (const [x, y, r] of blobs) {
    const bGeo = new THREE.SphereGeometry(1, compact ? 6 : 7, compact ? 4 : 6);
    const radius = r ?? 0.05;
    bGeo.scale(radius * 1.1, radius * 1.3, radius * 0.5);
    bGeo.translate(x ?? 0, y ?? 0, 0.01);
    parts.push(bGeo);
  }

  const mergedGeo = mergeTransformedGeometries(parts);
  g.add(new THREE.Mesh(mergedGeo, creamMat));
  return g;
}

function buildEyes(radius: number, pupil: number, offset: number, compact = false): THREE.Group {
  const group = new THREE.Group();
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  const dark = new THREE.MeshBasicMaterial({ color: '#111827' });
  const eyeGeo = new THREE.SphereGeometry(radius, 8, compact ? 6 : 8);
  const pupilGeo = new THREE.SphereGeometry(pupil, 6, compact ? 4 : 6);
  for (const x of [-0.075, 0.075]) {
    const eye = new THREE.Mesh(eyeGeo, white);
    const dot = new THREE.Mesh(pupilGeo, dark);
    eye.position.x = x;
    dot.position.set(x, 0, offset);
    group.add(eye, dot);
  }
  mergeRigid(group, directMeshes(group), true);
  return group;
}

export interface CharacterRig {
  group: THREE.Group;
  seatIndex: number;
  applyAvatar: (avatarId: string) => void;
  update: (
    timeSec: number,
    dtSec: number,
    seat: Stage3DSeatViewModel,
    seatPositions: readonly THREE.Vector3[],
  ) => void;
  soleHeight: () => number;
  fbxTarget: (out: THREE.Vector3) => boolean;
  disposeFbx: () => void;
}

function buildAccessoryGroup(avatarId: string, usePbr: boolean, segs: number): THREE.Group {
  const g = new THREE.Group();
  if (avatarId === 'char-1') {
    // Mamie Punk : crête fluo + lunettes dorées
    const crestMat = mat(usePbr, '#f15bb5', 0.5, 0.05);
    for (let i = -1; i <= 1; i += 1) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, 0.22, 6), crestMat);
      spike.position.set(0, 0.27 - Math.abs(i) * 0.03, i * 0.09);
      spike.rotation.x = i * 0.3;
      g.add(spike);
    }
    const glassesMat = mat(usePbr, '#ffd166', 0.25, 0.8);
    const rimL = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.011, 6, 12), glassesMat);
    rimL.position.set(-0.075, 0.035, 0.205);
    const rimR = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.011, 6, 12), glassesMat);
    rimR.position.set(0.075, 0.035, 0.205);
    g.add(rimL, rimR);
  } else if (avatarId === 'char-2') {
    // Rockeur : banane noire + bandeau rouge
    const hair = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.14, 0.32),
      mat(usePbr, '#1e1b2e', 0.55),
    );
    hair.position.set(0, 0.2, 0.02);
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.215, 0.022, 6, Math.max(12, segs)),
      mat(usePbr, '#ff5a5f', 0.5),
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.11;
    g.add(hair, band);
  } else if (avatarId === 'char-3') {
    // Astronaute : anneau casque + antenne
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.024, 6, Math.max(14, segs)),
      mat(usePbr, '#e2e8f0', 0.25, 0.6),
    );
    ring.position.set(0, 0.02, 0.04);
    const antenna = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.012, 0.24, 6),
      mat(usePbr, '#cbd5e1', 0.3, 0.7),
    );
    antenna.position.set(0.16, 0.25, 0);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), mat(usePbr, '#ff5a5f'));
    tip.position.set(0.16, 0.37, 0);
    g.add(ring, antenna, tip);
  } else if (avatarId === 'char-4') {
    // Pirate : tricorne + bandeau œil
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.2, 3), mat(usePbr, '#1e1b2e', 0.75));
    hat.position.set(0, 0.25, 0);
    hat.rotation.y = Math.PI / 2;
    const patch = new THREE.Mesh(new THREE.CircleGeometry(0.048, 8), mat(usePbr, '#111111'));
    patch.position.set(0.075, 0.035, 0.215);
    g.add(hat, patch);
  } else if (avatarId === 'char-5') {
    // Savant fou : cheveux blancs + lunettes vertes
    const tuftGeo = new THREE.ConeGeometry(0.07, 0.18, 5);
    const tuftMat = mat(usePbr, '#f8fafc', 0.8);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI - Math.PI / 2;
      const t = new THREE.Mesh(tuftGeo, tuftMat);
      t.position.set(Math.sin(a) * 0.23, 0.12 + Math.cos(a) * 0.08, -0.02);
      t.rotation.z = -a * 0.85;
      g.add(t);
    }
    const goggleMat = mat(usePbr, '#06d6a0', 0.2, 0.4);
    const gL = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 10), goggleMat);
    gL.rotation.x = Math.PI / 2;
    gL.position.set(-0.075, 0.035, 0.2);
    const gR = gL.clone();
    gR.position.x = 0.075;
    g.add(gL, gR);
  } else if (avatarId === 'char-6') {
    // Catcheur : masque violet + corne or
    const mask = new THREE.Mesh(
      new THREE.TorusGeometry(0.205, 0.028, 6, Math.max(12, segs)),
      mat(usePbr, '#9b5de5', 0.45),
    );
    mask.position.set(0, 0.06, 0.03);
    const star = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.055),
      mat(usePbr, '#ffd166', 0.25, 0.7),
    );
    star.position.set(0, 0.18, 0.18);
    g.add(mask, star);
  } else if (avatarId === 'char-7') {
    // Détective : fédora
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.34, 0.035, Math.max(12, segs)),
      mat(usePbr, '#5c4033', 0.8),
    );
    brim.position.y = 0.16;
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.21, 0.16, Math.max(12, segs)),
      mat(usePbr, '#6f4e37', 0.8),
    );
    crown.position.y = 0.25;
    const ribbon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.205, 0.215, 0.04, Math.max(12, segs)),
      mat(usePbr, '#ffd166', 0.4),
    );
    ribbon.position.y = 0.19;
    g.add(brim, crown, ribbon);
  } else {
    // Chef Cuisto : toque blanche volumineuse
    const chefMat = mat(usePbr, '#ffffff', 0.7);
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.2, 0.14, Math.max(10, segs)),
      chefMat,
    );
    band.position.y = 0.2;
    const puff = new THREE.Mesh(
      new THREE.SphereGeometry(0.23, Math.max(10, segs), Math.max(8, Math.floor(segs * 0.6))),
      chefMat,
    );
    puff.scale.set(1.05, 0.72, 1.05);
    puff.position.y = 0.34;
    const mustache = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.025, 0.028),
      mat(usePbr, '#5c4033', 0.8),
    );
    mustache.position.set(0, -0.045, 0.215);
    g.add(band, puff, mustache);
  }
  mergeRigid(g, directMeshes(g), true);
  return g;
}

export function buildCharacter3D(
  seatIndex: number,
  initialAvatarId: string,
  basePosition: THREE.Vector3,
  baseYaw: number,
  preset: QualityPresetConfig,
  shadowTex: THREE.CanvasTexture,
  assets: SeatAssets,
  fbxLibrary?: FbxAssetLibrary,
): CharacterRig {
  const usePbr = preset.id === 'high';
  const segs = Math.max(8, preset.sphereSegments);
  // Les sièges rapprochés (5 à 8 joueurs) occupent moins de pixels à l'écran.
  const compact = assets.count > 4 && preset.id !== 'high';
  const cylSegs = compact ? Math.min(12, preset.cylinderSegments) : preset.cylinderSegments;
  const detail = compact ? Math.min(12, segs) : segs;

  const group = new THREE.Group();
  group.name = `player-char-${seatIndex}`;
  group.position.set(basePosition.x, basePosition.y, basePosition.z);
  group.rotation.y = baseYaw;

  // Ombre de contact sous les pieds du candidat
  group.add(assets.contactShadow(shadowTex, 0.95, 0.01, -0.26));

  // Ancrage local derrière le pupitre (corps entièrement visible autour/au-dessus)
  const bodyRoot = new THREE.Group();
  bodyRoot.position.set(0, 0, -0.26);
  group.add(bodyRoot);

  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.72, 0);
  bodyRoot.add(pelvis);

  const skinMat = mat(usePbr, '#fad2c2', 0.58, 0.04) as
    THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  const outfitMat = mat(usePbr, '#ff5a5f', 0.55, 0.08) as
    THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  const pantsMat = mat(usePbr, '#1e293b', 0.72, 0.05) as
    THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  const shoesMat = mat(usePbr, '#ffd166', 0.4, 0.15) as
    THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  // Jambes & chaussures
  const legGeo = assets.geometry(
    'leg',
    () => new THREE.CylinderGeometry(0.085, 0.072, 0.58, cylSegs),
  );
  const shoeGeo = assets.geometry('shoe', () => new THREE.BoxGeometry(0.14, 0.09, 0.24));

  const leftHip = new THREE.Group();
  leftHip.position.set(-0.13, 0, 0);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.y = -0.32;
  leftLeg.castShadow = preset.enableShadows;
  const leftShoe = new THREE.Mesh(shoeGeo, shoesMat);
  leftShoe.position.set(0, -0.66, 0.05);
  leftHip.add(leftLeg, leftShoe);

  const rightHip = new THREE.Group();
  rightHip.position.set(0.13, 0, 0);
  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.y = -0.32;
  rightLeg.castShadow = preset.enableShadows;
  const rightShoe = new THREE.Mesh(shoeGeo, shoesMat);
  rightShoe.position.set(0, -0.66, 0.05);
  rightHip.add(rightLeg, rightShoe);

  pelvis.add(leftHip, rightHip);

  // Torse articulé
  const torso = new THREE.Group();
  torso.position.set(0, 0.06, 0);
  pelvis.add(torso);

  const torsoMesh = new THREE.Mesh(
    assets.geometry(
      'torso',
      () =>
        new THREE.CapsuleGeometry(
          0.24,
          0.28,
          Math.max(compact ? 3 : 4, Math.floor(detail * 0.3)),
          detail,
        ),
    ),
    outfitMat,
  );
  torsoMesh.position.y = 0.28;
  torsoMesh.castShadow = preset.enableShadows;
  torso.add(torsoMesh);

  // Trace de crème attachée au torse (suit le recul / respiration après impact !)
  const chestSplat = assets.copy('splat', () => buildCreamSplatGroup(segs, compact));
  chestSplat.position.set(0.02, 0.36, 0.23);
  chestSplat.visible = false;
  torso.add(chestSplat);

  // Bras articulés (épaule -> bras -> main)
  const armGeo = assets.geometry(
    'arm',
    () => new THREE.CylinderGeometry(0.062, 0.052, 0.36, cylSegs),
  );
  const handGeo = assets.geometry(
    'hand',
    () => new THREE.SphereGeometry(0.068, Math.max(8, Math.floor(detail * 0.6)), compact ? 6 : 8),
  );

  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.29, 0.44, 0);
  const leftArm = new THREE.Mesh(armGeo, outfitMat);
  leftArm.position.y = -0.17;
  leftArm.castShadow = preset.enableShadows;
  const leftHand = new THREE.Mesh(handGeo, skinMat);
  leftHand.position.y = -0.36;
  leftShoulder.add(leftArm, leftHand);

  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(0.29, 0.44, 0);
  const rightArm = new THREE.Mesh(armGeo, outfitMat);
  rightArm.position.y = -0.17;
  rightArm.castShadow = preset.enableShadows;
  const rightHand = new THREE.Mesh(handGeo, skinMat);
  rightHand.position.y = -0.36;
  rightShoulder.add(rightArm, rightHand);

  torso.add(leftShoulder, rightShoulder);

  // Tête expressive
  const head = new THREE.Group();
  head.position.set(0, 0.72, 0);
  torso.add(head);

  const headMesh = new THREE.Mesh(
    assets.geometry(
      'head',
      () => new THREE.SphereGeometry(0.22, segs, Math.max(8, Math.floor(segs * 0.75))),
    ),
    skinMat,
  );
  headMesh.castShadow = preset.enableShadows;
  head.add(headMesh);

  // Yeux + pupilles + bouche
  const eyes = assets.copy('eyes', () => buildEyes(0.044, 0.022, 0.032, compact));
  eyes.position.set(0, 0.035, 0.19);
  head.add(eyes);
  const mouth = assets.copy('mouth', () => {
    const g = new THREE.Group();
    g.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.034, 0.02),
        new THREE.MeshBasicMaterial({ color: '#7a1628' }),
      ),
    );
    return g;
  });
  mouth.position.set(0, -0.075, 0.198);
  head.add(mouth);

  // Trace de crème secondaire sur le visage (impact pie-fight)
  const faceSplat = assets.copy('splat', () => buildCreamSplatGroup(segs, compact));
  faceSplat.scale.setScalar(0.68);
  faceSplat.position.set(-0.04, 0.01, 0.21);
  faceSplat.visible = false;
  head.add(faceSplat);

  // Conteneur accessoire spécifique à l'avatar
  // Réutiliser un seul modèle par accessoire, même quand les avatars sont dupliqués.
  const accessories = Object.keys(CHAR_SPECS).map((id) => {
    const model = assets.copy(id, () => buildAccessoryGroup(id, usePbr, segs));
    head.add(model);
    return { id, model };
  });

  // Conteneur pour vrai modèle 3D FBX riggé Mixamo (ex. /assets/models/characters/char-1.fbx)
  const fbxAnchor = new THREE.Group();
  fbxAnchor.position.set(0, 0, -0.26);
  group.add(fbxAnchor);

  // Les mailles ajoutées après le batching appartiennent à cette instance FBX.
  function addCream(anchor: THREE.Group, size: number) {
    const mark = buildCreamSplatGroup(segs, compact);
    mark.scale.set(size, size, size * 0.8);
    anchor.add(mark);
  }

  let activeFbx: FbxCharacterInstance | null = null;
  let fbxRequestToken = 0;

  const disposeFbx = (): void => {
    fbxRequestToken += 1;
    if (activeFbx) {
      fbxAnchor.remove(activeFbx.root);
      activeFbx.dispose();
      activeFbx = null;
    }
    bodyRoot.visible = true;
  };

  let currentAvatarId = '';
  const applyAvatar = (avatarId: string): void => {
    if (currentAvatarId === avatarId) {
      return;
    }
    currentAvatarId = avatarId;
    const spec = CHAR_SPECS[avatarId] ?? CHAR_SPECS['char-1']!;
    skinMat.color.set(spec.skin);
    outfitMat.color.set(spec.outfit);
    pantsMat.color.set(spec.pants);
    shoesMat.color.set(spec.shoes);

    for (const { id, model } of accessories) model.visible = id === avatarId;

    // Charge le modèle FBX Mixamo s'il existe dans assets/models/characters/<avatarId>.fbx
    disposeFbx();
    if (fbxLibrary) {
      const token = fbxRequestToken;
      const url = `/assets/models/characters/${encodeURIComponent(avatarId)}.fbx`;
      void fbxLibrary.loadCharacter(url, preset).then((instance) => {
        if (!instance) {
          return;
        }
        if (token !== fbxRequestToken) {
          instance.dispose();
          return;
        }
        addCream(instance.face, 0.76);
        addCream(instance.chest, 0.83);
        activeFbx = instance;
        fbxAnchor.add(instance.root);
        bodyRoot.visible = false;
      });
    }
  };
  applyAvatar(initialAvatarId);

  const phaseOffset = seatIndex * 1.37;

  const update = (
    timeSec: number,
    dtSec: number,
    seat: Stage3DSeatViewModel,
    seatPositions: readonly THREE.Vector3[],
  ): void => {
    applyAvatar(seat.avatarId);

    if (activeFbx) {
      activeFbx.playState(seat.animState);
      activeFbx.update(dtSec);
      activeFbx.face.visible = activeFbx.chest.visible = seat.hasPieSplat;
      if (seat.lookAtSeatIndex !== null && seatPositions[seat.lookAtSeatIndex]) {
        const targetPos = seatPositions[seat.lookAtSeatIndex]!;
        const dx = targetPos.x - basePosition.x;
        const dz = targetPos.z - basePosition.z;
        const targetAngle = Math.atan2(dx, dz) - baseYaw;
        fbxAnchor.rotation.y = Math.max(-0.55, Math.min(0.55, targetAngle * 0.5));
      } else {
        fbxAnchor.rotation.y = 0;
      }
      return;
    }

    chestSplat.visible = seat.hasPieSplat;
    faceSplat.visible = seat.hasPieSplat;

    // Clignement d'yeux périodique naturel
    const blinkCycle = (timeSec + phaseOffset * 0.7) % 4.3;
    const blinking = blinkCycle > 4.16;
    const eyeScaleY = blinking ? 0.12 : 1;

    // Reset de base (respiration douce + léger transfert d'appui)
    const breath = Math.sin(timeSec * 2.4 + phaseOffset);
    let rootY = 0;
    let bodyYaw = 0;
    let pelvisY = 0.72 + breath * 0.015;
    let torsoPitch = breath * 0.025;
    let torsoRoll = Math.sin(timeSec * 1.1 + phaseOffset) * 0.03;
    let headYaw = Math.sin(timeSec * 0.8 + phaseOffset) * 0.09;
    let headPitch = 0;
    let lShoulderX = -0.18 + breath * 0.05;
    let rShoulderX = -0.18 - breath * 0.05;
    let lShoulderZ = 0.16;
    let rShoulderZ = -0.16;
    let lHipX = 0;
    let rHipX = 0;
    let mouthSX = 1;
    let mouthSY = 0.8;

    // Regard optionnel vers un autre siège
    if (seat.lookAtSeatIndex !== null && seatPositions[seat.lookAtSeatIndex]) {
      const targetPos = seatPositions[seat.lookAtSeatIndex]!;
      const dx = targetPos.x - basePosition.x;
      const dz = targetPos.z - basePosition.z;
      const targetAngle = Math.atan2(dx, dz) - baseYaw;
      headYaw = Math.max(-0.85, Math.min(0.85, targetAngle * 0.65));
      bodyYaw = Math.max(-0.42, Math.min(0.42, targetAngle * 0.35));
    }

    switch (seat.animState) {
      case 'thinking': {
        torsoPitch = 0.14;
        headPitch = -0.06;
        headYaw += Math.sin(timeSec * 1.9 + phaseOffset) * 0.14;
        rShoulderX = -1.25;
        rShoulderZ = 0.25;
        lShoulderX = -0.4;
        mouthSX = 0.7;
        mouthSY = 0.65;
        break;
      }
      case 'buzz_lock': {
        const strike = Math.sin(seat.animProgress * Math.PI);
        torsoPitch = 0.24 * strike;
        rShoulderX = -0.95 - strike * 0.38;
        lShoulderX = -0.5 * strike;
        pelvisY = 0.72 - strike * 0.05;
        mouthSX = 1.25;
        mouthSY = 1.5;
        break;
      }
      case 'joy': {
        const hop = Math.abs(Math.sin(timeSec * 7.2 + phaseOffset));
        rootY = hop * (0.13 + 0.04 * (seatIndex % 4));
        lShoulderX = -2.45 + Math.sin(timeSec * 9.0 + phaseOffset) * 0.28;
        rShoulderX = -2.45 - Math.sin(timeSec * 9.0 + phaseOffset) * 0.28;
        lShoulderZ = seatIndex % 2 === 0 ? 0.48 : 0.16;
        rShoulderZ = seatIndex % 2 === 1 ? -0.48 : -0.18;
        torsoPitch = -0.08 + hop * 0.08;
        headPitch = -0.14;
        mouthSX = 1.55;
        mouthSY = 2.0;
        break;
      }
      case 'disappointment': {
        const slump = Math.sin(timeSec * 4.5 + phaseOffset);
        pelvisY = 0.64;
        torsoPitch = 0.3;
        headPitch = 0.24;
        headYaw += slump * 0.18;
        lShoulderX = 0.12;
        rShoulderX = 0.12;
        lShoulderZ = 0.06;
        rShoulderZ = -0.06;
        mouthSX = 0.85;
        mouthSY = 0.55;
        break;
      }
      case 'aiming': {
        torsoPitch = 0.1;
        rShoulderX = -1.6 - Math.sin(seat.animProgress * Math.PI) * 0.5;
        lShoulderX = -0.9;
        lShoulderZ = 0.32;
        mouthSX = 1.3;
        mouthSY = 1.1;
        break;
      }
      case 'impact': {
        const p = seat.animProgress;
        const recoil = p < 0.25 ? p / 0.25 : Math.max(0, 1 - (p - 0.25) / 0.75);
        torsoPitch = -0.62 * recoil;
        headPitch = -0.35 * recoil;
        pelvisY = 0.72 - 0.14 * recoil;
        lHipX = 0.28 * recoil;
        rHipX = -0.22 * recoil;
        lShoulderX = -1.2 * recoil;
        rShoulderX = -1.35 * recoil;
        lShoulderZ = 0.85 * recoil + 0.15;
        rShoulderZ = -0.85 * recoil - 0.15;
        torsoRoll = Math.sin(p * Math.PI * 5) * 0.16 * recoil;
        mouthSX = 1.4;
        mouthSY = 2.5;
        break;
      }
      case 'neighbor_flinch': {
        const flinch = Math.sin(seat.animProgress * Math.PI);
        torsoRoll = (seatIndex < 2 ? 0.18 : -0.18) * flinch;
        lShoulderX = -1.65 * flinch;
        rShoulderX = -1.65 * flinch;
        pelvisY = 0.72 - 0.08 * flinch;
        mouthSX = 1.1;
        mouthSY = 1.9;
        break;
      }
      case 'eliminated': {
        pelvisY = 0.56;
        torsoPitch = 0.42;
        headPitch = 0.34;
        lShoulderX = 0.2;
        rShoulderX = 0.2;
        lShoulderZ = 0.05;
        rShoulderZ = -0.05;
        mouthSX = 0.75;
        mouthSY = 0.5;
        break;
      }
      default:
        break;
    }

    if (seat.lookAtHost) headYaw = Math.max(-0.74, -0.36 - seatIndex * 0.07);
    bodyRoot.position.y = rootY;
    bodyRoot.rotation.y = bodyYaw;
    pelvis.position.y = pelvisY;
    torso.rotation.set(torsoPitch, 0, torsoRoll);
    head.rotation.set(headPitch, headYaw, 0);
    leftShoulder.rotation.set(lShoulderX, 0, lShoulderZ);
    rightShoulder.rotation.set(rShoulderX, 0, rShoulderZ);
    leftHip.rotation.x = lHipX;
    rightHip.rotation.x = rHipX;
    eyes.scale.y = seat.animState === 'impact' ? 1.35 : eyeScaleY;
    mouth.scale.set(mouthSX, mouthSY, 1);
  };

  return {
    group,
    seatIndex,
    applyAvatar,
    update,
    disposeFbx,
    fbxTarget: (out) => {
      if (!activeFbx) return false;
      activeFbx.face.getWorldPosition(out);
      return true;
    },
    soleHeight: () => (activeFbx ? activeFbx.soleHeight() : pelvis.position.y - 0.705),
  };
}

export interface RickHost3DRig {
  group: THREE.Group;
  position: THREE.Vector3;
  update: (timeSec: number, dtSec: number, rick: Stage3DRickViewModel) => void;
  disposeFbx: () => void;
}

/**
 * Présentateur Rick 3D articulé sur son propre pupitre à gauche de l'avant-scène.
 */
export function buildRickHost3D(
  preset: QualityPresetConfig,
  shadowTex: THREE.CanvasTexture,
  fbxLibrary?: FbxAssetLibrary,
): RickHost3DRig {
  const usePbr = preset.id === 'high';
  const segs = Math.max(10, preset.sphereSegments);
  const cylSegs = Math.max(8, preset.cylinderSegments);

  const group = new THREE.Group();
  group.name = 'rick-host-3d';
  const position = new THREE.Vector3(-4.25, 0, 0.75);
  group.position.copy(position);
  group.rotation.y = 0.52;

  // Ombre de contact
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 1.35),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.76,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  group.add(shadow);

  // Halo or du présentateur
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.72, 24),
    new THREE.MeshBasicMaterial({
      color: '#FFD166',
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
    }),
  );
  halo.material.forceSinglePass = true;
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.014;
  group.add(halo);

  // Pupitre animateur compact
  const desk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.42, 0.92, cylSegs),
    mat(usePbr, '#5b21b6', 0.38, 0.4),
  );
  desk.position.set(-0.22, 0.46, 0.48);
  desk.castShadow = preset.enableShadows;

  const deskBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.38, 0.025, 6, cylSegs),
    new THREE.MeshBasicMaterial({ color: '#00C2FF' }),
  );
  deskBand.rotation.x = Math.PI / 2;
  deskBand.position.copy(desk.position);
  deskBand.position.y = 0.88;
  group.add(deskBand);

  // Corps de Rick
  const body = new THREE.Group();
  group.add(body);
  if (fbxLibrary) group.add(desk);
  else body.add(desk);

  const pantsMat = mat(usePbr, '#4b3b2a', 0.75);
  const shoeMat = mat(usePbr, '#1e1b2e', 0.5);
  const coatMat = mat(usePbr, '#f8fafc', 0.62);
  const shirtMat = mat(usePbr, '#7fe7dc', 0.55);
  const skinMat = mat(usePbr, '#e8d8c8', 0.58);
  const hairMat = mat(usePbr, '#9ad7f5', 0.68);

  const legGeo = new THREE.CylinderGeometry(0.08, 0.068, 0.68, cylSegs);
  const legL = new THREE.Mesh(legGeo, pantsMat);
  legL.position.set(-0.12, 0.38, 0);
  const legR = legL.clone();
  legR.position.x = 0.12;
  const shoeL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.24), shoeMat);
  shoeL.position.set(-0.12, 0.045, 0.04);
  const shoeR = shoeL.clone();
  shoeR.position.x = 0.12;
  body.add(legL, legR, shoeL, shoeR);

  const torso = new THREE.Group();
  torso.position.y = 0.74;
  body.add(torso);

  const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.72, cylSegs), coatMat);
  coat.position.y = 0.36;
  coat.castShadow = preset.enableShadows;
  torso.add(coat);

  const tshirt = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.44, 0.06), shirtMat);
  tshirt.position.set(0, 0.46, 0.235);
  torso.add(tshirt);

  // Bras gauche (salut) & bras droit (micro doré)
  const armGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.42, cylSegs);
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-0.3, 0.62, 0);
  const leftArm = new THREE.Mesh(armGeo, coatMat);
  leftArm.position.y = -0.18;
  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), skinMat);
  leftHand.position.y = -0.4;
  leftShoulder.add(leftArm, leftHand);

  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(0.3, 0.62, 0);
  const rightArm = new THREE.Mesh(armGeo, coatMat);
  rightArm.position.y = -0.18;
  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), skinMat);
  rightHand.position.y = -0.4;

  // Micro de plateau télé doré
  const micHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.018, 0.22, 8),
    mat(usePbr, '#334155', 0.4, 0.6),
  );
  micHandle.position.set(0, -0.42, 0.08);
  micHandle.rotation.x = Math.PI * 0.35;
  const micHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 10, 10),
    mat(usePbr, '#ffd166', 0.25, 0.8),
  );
  micHead.position.set(0, 0.13, 0);
  micHandle.add(micHead);
  rightShoulder.add(rightArm, rightHand, micHandle);
  torso.add(leftShoulder, rightShoulder);

  // Tête ovale caractéristique + cheveux hérissés bleus + monosourcil
  const head = new THREE.Group();
  head.position.set(0, 0.96, 0);
  torso.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.23, segs, segs), skinMat);
  skull.scale.set(0.95, 1.18, 0.92);
  skull.castShadow = preset.enableShadows;
  head.add(skull);

  // Couronne de pointes bleues en étoile fusionnée en 1 seul draw call
  const spikeParts: THREE.BufferGeometry[] = [];
  const tempMat4 = new THREE.Matrix4();
  const tempEuler = new THREE.Euler();
  const tempQuat = new THREE.Quaternion();
  const tempVec = new THREE.Vector3();
  const unitScale = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < 9; i += 1) {
    const angle = (i / 9) * Math.PI * 2;
    const spikeGeo = new THREE.ConeGeometry(0.085, 0.28, 6);
    tempEuler.set(-0.35, 0, angle - Math.PI / 2);
    tempQuat.setFromEuler(tempEuler);
    tempVec.set(Math.cos(angle) * 0.19, 0.12 + Math.sin(angle) * 0.18, -0.1);
    tempMat4.compose(tempVec, tempQuat, unitScale);
    spikeGeo.applyMatrix4(tempMat4);
    spikeParts.push(spikeGeo);
  }
  const mergedSpikes = new THREE.Mesh(mergeTransformedGeometries(spikeParts), hairMat);
  mergedSpikes.castShadow = preset.enableShadows;
  head.add(mergedSpikes);

  // Yeux & monosourcil
  const eyes = buildEyes(0.052, 0.02, 0.04);
  eyes.position.set(0, 0.05, 0.185);
  head.add(eyes);

  const unibrow = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.042, 0.04), hairMat);
  unibrow.position.set(0, 0.125, 0.195);
  head.add(unibrow);

  // Mâchoire articulée (parle quand Rick lit / réagit)
  const jaw = new THREE.Mesh(
    new THREE.SphereGeometry(0.058, 8, 6),
    new THREE.MeshBasicMaterial({ color: '#7a1628' }),
  );
  jaw.scale.set(1.25, 0.45, 0.5);
  jaw.position.set(0, -0.11, 0.19);
  head.add(jaw);

  // Le micro suit l'épaule, sans pivot animé supplémentaire.
  micHead.position.applyEuler(micHandle.rotation).add(micHandle.position);
  rightShoulder.add(micHead);
  for (const segment of [body, torso, leftShoulder, rightShoulder]) {
    mergeRigid(segment, directMeshes(segment), true);
  }
  mergeRigid(head, [skull, mergedSpikes], true);
  // Conteneur FBX optionnel pour Rick (/assets/models/host/rick.fbx)
  let rickFbx: FbxCharacterInstance | null = null;
  let rickDisposed = false;
  if (fbxLibrary) {
    void fbxLibrary.loadCharacter('/assets/models/host/rick.fbx', preset).then((instance) => {
      if (!instance) {
        return;
      }
      if (rickDisposed) {
        instance.dispose();
        return;
      }
      rickFbx = instance;
      group.add(instance.root);
      body.visible = false;
    });
  }

  const update = (timeSec: number, dtSec: number, rick: Stage3DRickViewModel): void => {
    if (rickFbx) {
      rickFbx.playHostMood(
        rick.speaking || rick.mood === 'speaking',
        rick.wave,
        rick.mood === 'clash',
      );
      rickFbx.update(dtSec);
      (halo.material as THREE.MeshBasicMaterial).opacity = rick.highlight
        ? 0.82 + 0.15 * Math.sin(timeSec * 6)
        : 0.42;
      return;
    }

    const breath = Math.sin(timeSec * 2.1);
    torso.position.y = 0.74 + breath * 0.015;
    head.rotation.y = Math.sin(timeSec * 0.9) * 0.16;

    if (rick.speaking || rick.mood === 'speaking') {
      jaw.scale.y = 0.45 + Math.abs(Math.sin(timeSec * 16)) * 0.95;
      rightShoulder.rotation.set(-1.35 + Math.sin(timeSec * 4) * 0.1, 0, -0.2);
    } else if (rick.mood === 'celebrate' || rick.wave) {
      jaw.scale.y = 0.85;
      leftShoulder.rotation.set(-2.2 + Math.sin(timeSec * 6.5) * 0.35, 0, 0.55);
      rightShoulder.rotation.set(-1.6, 0, -0.35);
    } else if (rick.mood === 'clash') {
      jaw.scale.y = 1.2;
      leftShoulder.rotation.set(-1.7, 0, 0.7);
      rightShoulder.rotation.set(-1.7, 0, -0.7);
      unibrow.rotation.z = Math.sin(timeSec * 14) * 0.08;
    } else if (rick.mood === 'sarcastic') {
      jaw.scale.y = 0.32;
      leftShoulder.rotation.set(-0.6, 0, 0.25);
      rightShoulder.rotation.set(-1.25, 0, -0.2);
      unibrow.rotation.z = -0.12;
    } else {
      jaw.scale.y = 0.36;
      leftShoulder.rotation.set(-0.2 + breath * 0.06, 0, 0.22);
      rightShoulder.rotation.set(-1.15, 0, -0.18);
      unibrow.rotation.z = 0;
    }

    (halo.material as THREE.MeshBasicMaterial).opacity = rick.highlight
      ? 0.82 + 0.15 * Math.sin(timeSec * 6)
      : 0.42;
  };

  const disposeFbx = (): void => {
    rickDisposed = true;
    if (rickFbx) {
      group.remove(rickFbx.root);
      rickFbx.dispose();
      rickFbx = null;
    }
    body.visible = true;
  };

  return { group, position, update, disposeFbx };
}
