import { directMeshes, instanceParts, mergeRigid } from './batching';
import * as THREE from 'three';
import type { QualityPresetConfig } from '../config';
import type { Stage3DSceneState } from '../types';
import {
  createFloorRoughnessTexture,
  createPanoramicScreenTexture,
  createSpotlightBeamTexture,
  createStageFloorTexture,
  redrawPanoramicScreen,
  type PanoramicScreenHandle,
} from './textures';

interface SpotlightRig {
  headPivot: THREE.Object3D;
  lensMat: THREE.MeshBasicMaterial;
  beamMat: THREE.MeshBasicMaterial | null;
  baseAngle: number;
  baseColor: THREE.Color;
  spotLight: THREE.SpotLight | null;
}

interface AudienceMemberData {
  basePos: THREE.Vector3;
  yaw: number;
  phaseOffset: number;
  tier: number;
}

export interface StudioRig {
  group: THREE.Group;
  update: (timeSec: number, state: Stage3DSceneState, camera: THREE.PerspectiveCamera) => void;
}

const AUDIENCE_PALETTE = [
  '#4f6fa8',
  '#7b5ea7',
  '#3e8f8a',
  '#a64d79',
  '#b98344',
  '#496591',
  '#6a558f',
];

function createStudioMaterial(
  usePbr: boolean,
  params: {
    color: string;
    emissive?: string;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
    map?: THREE.Texture;
    roughnessMap?: THREE.Texture;
    side?: THREE.Side;
  },
): THREE.Material {
  if (usePbr) {
    return new THREE.MeshStandardMaterial({
      color: params.color,
      emissive: params.emissive ?? '#000000',
      emissiveIntensity: params.emissiveIntensity ?? 0,
      roughness: params.roughness ?? 0.65,
      metalness: params.metalness ?? 0.12,
      map: params.map,
      roughnessMap: params.roughnessMap,
      side: params.side ?? THREE.FrontSide,
    });
  }
  return new THREE.MeshLambertMaterial({
    color: params.color,
    emissive: params.emissive ?? '#000000',
    emissiveIntensity: params.emissiveIntensity ?? 0,
    map: params.map,
    side: params.side ?? THREE.FrontSide,
  });
}

