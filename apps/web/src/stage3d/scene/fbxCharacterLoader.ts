import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { QualityPresetConfig } from '../config';
import type { Stage3DCharacterAnimState } from '../types';

export type MixamoAnimKey = 'idle' | 'thinking' | 'joy' | 'defeat' | 'impact' | 'talk';

const ANIM_FILES: Record<MixamoAnimKey, string> = {
  idle: '/assets/models/animations/idle.fbx',
  thinking: '/assets/models/animations/thinking.fbx',
  joy: '/assets/models/animations/joy.fbx',
  defeat: '/assets/models/animations/defeat.fbx',
  impact: '/assets/models/animations/impact.fbx',
  talk: '/assets/models/animations/talk.fbx',
};

const TARGET_CHARACTER_HEIGHT = 1.68;

export interface FbxCharacterInstance {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  face: THREE.Group;
  chest: THREE.Group;
  soleHeight: () => number;
  playState: (animState: Stage3DCharacterAnimState) => void;
  playHostMood: (speaking: boolean, wave: boolean, clash: boolean) => void;
  update: (dtSec: number) => void;
  dispose: () => void;
}

export interface FbxAssetLibrary {
  loadCharacter: (url: string, preset: QualityPresetConfig) => Promise<FbxCharacterInstance | null>;
  dispose: () => void;
}

type RestPose = Map<string, THREE.Quaternion>;
function restPose(model: THREE.Group): RestPose {
  const pose: RestPose = new Map();
  model.traverse((bone) => {
    if (bone instanceof THREE.Bone)
      pose.set(bone.name, bone.getWorldQuaternion(new THREE.Quaternion()));
  });
  return pose;
}

// Express a source local rotation in the destination parent's and bone's
// rest frames. Mixamo exports can differ by a quarter turn even on the neck.
export function fitClip(
  clip: THREE.AnimationClip,
  source: RestPose,
  target: THREE.Group,
  rest: RestPose,
) {
  const fitted = clip.clone();
  const key = new THREE.Quaternion();
  for (const track of fitted.tracks) {
    if (!track.name.endsWith('.quaternion')) continue;
    const name = track.name.slice(0, -11);
    const parent = target.getObjectByName(name)?.parent?.name ?? '';
    const from = source.get(name),
      to = rest.get(name);
    if (!from || !to) continue;
    const left = (rest.get(parent)?.clone() ?? new THREE.Quaternion())
      .invert()
      .multiply(source.get(parent) ?? new THREE.Quaternion());
    const right = from.clone().invert().multiply(to);
    for (let i = 0; i < track.values.length; i += 4) {
      key
        .fromArray(track.values, i)
        .premultiply(left)
        .multiply(right)
        .normalize()
        .toArray(track.values, i);
    }
  }
  return fitted;
}

function sanitizeMixamoClip(
  rawClip: THREE.AnimationClip,
  name: MixamoAnimKey,
): THREE.AnimationClip {
  const clip = rawClip.clone();
  clip.name = name;
  // Supprime les pistes de translation (position) pour garder les personnages ancrés
  // bien droits sur leurs pupitres sans dérive latérale lors des animations Mixamo.
  clip.tracks = clip.tracks.filter((track) => !track.name.endsWith('.position'));
  return clip;
}

function mapAnimStateToMixamoKey(state: Stage3DCharacterAnimState): MixamoAnimKey {
  switch (state) {
    case 'thinking':
    case 'aiming':
      return 'thinking';
    case 'joy':
      return 'joy';
    case 'disappointment':
    case 'eliminated':
      return 'defeat';
    case 'impact':
    case 'neighbor_flinch':
      return 'impact';
    case 'buzz_lock':
      return 'talk';
    default:
      return 'idle';
  }
}

async function urlExists(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok && !res.headers.get('content-type')?.includes('text/html');
  } catch {
    return false;
  }
}

function releaseFbx(root: THREE.Object3D) {
  const resources = new Set<{ dispose: () => void }>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (node instanceof THREE.SkinnedMesh) resources.add(node.skeleton);
    resources.add(node.geometry);
    const mats: THREE.Material[] = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of mats) {
      resources.add(material);
      for (const value of Object.values(material))
        if (value instanceof THREE.Texture) resources.add(value);
    }
  });
  for (const item of resources) item.dispose();
}

