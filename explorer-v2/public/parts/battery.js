// TANK BATTERY: second part in the facility library, built to the keystone
// standard (parametric, named parts, spec manifest, Industrial Calm).
// Two 300 bbl stock tanks, a horizontal separator, a vertical heater
// treater, manifold piping. Meters. Schematic arrangement, real proportions.
import * as THREE from "three";

const MAT = {
  tank: new THREE.MeshStandardMaterial({ color: 0x8f959b, roughness: 0.5, metalness: 0.55 }),
  tankRoof: new THREE.MeshStandardMaterial({ color: 0x6e747a, roughness: 0.6, metalness: 0.5 }),
  paint: new THREE.MeshStandardMaterial({ color: 0x4a4f54, roughness: 0.58, metalness: 0.35 }),
  paintDark: new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.66, metalness: 0.3 }),
  galv: new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.34, metalness: 0.85 }),
  pad: new THREE.MeshStandardMaterial({ color: 0x8d8578, roughness: 1, metalness: 0 }),
};
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(r, h, mat, x = 0, y = 0, z = 0, seg = 24) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}
const UP = new THREE.Vector3(0, 1, 0);
function tube(a, b, r, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, dir.length(), 10), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}

export const BATTERY_SPEC = [
  { id: "B1", name: "Stock tank, oil", dims: "300 bbl · 3.7 m dia · 4.6 m", part: "tankOil", off: [0, 5.2, 0] },
  { id: "B2", name: "Stock tank, water", dims: "300 bbl · 3.7 m dia · 4.6 m", part: "tankWater", off: [0, 5.2, 0] },
  { id: "B3", name: "Separator", dims: "horizontal, 3.0 m vessel", part: "separator", off: [0, 1.6, 0] },
  { id: "B4", name: "Heater treater", dims: "vertical, 6.1 m", part: "treater", off: [0, 6.4, 0] },
  { id: "B5", name: "Manifold + flow lines", dims: "galvanized runs", part: "manifold", off: [0, 0.9, 0] },
  { id: "B6", name: "Tank stairs + walkway", dims: "galvanized", part: "stairs", off: [0, 2.6, 0] },
];

export function createBattery() {
  const g = new THREE.Group();
  const parts = {};
  g.add(box(17, 0.14, 10.5, MAT.pad, 0, 0.07, 0)); // gravel containment pad

  function stockTank(x, z) {
    const t = new THREE.Group();
    t.add(cyl(1.85, 4.6, MAT.tank, 0, 2.3, 0, 28));
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.92, 0.55, 28), MAT.tankRoof);
    roof.position.y = 4.87;
    t.add(roof);
    t.add(cyl(0.28, 0.3, MAT.paintDark, 0, 5.2, 0, 12)); // thief hatch
    for (let i = 1; i <= 3; i++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.86, 0.03, 6, 40), MAT.paintDark);
      band.rotation.x = Math.PI / 2;
      band.position.y = i * 1.5;
      t.add(band);
    }
    t.position.set(x, 0.14, z);
    return t;
  }
  parts.tankOil = stockTank(-4.6, -1.6);
  parts.tankWater = stockTank(-4.6, 2.9);
  g.add(parts.tankOil, parts.tankWater);

  // stairs + walkway to the tank tops
  const stairs = new THREE.Group();
  const stairRun = tube(new THREE.Vector3(-1.9, 0.14, -3.4), new THREE.Vector3(-1.9, 4.6, -1.9), 0.035, MAT.galv);
  stairs.add(stairRun);
  stairs.add(box(0.9, 0.06, 4.6, MAT.galv, -2.6, 4.62, 0.6)); // walkway across both tanks
  for (let i = 0; i < 7; i++) {
    const k = i / 6;
    stairs.add(box(0.8, 0.05, 0.3, MAT.galv, -1.9, 0.4 + k * 4.1, -3.3 + k * 1.35));
  }
  parts.stairs = stairs; g.add(stairs);

  // horizontal separator on a skid
  const separator = new THREE.Group();
  const vessel = cyl(0.62, 3.0, MAT.paint, 0, 1.15, 0, 20);
  vessel.rotation.z = Math.PI / 2;
  separator.add(vessel);
  for (const e of [-1.5, 1.5]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.62, 18, 12), MAT.paint);
    cap.position.set(e, 1.15, 0);
    cap.scale.x = 0.45;
    separator.add(cap);
  }
  separator.add(box(3.4, 0.16, 1.1, MAT.paintDark, 0, 0.22, 0));
  separator.add(box(0.18, 0.75, 0.9, MAT.paintDark, -0.8, 0.6, 0));
  separator.add(box(0.18, 0.75, 0.9, MAT.paintDark, 0.8, 0.6, 0));
  separator.add(cyl(0.09, 0.7, MAT.galv, -1.1, 2.0, 0, 10)); // gas outlet stack
  separator.position.set(2.8, 0.14, 2.6);
  parts.separator = separator; g.add(separator);

  // vertical heater treater
  const treater = new THREE.Group();
  treater.add(cyl(0.95, 6.1, MAT.paint, 0, 3.05, 0, 22));
  const tRoof = new THREE.Mesh(new THREE.SphereGeometry(0.95, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), MAT.paintDark);
  tRoof.position.y = 6.1;
  tRoof.scale.y = 0.5;
  treater.add(tRoof);
  treater.add(cyl(0.14, 1.1, MAT.galv, 0.4, 6.6, 0, 10)); // vent stack
  treater.add(box(0.7, 1.1, 0.5, MAT.paintDark, 0, 0.55, 0.95)); // firebox at base
  treater.position.set(3.1, 0.14, -2.2);
  parts.treater = treater; g.add(treater);

  // manifold: flow lines tying the vessels together and out to the wellhead side
  const manifold = new THREE.Group();
  manifold.add(tube(new THREE.Vector3(-8.5, 0.55, 0.4), new THREE.Vector3(2.8, 0.55, 0.4), 0.07, MAT.galv));
  manifold.add(tube(new THREE.Vector3(2.8, 0.55, 0.4), new THREE.Vector3(2.8, 0.8, 2.6), 0.07, MAT.galv));
  manifold.add(tube(new THREE.Vector3(2.8, 0.55, 0.4), new THREE.Vector3(3.1, 0.8, -2.2), 0.07, MAT.galv));
  manifold.add(tube(new THREE.Vector3(-2.8, 0.9, -1.6), new THREE.Vector3(-2.8, 0.9, 0.4), 0.06, MAT.galv));
  manifold.add(tube(new THREE.Vector3(-2.8, 0.9, 2.9), new THREE.Vector3(-2.8, 0.9, 0.4), 0.06, MAT.galv));
  for (const vx of [-6.5, -4.5, -2.5]) manifold.add(cyl(0.05, 0.85, MAT.paintDark, vx, 0.55, 0.4, 8)); // valve stems
  parts.manifold = manifold; g.add(manifold);

  const spec = BATTERY_SPEC.map((s) => ({ ...s, obj: parts[s.part] || g }));
  return { group: g, parts, spec };
}