export function buildStudio3D(preset: QualityPresetConfig): StudioRig {
  const group = new THREE.Group();
  group.name = 'buzz-studio-3d';

  const usePbr = preset.usePbrMaterials;

  // Textures procédurales partagées du studio
  const floorTex = createStageFloorTexture(preset.floorTextureSize);
  const floorRoughTex = usePbr ? createFloorRoughnessTexture(preset.floorTextureSize) : null;
  const beamTex = createSpotlightBeamTexture();
  const screenHandle: PanoramicScreenHandle = createPanoramicScreenTexture(
    preset.screenTextureWidth,
  );

  // === 1. ÉCLAIRAGE CALIBRÉ PAR QUALITÉ ===
  const hemiLight = new THREE.HemisphereLight('#8dc8ff', '#1e1640', 1.15);
  group.add(hemiLight);

  const keyLight = new THREE.DirectionalLight('#ffe9d2', preset.enableShadows ? 2.22 : 1.86);
  keyLight.position.set(3.4, 5.2, 9.4);
  if (preset.enableShadows) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    const d = 8.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0008;
  }
  group.add(keyLight);

  const rimLeft = new THREE.DirectionalLight('#33ddff', 1.08);
  rimLeft.position.set(-8, 5, -6);
  group.add(rimLeft);

  const rimRight = new THREE.DirectionalLight('#ff57b8', 0.94);
  rimRight.position.set(8, 4.5, -5);
  group.add(rimRight);

  let accentPointLeft: THREE.PointLight | null = null;
  let accentPointRight: THREE.PointLight | null = null;
  if (preset.enablePointLights) {
    accentPointLeft = new THREE.PointLight('#00c2ff', 14, 16, 1.5);
    accentPointLeft.position.set(-5.2, 3.6, 1.2);
    group.add(accentPointLeft);

    accentPointRight = new THREE.PointLight('#ffd166', 14, 16, 1.5);
    accentPointRight.position.set(5.2, 3.6, 1.2);
    group.add(accentPointRight);
  }

  // === 2. SOL CIRCULAIRE SURÉLEVÉ & MARCHES ===
  const pitGeo = new THREE.CylinderGeometry(18, 18, 0.2, preset.floorSegments);
  const pitMat = new THREE.MeshBasicMaterial({ color: '#050919' });
  const pitFloor = new THREE.Mesh(pitGeo, pitMat);
  pitFloor.position.y = -0.48;
  group.add(pitFloor);

  const stageDeckGeo = new THREE.CylinderGeometry(5.85, 6.05, 0.38, preset.floorSegments);
  const stageSideMat = createStudioMaterial(usePbr, {
    color: '#17234d',
    roughness: 0.45,
    metalness: 0.4,
  });
  const stageTopMat = createStudioMaterial(usePbr, {
    color: '#ffffff',
    map: floorTex,
    roughnessMap: floorRoughTex ?? undefined,
    roughness: 0.38,
    metalness: 0.22,
  });
  // Réunir le dessous et le flanc dans la même plage d'indices.
  const [side, top, bottom] = stageDeckGeo.groups;
  const index = stageDeckGeo.index;
  if (index && side && top && bottom) {
    const indices = index.array;
    const cap = indices.slice(top.start, top.start + top.count);
    indices.copyWithin(top.start, bottom.start, bottom.start + bottom.count);
    indices.set(cap, side.count + bottom.count);
    stageDeckGeo.clearGroups();
    stageDeckGeo.addGroup(0, side.count + bottom.count, 0);
    stageDeckGeo.addGroup(side.count + bottom.count, top.count, 1);
  }
  const stageDeck = new THREE.Mesh(stageDeckGeo, [stageSideMat, stageTopMat]);
  stageDeck.position.y = -0.19;
  stageDeck.receiveShadow = preset.enableShadows;
  group.add(stageDeck);

  // Anneau néon dynamique sur le bord du plateau circulaire
  const tubeSegments = preset.enableShadows ? 8 : 6;
  const neonRimGeo = new THREE.TorusGeometry(5.9, 0.065, tubeSegments, preset.floorSegments);
  const neonRimMat = new THREE.MeshBasicMaterial({ color: '#00C2FF' });
  const neonRim = new THREE.Mesh(neonRimGeo, neonRimMat);
  neonRim.rotation.x = Math.PI / 2;
  neonRim.position.y = 0.015;
  group.add(neonRim);

  // Anneau intermédiaire décoratif laiton
  const brassRimGeo = new THREE.TorusGeometry(4.1, 0.032, tubeSegments, preset.floorSegments);
  const brassRimMat = createStudioMaterial(preset.id === 'high', {
    color: '#FFD166',
    roughness: 0.28,
    metalness: 0.78,
  });
  const brassRim = new THREE.Mesh(brassRimGeo, brassRimMat);
  brassRim.rotation.x = Math.PI / 2;
  brassRim.position.y = 0.008;
  group.add(brassRim);

  // 2 marches lumineuses avant
  const stepMat = createStudioMaterial(preset.id === 'high', {
    color: '#1a2c60',
    roughness: 0.42,
    metalness: 0.35,
  });
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.16, 0.55), stepMat);
  step1.position.set(0, -0.16, 6.02);
  const step2 = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.16, 0.55), stepMat);
  step2.position.set(0, -0.32, 6.48);
  group.add(step1, step2);

  const stepLedMat = new THREE.MeshBasicMaterial({ color: '#FFD166' });
  const stepLed1 = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.03, 0.04), stepLedMat);
  stepLed1.position.set(0, -0.09, 6.29);
  const stepLed2 = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.03, 0.04), stepLedMat);
  stepLed2.position.set(0, -0.25, 6.75);
  group.add(stepLed1, stepLed2);

  // === 3. ÉCRAN PANORAMIQUE COURBE ARRIÈRE ===
  const screenRadius = 9.2;
  const screenHeight = 4.9;
  const screenArc = Math.PI * 0.72; // ~130° derrière les joueurs
  const screenGeo = new THREE.CylinderGeometry(
    screenRadius,
    screenRadius,
    screenHeight,
    Math.max(24, Math.floor(preset.floorSegments * 0.6)),
    1,
    true,
    Math.PI - screenArc / 2,
    screenArc,
  );
  // Inverser les normales/échelle X pour afficher la texture côté intérieur
  screenGeo.scale(-1, 1, 1);
  const screenMat = new THREE.MeshBasicMaterial({
    map: screenHandle.texture,
    side: THREE.FrontSide,
  });
  const screenMesh = new THREE.Mesh(screenGeo, screenMat);
  screenMesh.position.y = 3.1;
  group.add(screenMesh);

  // Bordures lumineuses haut/bas de l'écran panoramique
  const frameGeo = new THREE.TorusGeometry(
    screenRadius - 0.05,
    0.09,
    tubeSegments,
    Math.max(24, Math.floor(preset.floorSegments * 0.6)),
    screenArc,
  );
  const frameTop = new THREE.Mesh(frameGeo, neonRimMat);
  frameTop.rotation.x = Math.PI / 2;
  frameTop.rotation.z = -Math.PI * 0.5 - screenArc / 2;
  frameTop.position.y = 3.1 + screenHeight / 2;

  const frameBottom = new THREE.Mesh(frameGeo, stepLedMat);
  frameBottom.rotation.x = Math.PI / 2;
  frameBottom.rotation.z = -Math.PI * 0.5 - screenArc / 2;
  frameBottom.position.y = 3.1 - screenHeight / 2;
  group.add(frameTop, frameBottom);

  // === 4. GRADINS EN AMPHITHÉÂTRE & PUBLIC INSTANCEDMESH (1 draw call) ===
  const bleacherMat = createStudioMaterial(preset.id === 'high', {
    color: '#111b3b',
    roughness: 0.78,
    metalness: 0.15,
  });
  const tierConfigs = [
    { radius: 8.8, height: 1.0, y: 0.1, arc: Math.PI * 1.45 },
    { radius: 10.6, height: 1.65, y: 0.52, arc: Math.PI * 1.55 },
    { radius: 12.4, height: 2.35, y: 0.96, arc: Math.PI * 1.62 },
  ];
  const tMat = createStudioMaterial(usePbr, {
    color: '#131d40',
    roughness: 0.85,
    metalness: 0.08,
    side: THREE.BackSide,
  });
  for (const tier of tierConfigs) {
    const tGeo = new THREE.CylinderGeometry(
      tier.radius,
      tier.radius + 0.35,
      tier.height,
      Math.max(24, Math.floor(preset.floorSegments * 0.65)),
      1,
      true,
      Math.PI - tier.arc / 2,
      tier.arc,
    );
    const wall = new THREE.Mesh(tGeo, tMat);
    wall.position.y = tier.y;
    group.add(wall);

    // Bandes LED subtiles soulignant chaque gradin
    const ledGeo = new THREE.TorusGeometry(
      tier.radius - 0.02,
      0.045,
      6,
      Math.max(24, Math.floor(preset.floorSegments * 0.65)),
      tier.arc,
    );
    const led = new THREE.Mesh(ledGeo, neonRimMat);
    led.rotation.x = Math.PI / 2;
    led.rotation.z = -Math.PI * 0.5 - tier.arc / 2;
    led.position.y = tier.y + tier.height / 2;
    group.add(led);
  }

  // Mur circulaire extérieur sombre pour fermer la salle
  const backWallGeo = new THREE.CylinderGeometry(14.5, 14.5, 13, 32, 1, true);
  const backWallMat = new THREE.MeshBasicMaterial({
    color: '#070d22',
    side: THREE.BackSide,
  });
  const backWall = new THREE.Mesh(backWallGeo, backWallMat);
  backWall.position.y = 5.4;
  group.add(backWall);

  // Portiques latéraux décoratifs
  const archMat = bleacherMat;
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.28, 0.36, 7.2, Math.max(8, preset.cylinderSegments)),
      archMat,
    );
    pillar.position.set(side * 6.9, 3.2, -3.5);
    group.add(pillar);

    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 6.2, 0.08), stepLedMat);
    ledStrip.position.set(side * 6.62, 3.2, -3.22);
    group.add(ledStrip);
  }

  // Public stylisé en InstancedMesh unique (zéro surcoût de draw calls)
  const audienceGeo = new THREE.CapsuleGeometry(
    0.22,
    0.42,
    preset.enableShadows ? 4 : 2,
    preset.enableShadows ? 8 : 6,
  );
  const audienceMat = usePbr
    ? new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78, metalness: 0.05 })
    : new THREE.MeshLambertMaterial({ color: '#ffffff' });
  const audienceMesh = new THREE.InstancedMesh(audienceGeo, audienceMat, preset.audienceCount);
  audienceMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  audienceMesh.name = 'audience-instanced';

  const audienceData: AudienceMemberData[] = [];
  const tempColor = new THREE.Color();
  const tempObj = new THREE.Object3D();

  // Distribution déterministe sur les gradins autour et sur les côtés de la scène
  for (let i = 0; i < preset.audienceCount; i += 1) {
    const tier = i % 3;
    const radius = 9.45 + tier * 1.65 + ((i * 37) % 10) * 0.035;
    const indexInTier = Math.floor(i / 3);
    const perTier = Math.max(1, Math.ceil(preset.audienceCount / 3));
    const spreadFrac = indexInTier / Math.max(1, perTier - 1);
    // Répartir principalement sur les côtés et la partie haute derrière l'écran
    const rawAngle = (spreadFrac - 0.5) * Math.PI * 1.38;
    const angle = Math.PI + rawAngle;
    const isBehindScreen = Math.abs(rawAngle) < screenArc * 0.48;
    const yBase = isBehindScreen ? 6.05 + tier * 0.42 : 0.95 + tier * 0.92;
    const basePos = new THREE.Vector3(Math.sin(angle) * radius, yBase, Math.cos(angle) * radius);
    const yaw = Math.atan2(-basePos.x, -basePos.z);

    audienceData.push({
      basePos,
      yaw,
      phaseOffset: i * 0.73,
      tier,
    });

    tempObj.position.copy(basePos);
    tempObj.rotation.set(0, yaw, 0);
    tempObj.scale.set(1, 0.92 + ((i * 19) % 10) * 0.02, 1);
    tempObj.updateMatrix();
    audienceMesh.setMatrixAt(i, tempObj.matrix);

    tempColor.set(AUDIENCE_PALETTE[i % AUDIENCE_PALETTE.length] ?? '#4f6fa8');
    audienceMesh.setColorAt(i, tempColor);
  }
  audienceMesh.instanceMatrix.needsUpdate = true;
  if (audienceMesh.instanceColor) {
    audienceMesh.instanceColor.needsUpdate = true;
  }
  group.add(audienceMesh);
  // Deux mains par spectateur, un seul lot visible aux temps forts.
  const hands = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.086),
    new THREE.MeshLambertMaterial({ color: '#ffd6b3' }),
    2 * preset.audienceCount,
  );
  hands.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  hands.frustumCulled = false;
  group.add(hands);

  // === 5. PORTIQUE CIRCULAIRE & PROJECTEURS 3D ===
  const trussGeo = new THREE.TorusGeometry(6.1, 0.14, tubeSegments, preset.floorSegments);
  const trussMat = createStudioMaterial(preset.id === 'high', {
    color: '#2d3b66',
    roughness: 0.35,
    metalness: 0.75,
  });
  const truss = new THREE.Mesh(trussGeo, trussMat);
  truss.rotation.x = Math.PI / 2;
  truss.position.y = 5.95;
  group.add(truss);

  const housingGeo = new THREE.CylinderGeometry(
    0.18,
    0.28,
    0.48,
    Math.max(8, preset.cylinderSegments),
  );
  const lensGeo = new THREE.CircleGeometry(0.24, Math.max(10, preset.cylinderSegments));
  const beamGeo = new THREE.ConeGeometry(2.1, 8.6, 16, 1, true);
  beamGeo.translate(0, -4.3, 0);

  const housings: THREE.Mesh[] = [];
  const beams: THREE.Mesh[] = [];
  const lenses: THREE.Mesh[] = [];
  const spotlights: SpotlightRig[] = [];
  const spotColors = ['#00C2FF', '#FFD166', '#FF5A5F', '#06D6A0'];
  for (let i = 0; i < preset.spotlightCount; i += 1) {
    const frac = i / Math.max(1, preset.spotlightCount);
    const angle = Math.PI * 0.2 + frac * Math.PI * 1.6;
    const mountX = Math.sin(angle) * 5.85;
    const mountZ = Math.cos(angle) * 5.85;

    const headPivot = new THREE.Group();
    headPivot.position.set(mountX, 5.78, mountZ);

    const housing = new THREE.Mesh(housingGeo, trussMat);
    housing.position.y = -0.18;
    headPivot.add(housing);
    housings.push(housing);

    const colorHex = spotColors[i % spotColors.length] ?? '#00C2FF';
    const baseColor = new THREE.Color(colorHex);
    const lensMat = new THREE.MeshBasicMaterial({ color: baseColor });
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.rotation.x = Math.PI / 2;
    lens.position.y = -0.43;
    headPivot.add(lens);
    lenses.push(lens);

    let beamMat: THREE.MeshBasicMaterial | null = null;
    if (i < preset.volumetricConeCount) {
      beamMat = new THREE.MeshBasicMaterial({
        color: baseColor,
        map: beamTex,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      beamMat.forceSinglePass = true;
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.y = -0.35;
      headPivot.add(beam);
      beams.push(beam);
    }

    let spotLight: THREE.SpotLight | null = null;
    if (preset.enableSpotLights && i < 2) {
      spotLight = new THREE.SpotLight(baseColor, 26, 20, Math.PI / 6, 0.55, 1.3);
      spotLight.position.set(0, -0.3, 0);
      headPivot.add(spotLight);
      spotLight.target.position.set(-mountX * 0.4, -5.6, -mountZ * 0.4);
      headPivot.add(spotLight.target);
    }

    group.add(headPivot);
    spotlights.push({
      headPivot,
      lensMat,
      beamMat,
      baseAngle: angle,
      baseColor,
      spotLight,
    });
  }

  // Les néons changent de teinte ensemble. Garder leur matériau piloté par update.
  const fixed = directMeshes(group);
  mergeRigid(
    group,
    fixed.filter((m) => m.material === neonRimMat || m.material === tMat),
  );
  mergeRigid(
    group,
    fixed.filter((m) =>
      [stepMat, stepLedMat, archMat, brassRimMat, pitMat, trussMat].includes(
        m.material as THREE.Material,
      ),
    ),
    true,
  );
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  const updateHousings = instanceParts(group, housings, false, frustum);
  const updateBeams = instanceParts(group, beams, true, frustum);
  const updateLenses = instanceParts(group, lenses, true, frustum);

  const tempAccentColor = new THREE.Color('#00C2FF');
  const tempMixColor = new THREE.Color();

  const update = (
    timeSec: number,
    state: Stage3DSceneState,
    camera: THREE.PerspectiveCamera,
  ): void => {
    // Mise à jour écran panoramique courbe (redessin uniquement sur changement de contenu/thème)
    redrawPanoramicScreen(
      screenHandle,
      state.screenTitle,
      state.screenSubtitle,
      state.accentHex,
      state.roundThemeId,
    );

    // Couleurs néon plateau : gradins bleus électriques en Sprint Final (Screens 2–7) + flash rouge à la trappe
    const isSprintArena = state.cameraPreset === 'sprint';
    const hasFallOrDanger =
      isSprintArena &&
      state.seats.some(
        (s) =>
          (s.tower?.fallProgress !== undefined && s.tower.fallProgress > 0 && s.tower.fallProgress < 0.98) ||
          s.tower?.visualState === 'draining' ||
          s.tower?.visualState === 'wrong',
      );
    tempAccentColor.set(isSprintArena ? (hasFallOrDanger ? '#ff1c38' : '#1ea7ff') : state.accentHex);
    const energy = state.reducedMotion || state.paused ? 0 : state.crowdExcitement;
    tempAccentColor.lerp(tempMixColor.set('#ffffff'), energy * 0.17 * (1 + Math.sin(timeSec * 5)));
    neonRimMat.color.lerp(tempAccentColor, state.reducedMotion ? 1 : 0.18);
    stepLedMat.color.lerp(
      tempMixColor.set(isSprintArena ? '#1ea7ff' : '#FFD166'),
      state.reducedMotion ? 1 : 0.16,
    );
    if (accentPointLeft && accentPointRight) {
      accentPointLeft.color.lerp(tempAccentColor, 0.1);
      if (isSprintArena) {
        tempMixColor.set(hasFallOrDanger ? '#ff1c38' : '#1ea7ff');
      } else if (state.studioMood === 'clash') {
        tempMixColor.set('#FF5A5F');
      } else if (state.studioMood === 'gold') {
        tempMixColor.set('#FFD166');
      } else {
        tempMixColor.set('#FFD166');
      }
      accentPointRight.color.lerp(tempMixColor, 0.1);
    }

    // Mouvement projecteurs & faisceaux volumétriques
    for (let i = 0; i < spotlights.length; i += 1) {
      const rig = spotlights[i];
      if (!rig) continue;
      const sway = Math.sin(timeSec * (0.55 + i * 0.11) + i * 1.3);
      const tilt = Math.cos(timeSec * (0.42 + i * 0.09) + i * 0.8);
      rig.headPivot.rotation.z = sway * (state.studioMood === 'clash' ? 0.45 : 0.28);
      rig.headPivot.rotation.x = 0.24 + tilt * 0.16;

      if (rig.beamMat) {
        const pulse = 0.14 + 0.08 * Math.sin(timeSec * 2.2 + i) + state.crowdExcitement * 0.08;
        rig.beamMat.opacity = state.studioMood === 'clash' ? pulse * 1.25 : pulse;
        rig.beamMat.color.lerp(
          state.studioMood === 'clash' || state.studioMood === 'gold'
            ? tempAccentColor
            : rig.baseColor,
          0.12,
        );
      }
      rig.lensMat.color.lerp(state.studioMood === 'clash' ? tempAccentColor : rig.baseColor, 0.12);
    }

    group.updateMatrixWorld();
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    updateHousings();
    updateLenses();
    updateBeams();

    // Animation discrète du public (applaudissements / vague) sans aucune allocation
    const excitement = state.crowdExcitement;
    hands.visible = excitement >= 0.8 && !state.reducedMotion && !state.paused;
    if (excitement > 0.05 && !state.reducedMotion && !state.paused) {
      for (let i = 0; i < audienceData.length; i += 1) {
        const member = audienceData[i];
        if (!member) continue;
        const bounce =
          Math.max(0, Math.sin(timeSec * (2.6 + excitement * 4.5) - i * 0.27 + member.tier * 0.4)) *
          (0.06 + excitement * 0.22);
        tempObj.position.set(member.basePos.x, member.basePos.y + bounce, member.basePos.z);
        tempObj.rotation.set(
          0,
          member.yaw,
          Math.sin(timeSec * 3.1 + member.phaseOffset) * excitement * 0.08,
        );
        const clap = excitement * Math.sin(timeSec * 13 + member.phaseOffset);
        tempObj.scale.set(1 + clap * 0.13, 0.94 + bounce * 0.65 - clap * 0.08, 1);
        tempObj.updateMatrix();
        audienceMesh.setMatrixAt(i, tempObj.matrix);
        if (hands.visible) {
          const gap = 0.07 + 0.21 * Math.abs(clap);
          const sin = Math.sin(member.yaw),
            cos = Math.cos(member.yaw);
          tempObj.scale.set(1, 1.35, 1);
          for (let side = 0; side < 2; side++) {
            const offset = side === 0 ? -gap : gap;
            tempObj.position.set(
              member.basePos.x + 0.25 * sin + offset * cos,
              member.basePos.y + bounce + 0.29,
              member.basePos.z + 0.25 * cos - offset * sin,
            );
            tempObj.updateMatrix();
            hands.setMatrixAt(2 * i + side, tempObj.matrix);
          }
        }
      }
      if (hands.visible) hands.instanceMatrix.needsUpdate = true;
      audienceMesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    group,
    update,
  };
}