// Mesure dans le repère normalisé orienté +Z, avant insertion dans le décor.
function measureRig(root: THREE.Group, fbx: THREE.Group) {
  root.updateMatrixWorld(true);
  const bones: THREE.Bone[] = [];
  fbx.traverse((n) => {
    if (n instanceof THREE.Bone) bones.push(n);
  });
  const head = bones.find((b) => /head$/i.test(b.name));
  const spine =
    bones.find((b) => /spine2$/i.test(b.name)) ?? bones.find((b) => /chest$/i.test(b.name));
  const region = (bone: THREE.Bone | undefined, fallback: number, offset: number) => ({
    bone: bone ?? fbx,
    center: bone
      ? bone.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, offset, 0))
      : new THREE.Vector3(0, fallback, 0),
    box: new THREE.Box3(),
  });
  const face = region(head, 1.3, 0.12),
    chest = region(spine, 0.96, 0);
  const regions = [face, chest];
  const v = new THREE.Vector3();
  const soles = new Map<number, { mesh: THREE.SkinnedMesh; index: number; y: number }>();
  fbx.traverse((mesh) => {
    if (!(mesh instanceof THREE.SkinnedMesh)) return;
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      // Deux échantillons par pied (talon / pointe), pour suivre les clips sur les tours.
      if (v.y < 0.08) {
        const key = (v.x < 0 ? 2 : 0) + (v.z < 0 ? 1 : 0);
        if (v.y < (soles.get(key)?.y ?? Infinity)) soles.set(key, { mesh, index: i, y: v.y });
      }
      for (const r of regions) {
        if (Math.abs(v.x - r.center.x) < 0.085 && Math.abs(v.y - r.center.y) < 0.054)
          r.box.expandByPoint(v);
      }
    }
  });
  const parentInverse = new THREE.Matrix4();
  const soleMeshes = new Set<THREE.SkinnedMesh>();
  for (const s of soles.values()) soleMeshes.add(s.mesh);
  function soleHeight() {
    if (!soles.size) return 0;
    // SkinnedMesh refreshes bindMatrixInverse in updateMatrixWorld, not
    // updateWorldMatrix. A stale inverse feeds last frame's lift into the feet.
    root.updateWorldMatrix(true, false);
    root.updateMatrixWorld(true);
    for (const mesh of soleMeshes) mesh.skeleton.update();
    parentInverse.copy(root.matrixWorld).invert();
    let y = Infinity;
    for (const { mesh, index } of soles.values()) {
      mesh.getVertexPosition(index, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(parentInverse);
      y = Math.min(y, v.y);
    }
    return Number.isFinite(y) ? y : 0;
  }
  function anchor({ center, bone, box }: typeof face) {
    const node = new THREE.Group();
    node.position.copy(center);
    // Enfoncer légèrement le cœur de crème pour épouser le relief du nez et des vêtements.
    node.position.z = box.isEmpty() ? center.z + 0.14 : box.max.z - 0.017;
    bone.attach(node);
    node.visible = false;
    return node;
  }
  return { face: anchor(face), chest: anchor(chest), soleHeight };
}

