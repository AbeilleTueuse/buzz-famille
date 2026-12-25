import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function paint(material: THREE.Material | THREE.Material[]) {
  if (
    material instanceof THREE.MeshBasicMaterial ||
    material instanceof THREE.MeshLambertMaterial ||
    material instanceof THREE.MeshStandardMaterial
  )
    return material;
  throw Error('Matériau incompatible avec le regroupement du plateau');
}

// Uniquement les enfants rigides sélectionnés. Les pivots animés restent indépendants.
export function mergeRigid(parent: THREE.Object3D, parts: THREE.Mesh[], colors = false): void {
  const buckets = new Map<string, THREE.Mesh[]>();
  for (const mesh of parts) {
    const m = mesh.material;
    if (Array.isArray(m)) continue;
    // La fusion par couleur est réservée aux pièces opaques unies sans texture.
    if (colors && (paint(m).map || m.transparent || m.vertexColors)) continue;
    const finish = m instanceof THREE.MeshStandardMaterial ? [m.roughness, m.metalness] : [];
    const key = colors
      ? [m.type, m.side, ...finish, mesh.castShadow, mesh.receiveShadow].join('/')
      : m.uuid;
    const list = buckets.get(key) ?? [];
    list.push(mesh);
    buckets.set(key, list);
  }
  for (const list of buckets.values()) {
    const first = list[0];
    if (!first || list.length < 2 || Array.isArray(first.material)) continue;
    const material = first.material;
    const indexed = list.every((mesh) => mesh.geometry.index !== null);
    const geometries = list.map((mesh) => {
      mesh.updateMatrix();
      const geo =
        !indexed && mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      geo.applyMatrix4(mesh.matrix);
      if (colors) {
        const color = paint(mesh.material).color;
        const attr = new THREE.BufferAttribute(
          new Float32Array(geo.getAttribute('position').count * 3),
          3,
        );
        for (let i = 0; i < attr.count; i++) attr.setXYZ(i, color.r, color.g, color.b);
        geo.setAttribute('color', attr);
      }
      return geo;
    });
    const merged = mergeGeometries(geometries);
    if (!merged) throw new Error('Fusion de maillages incompatibles');
    const target = colors ? material.clone() : material;
    if (colors) {
      paint(target).color.set(0xffffff);
      target.vertexColors = true;
    }
    const mesh = new THREE.Mesh(merged, target);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    parent.remove(...list);
    parent.add(mesh);
  }
}

export function directMeshes(group: THREE.Object3D): THREE.Mesh[] {
  return group.children.filter(
    (child): child is THREE.Mesh =>
      child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh),
  );
}

// Cache limité à une disposition de sièges. Les clones partagent les ressources GPU.
export class SeatAssets {
  constructor(readonly count: number) {}
  private readonly templates = new Map<string, THREE.Group>();
  private readonly geometries = new Map<string, THREE.BufferGeometry>();
  contactShadow(texture: THREE.CanvasTexture, size: number, y: number, z: number): THREE.Group {
    const shadow = this.copy('contact-shadow', () => {
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(),
        new THREE.MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthWrite: false,
          opacity: 0.72,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      group.add(mesh);
      return group;
    });
    shadow.scale.setScalar(size);
    shadow.position.set(0, y, z);
    return shadow;
  }
  geometry(key: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let geo = this.geometries.get(key);
    if (!geo) {
      geo = build();
      this.geometries.set(key, geo);
    }
    return geo;
  }
  copy(key: string, build: () => THREE.Group): THREE.Group {
    let group = this.templates.get(key);
    if (!group) {
      group = build();
      this.templates.set(key, group);
    }
    const copy = group.clone();
    if (key === 'desk' || key === 'contact-shadow')
      copy.traverse((child) => {
        child.userData['fixedSeatPart'] = true;
      });
    return copy;
  }
}

// Les maillages sources servent de pivots invisibles. Le conteneur racine reste à l'identité.
export function instanceParts(
  root: THREE.Group,
  sources: THREE.Mesh[],
  tint = false,
  frustum?: THREE.Frustum,
): () => void {
  const first = sources[0];
  if (!first || Array.isArray(first.material)) return () => {};
  const material = tint ? first.material.clone() : first.material;
  if (tint) paint(material).color.set(0xffffff);
  // Un attribut RGBA par instance conserve les pulsations indépendantes des halos et faisceaux.
  const rgba =
    tint && material.transparent
      ? new THREE.InstancedBufferAttribute(new Float32Array(sources.length * 4), 4)
      : null;
  if (rgba) {
    first.geometry.setAttribute('color', rgba.setUsage(THREE.DynamicDrawUsage));
    material.vertexColors = true;
    material.opacity = 1;
  }
  const batch = new THREE.InstancedMesh(first.geometry, material, sources.length);
  batch.castShadow = first.castShadow;
  batch.receiveShadow = first.receiveShadow;
  batch.frustumCulled = false;
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (first.userData['fixedSeatPart']) batch.userData['furniture'] = true;
  root.add(batch);
  const bounds = new THREE.Box3();
  for (const source of sources) {
    source.visible = false;
    if (frustum && !source.geometry.boundingBox) source.geometry.computeBoundingBox();
  }
  return () => {
    let count = 0;
    for (const source of sources) {
      let ancestor = source.parent;
      while (ancestor && ancestor.visible) ancestor = ancestor.parent;
      if (ancestor) continue;
      if (
        frustum &&
        source.geometry.boundingBox &&
        !frustum.intersectsBox(
          bounds.copy(source.geometry.boundingBox).applyMatrix4(source.matrixWorld),
        )
      )
        continue;
      batch.setMatrixAt(count, source.matrixWorld);
      const m = paint(source.material);
      if (rgba) rgba.setXYZW(count, m.color.r, m.color.g, m.color.b, m.opacity);
      else if (tint) batch.setColorAt(count, m.color);
      count++;
    }
    batch.count = count;
    batch.visible = count > 0;
    batch.instanceMatrix.needsUpdate = true;
    if (rgba) rgba.needsUpdate = true;
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
  };
}

export function instanceSeats(root: THREE.Group): (lifted: boolean) => void {
  const groups = new Map<THREE.BufferGeometry, THREE.Mesh[]>();
  root.traverse((obj) => {
    if (
      !(obj instanceof THREE.Mesh) ||
      obj instanceof THREE.InstancedMesh ||
      obj.userData['individual']
    )
      return;
    const list = groups.get(obj.geometry) ?? [];
    list.push(obj);
    groups.set(obj.geometry, list);
  });
  root.updateMatrixWorld();
  const updates: Array<() => void> = [];
  const furniture: Array<() => void> = [];
  for (const list of groups.values()) {
    const first = list[0];
    if (!first || list.length < 2) continue;
    const update = instanceParts(
      root,
      list,
      list.some((m) => m.material !== first.material),
    );
    if (first.userData['fixedSeatPart']) furniture.push(update);
    else updates.push(update);
  }
  // Les pupitres restent fixes entre les bilans. Restaurer les matrices après la descente.
  let wasLifted = true;
  return (lifted) => {
    root.updateMatrixWorld();
    if (lifted || wasLifted) {
      for (const update of furniture) update();
    }
    wasLifted = lifted;
    for (const update of updates) update();
  };
}
