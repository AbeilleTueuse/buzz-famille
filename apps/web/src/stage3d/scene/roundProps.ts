import * as THREE from 'three';
import type { Stage3DSceneState } from '../types';
import type { CharacterRig } from './characterBuilder';
import type { DeskRig } from './deskBuilder';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The closed hatch is the zero plane. Only the illuminated shaft represents reserve.
const HATCH_Y = 0.041;
export function towerTop(ms: number) {
  return HATCH_Y + Math.max(0, ms) * 0.000105;
}

export function trapPose(progress: number, sole: number) {
  const u = Math.min(1, Math.max(0, (progress - 0.22) / 0.19));
  const open = u * u * (3 - 2 * u);
  const drop = Math.max(0, (progress - 0.39) / 0.61);
  const offset = Number.isFinite(sole) && Math.abs(sole) <= 0.6 ? sole : 0;
  return { open, y: HATCH_Y - offset - 3.3 * drop * drop, visible: progress < 1 };
}
export function buildRoundProps() {
  const group = new THREE.Group();
  const obj = new THREE.Object3D();
  const color = new THREE.Color();
  const gold = new THREE.MeshLambertMaterial({ color: '#fff7db' });
  const light = new THREE.MeshBasicMaterial();
  function instances(geo: THREE.BufferGeometry, capacity: number, mat: THREE.Material) {
    const mesh = new THREE.InstancedMesh(geo, mat, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  }
  // Réutilise les mêmes lots InstancedMesh (zéro draw call supplémentaire) :
  // - columns : fûts rigides sombres + larges plateformes + pupitres fins + fosses de trappe
  // - decks : barres LED à pas fixe + boutons buzzers + volets de trappe + lueurs de fosse
  const columns = instances(new THREE.BoxGeometry(), 40, gold);
  const decks = instances(new THREE.BoxGeometry(), 320, light);
  const pillars = instances(new THREE.CylinderGeometry(0.94, 1, 1, 16), 32, gold);
  const leds = instances(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true), 80, light);
  const tokens = instances(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 8), 24, gold);
  const confetti = instances(new THREE.BoxGeometry(0.045, 0.1, 0.012), 48, light);
  const teeth = Array.from({ length: 7 }, (_, i) => {
    const a = (2 * Math.PI * i) / 7;
    return new THREE.ConeGeometry(0.085, 0.18, 4).translate(
      0.16 * Math.sin(a),
      0.08,
      0.16 * Math.cos(a),
    );
  });
  const crown = new THREE.Mesh(
    mergeGeometries([new THREE.CylinderGeometry(0.215, 0.195, 0.09, 14), ...teeth]),
    new THREE.MeshLambertMaterial({ color: '#ffcb31', emissive: '#8b4700' }),
  );
  group.add(crown);
  // Corps, mèche et étincelles partagent un seul lot de sphères.
  const bombParts = instances(new THREE.SphereGeometry(1, 8, 6), 24, light);
  const parts = [columns, decks, pillars, leds, tokens, confetti, bombParts];
  const put = (
    mesh: THREE.InstancedMesh,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tint: string,
    spin = 0,
  ) => {
    obj.position.set(x, y, z);
    obj.scale.set(w, h, d);
    obj.rotation.set(spin, spin * 0.7, spin * 0.45);
    obj.updateMatrix();
    mesh.setMatrixAt(mesh.count, obj.matrix);
    mesh.setColorAt(mesh.count++, color.set(tint));
  };
  const update = (
    state: Stage3DSceneState,
    positions: THREE.Vector3[],
    characters: CharacterRig[],
    desks: DeskRig[],
  ) => {
    const { transfer, podium, seats } = state;
    const sprint = state.cameraPreset === 'sprint';
    const t = state.phaseAgeSec ?? 0;
    crown.visible = false;
    for (const part of parts) part.count = 0;
    const raised = sprint || Boolean(podium);
    for (let i = 0; i < seats.length; i++) {
      const seat = seats[i]!,
        base = positions[i]!,
        rig = characters[i]!.group;
      desks[i]!.group.visible = !raised;
      const slot = seat.podiumSlot ?? seat.rank;
      rig.visible = !podium || slot <= 3;
      rig.position.copy(base);
      rig.rotation.y = raised ? 0 : desks[i]!.baseYaw;
      const lift = seat.lift ?? 0;
      desks[i]!.group.position.y = base.y + lift;
      if (state.show) {
        rig.position.y += lift;
        const width = seats.length > 4 ? 0.99 : 1.52;
        put(decks, base.x, lift / 2, base.z, width, Math.max(0.018, lift), 1.42, '#17213b');
        put(
          decks,
          base.x,
          lift + 0.012,
          base.z,
          width,
          0.026,
          1.44,
          seat.highlighted ? '#ffe477' : seat.podiumColor,
        );
      }
      if (!raised || !rig.visible) continue;
      const tower = seat.tower;
      const normX = seats.length > 1 ? (i / (seats.length - 1)) * 2 - 1 : 0;
      const x = podium
        ? slot === 1
          ? 0
          : slot === 2
            ? -1.75
            : 1.75
        : normX * Math.min(4.0, (seats.length - 1) * 0.56);
      const z = podium ? 0 : -0.35 + normX * normX * 0.72;
      const height = podium
        ? slot === 1
          ? 1.32
          : slot === 2
            ? 0.86
            : 0.5
        : towerTop(tower?.altitude ?? 0);
      const top = podium
        ? slot === 1
          ? '#FFD166'
          : slot === 2
            ? '#d7eaff'
            : '#dc8c59'
        : tower?.visualState === 'correct'
          ? '#18e858'
          : tower?.visualState === 'wrong' ||
              tower?.visualState === 'draining' ||
              tower?.visualState === 'eliminated' ||
              seat.eliminated
            ? '#ff1c30'
            : '#1ea7ff';
      const coreLedColor =
        tower?.visualState === 'correct'
          ? '#86ffae'
          : tower?.visualState === 'wrong' ||
              tower?.visualState === 'draining' ||
              tower?.visualState === 'eliminated' ||
              seat.eliminated
            ? '#ff6b78'
            : '#7dd3fc';
      if (podium) {
        put(columns, x, height / 2, 0, 1.58, height, 0.84, top);
        put(decks, x, height, 0, 1.64, 0.105, 1.03, top);
        rig.position.set(x, height + 0.053 + trapPose(0,characters[i]!.soleHeight()).y - HATCH_Y, 0.26);
      } else {
        const fall = tower?.fallProgress ?? 0;
        const pose = trapPose(fall, characters[i]!.soleHeight());
        // Trappe rectangulaire à fosse ROUGE ARDENT (façon Buzz! Screen 7)
        put(columns, x, 0.008, z, 1.08, 0.016, 1.02, '#060812');
        put(decks, x, 0.019, z, 0.92, 0.008, 0.86, seat.eliminated ? '#ff1e38' : '#5e0a15');
        if (fall < 0.72) {
          for (let side = -1; side <= 1; side += 2) {
            const width = 0.48 * (1 - pose.open);
            put(decks, x + side * (0.48 - width / 2), 0.032, z, width, 0.018, 0.9, '#12182b');
          }
        }
        // During the verdict the server already knows the loser but the
        // visual descent must reach the hatch before the deck disappears.
        if (seat.eliminated && (fall > 0 || height <= HATCH_Y)) {
          rig.position.set(x, pose.y, z + 0.26);
          rig.visible = pose.visible;
          if (fall < 0.92) {
            const pulse = Math.sin((Math.PI * fall) / 0.92);
            put(leds, x, 0.08 + 0.04 * pulse, z, 0.62, 0.11 + 0.14 * pulse, 0.62, '#ff1c30');
          }
          continue;
        }
        // Fût carré RIGIDE (hauteur fixe 3.8 m qui rentre sous le sol : zéro étirement !)
        const shaftHeight = 3.8;
        put(columns, x, height - 0.14 - shaftHeight / 2, z, 0.8, shaftHeight, 0.8, '#0a0f1e');
        // Barres LED rigides à pas fixe de 0.14 m (glissent proprement sous le sol)
        for (let k = 0; k < 22; k += 1) {
          const sy = height - 0.24 - k * 0.14;
          if (sy <= 0.06) break;
          put(decks, x, sy, z + 0.408, 0.62, 0.095, 0.016, k % 2 === 0 ? top : coreLedColor);
        }
        const reserve = height - HATCH_Y;
        if (reserve > 0)
          put(decks, x, HATCH_Y + reserve / 2, z + 0.516, 0.065, reserve, 0.012, coreLedColor);
        put(columns, x, height - 0.07, z, 1.12, 0.14, 1.02, '#0c1222');
        put(decks, x, height - 0.008, z, 1.08, 0.018, 0.98, top);
        // Petit pupitre fin + bouton rouge buzz fixé devant le joueur (façon Screens 2–6)
        put(columns, x, height + 0.41, z + 0.34, 0.15, 0.82, 0.08, '#28324a');
        put(decks, x, height + 0.84, z + 0.34, 0.12, 0.048, 0.12, '#ff2638');
        // Centré précisément (compense fbxAnchor.position.z = -0.26) et pieds collés au plateau
        rig.position.set(x, height - HATCH_Y + pose.y, z + 0.26);
      }
      if (podium && slot === 1 && seats.filter((s) => s.rank === 1).length === 1) {
        crown.visible = true;
        crown.position.set(x, height + 2.18 + 0.04 * Math.sin(t * 3), 0);
      }
    }
    if (podium && !state.reducedMotion && !state.paused) {
      for (let i = 0; i < 48; i++) {
        const p = (t * 0.36 + i * 0.619) % 1;
        put(
          confetti,
          Math.sin(i * 37) * 4 + 0.18 * Math.sin(t * 4 + i),
          5 - p * 5,
          Math.cos(i) * 1.2,
          1,
          1,
          1,
          i % 3 === 0 ? '#00c2ff' : i % 3 === 1 ? '#ff477c' : '#ffd166',
          i + p * 10,
        );
      }
    }
    if (state.bomb) {
      const { from, to, progress: u, burst, fuse } = state.bomb;
      const a = positions[from]!,
        b = positions[to]!;
      const x = THREE.MathUtils.lerp(a.x, b.x, u) + 0.24;
      const y = 1.29 + u * (1 - u) * 5;
      const z = THREE.MathUtils.lerp(a.z, b.z, u) + 0.49;
      if (burst === null) {
        put(bombParts, x, y, z, 0.218, 0.218, 0.218, '#10152B');
        put(bombParts, x - 0.06, y + 0.075, z + 0.186, 0.05, 0.024, 0.016, '#bde7ff');
        put(bombParts, x, y + 0.205, z, 0.085, 0.045, 0.085, '#db8733');
        for (let i = 0; i < 6; i++)
          put(
            bombParts,
            x + i * 0.025 * fuse,
            y + 0.24 + i * 0.024 * fuse,
            z,
            0.021,
            0.027,
            0.02,
            '#ffb950',
          );
        const radius = 0.058 + (state.reducedMotion || state.paused ? 0 : 0.018 * Math.sin(t * 35));
        put(
          bombParts,
          x + 0.15 * fuse,
          y + 0.24 + 0.144 * fuse,
          z,
          radius,
          radius,
          radius,
          '#fff37c',
        );
      } else if (burst < 1) {
        for (let i = 0; i < 22; i++) {
          const angle = i * 2.4,
            r = (0.56 + (i % 4) * 0.24) * burst,
            size = 0.16 * (1 - burst);
          put(
            bombParts,
            x + r * Math.cos(angle),
            y + r * Math.sin(angle) + burst * 0.5,
            z + Math.sin(i) * r * 0.55,
            size,
            size * 0.8,
            size,
            i % 3 === 0 ? '#ff4829' : i % 3 === 1 ? '#ffb311' : '#fff893',
          );
        }
      }
    }
    if (transfer && transfer.progress < 1 && !state.paused) {
      const from = positions[transfer.victim]!,
        to = positions[transfer.actor]!;
      const stream = (amount: number, bank: boolean) => {
        if (amount <= 0) return;
        const n = Math.max(1, Math.round((20 * amount) / transfer.total));
        for (let i = 0; i < n; i++) {
          const u = (transfer.progress - (i / n) * 0.31 - (bank ? 0.13 : 0)) / 0.56;
          if (u <= 0 || u >= 1) continue;
          const arc = 4 * u * (1 - u);
          put(
            tokens,
            THREE.MathUtils.lerp(bank ? 0 : from.x, to.x, u),
            THREE.MathUtils.lerp(bank ? 3.4 : 1.08, 1.08, u) + arc * (bank ? 0.42 : 1.34),
            THREE.MathUtils.lerp(bank ? -3 : from.z, to.z, u) + 0.4 + arc * 0.28,
            1,
            1,
            1,
            bank ? '#64eeff' : '#ffce32',
            u * 10 + i,
          );
        }
      };
      stream(transfer.debit, false);
      stream(transfer.bank, true);
    }
    for (const part of parts) {
      part.visible = part.count > 0;
      if (!part.visible) continue;
      part.instanceMatrix.needsUpdate = true;
      if (part.instanceColor) part.instanceColor.needsUpdate = true;
    }
  };
  return { group, update };
}