export function createFbxAssetLibrary(): FbxAssetLibrary {
  const loader = new FBXLoader();
  const sourcePoses = new Map<MixamoAnimKey, RestPose>();
  const availabilityCache = new Map<string, boolean>();
  const animClipsPromiseMap = new Map<MixamoAnimKey, Promise<THREE.AnimationClip | null>>();
  let animationsLoaded = false;
  let animationsLoadPromise: Promise<Map<MixamoAnimKey, THREE.AnimationClip>> | null = null;
  let disposed = false;

  const checkAvailable = async (url: string): Promise<boolean> => {
    const cached = availabilityCache.get(url);
    if (cached !== undefined) {
      return cached;
    }
    const exists = await urlExists(url);
    availabilityCache.set(url, exists);
    return exists;
  };

  const loadSingleAnim = async (
    key: MixamoAnimKey,
    url: string,
  ): Promise<THREE.AnimationClip | null> => {
    if (!(await checkAvailable(url))) {
      return null;
    }
    try {
      const fbx = await loader.loadAsync(url);
      const firstClip = fbx.animations[0];
      sourcePoses.set(key, restPose(fbx));
      releaseFbx(fbx);
      if (!firstClip) {
        return null;
      }
      return sanitizeMixamoClip(firstClip, key);
    } catch {
      return null;
    }
  };

  const ensureAnimationsLoaded = async (): Promise<Map<MixamoAnimKey, THREE.AnimationClip>> => {
    if (animationsLoaded && animationsLoadPromise) {
      return animationsLoadPromise;
    }
    if (!animationsLoadPromise) {
      animationsLoadPromise = (async () => {
        const result = new Map<MixamoAnimKey, THREE.AnimationClip>();
        const entries = Object.entries(ANIM_FILES) as [MixamoAnimKey, string][];
        await Promise.all(
          entries.map(async ([key, url]) => {
            if (!animClipsPromiseMap.has(key)) {
              animClipsPromiseMap.set(key, loadSingleAnim(key, url));
            }
            const clip = await animClipsPromiseMap.get(key);
            if (clip) {
              result.set(key, clip);
            }
          }),
        );
        animationsLoaded = true;
        return result;
      })();
    }
    return animationsLoadPromise;
  };

  const loadCharacter = async (
    url: string,
    preset: QualityPresetConfig,
  ): Promise<FbxCharacterInstance | null> => {
    if (disposed) {
      return null;
    }
    if (!(await checkAvailable(url))) {
      return null;
    }

    let fbx: THREE.Group;
    let clips: Map<MixamoAnimKey, THREE.AnimationClip>;
    try {
      [fbx, clips] = await Promise.all([loader.loadAsync(url), ensureAnimationsLoaded()]);
    } catch {
      return null;
    }

    if (disposed) {
      releaseFbx(fbx);
      return null;
    }

    // Normalisation taille & appui au sol (box.min.y === 0, hauteur === TARGET_CHARACTER_HEIGHT)
    fbx.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fbx);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    if (!Number.isFinite(size.y) || size.y < 0.001) {
      releaseFbx(fbx);
      return null;
    }
    const scale = TARGET_CHARACTER_HEIGHT / size.y;
    const root = new THREE.Group();
    root.name = `fbx-char-${url}`;
    // Conserver les transformations FBX natives et orienter les rigs Mixamo vers +Z.
    const normalized = new THREE.Group();
    normalized.scale.setScalar(scale);
    normalized.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    normalized.add(fbx);
    root.add(normalized);
    const left = fbx.getObjectByName('mixamorigLeftShoulder');
    const right = fbx.getObjectByName('mixamorigRightShoulder');
    if (left && right) {
      const axis = left
        .getWorldPosition(new THREE.Vector3())
        .sub(right.getWorldPosition(new THREE.Vector3()));
      if (axis.lengthSq() > 1e-6) root.rotation.y = Math.atan2(axis.z, axis.x);
    }

    fbx.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.frustumCulled = false;
        child.castShadow = preset.enableShadows;
        child.receiveShadow = preset.enableShadows;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (
            m instanceof THREE.MeshPhongMaterial ||
            m instanceof THREE.MeshStandardMaterial ||
            m instanceof THREE.MeshLambertMaterial
          ) {
            if (m.map) {
              m.map.colorSpace = THREE.SRGBColorSpace;
              m.map.needsUpdate = true;
            }
            if (m instanceof THREE.MeshPhongMaterial) {
              m.shininess = 18;
            }
          }
        }
      }
    });

    const mixer = new THREE.AnimationMixer(fbx);
    const actions = new Map<MixamoAnimKey, THREE.AnimationAction>();
    const rest = restPose(fbx);
    for (const [key, clip] of clips.entries()) {
      const source = sourcePoses.get(key);
      const action = mixer.clipAction(source ? fitClip(clip, source, fbx, rest) : clip);

      if (key === 'impact') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      } else if (key === 'defeat') {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity);
      }
      actions.set(key, action);
    }

    let currentKey: MixamoAnimKey | null = null;
    const playKey = (nextKey: MixamoAnimKey): void => {
      const resolvedKey = actions.has(nextKey) ? nextKey : actions.has('idle') ? 'idle' : null;
      if (!resolvedKey || currentKey === resolvedKey) {
        return;
      }
      const nextAction = actions.get(resolvedKey);
      if (!nextAction) {
        return;
      }
      if (currentKey) {
        const prevAction = actions.get(currentKey);
        if (prevAction) {
          prevAction.fadeOut(0.22);
        }
      }
      nextAction.reset();
      nextAction.fadeIn(0.22);
      nextAction.play();
      currentKey = resolvedKey;
    };

    const anchors = measureRig(root, fbx);
    playKey('idle');

    const dispose = (): void => {
      mixer.stopAllAction();
      mixer.uncacheRoot(fbx);
      releaseFbx(fbx);
    };

    return {
      root,
      ...anchors,
      mixer,
      playState: (animState) => {
        playKey(mapAnimStateToMixamoKey(animState));
      },
      playHostMood: (speaking, wave, clash) => {
        if (clash) {
          playKey('impact');
        } else if (speaking) {
          playKey('talk');
        } else if (wave) {
          playKey('joy');
        } else {
          playKey('idle');
        }
      },
      update: (dtSec) => {
        mixer.update(Math.min(0.05, Math.max(0, dtSec)));
      },
      dispose,
    };
  };

  return {
    loadCharacter,
    dispose: () => {
      disposed = true;
      animClipsPromiseMap.clear();
      availabilityCache.clear();
    },
  };
}
