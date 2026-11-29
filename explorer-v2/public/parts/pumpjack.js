// PUMPJACK: the keystone part. Parametric, code-built, named parts, real
// four-bar linkage kinematics (crank -> pitman arms -> walking beam solved
// per frame), horse head + bridle + polished rod following the beam.
// Proportions: representative Lufkin C-640 class conventional crank-balanced
// unit, in meters. Schematic proportions, not a fabrication drawing.
// Industrial Calm materials: warm graphite painted steel, cast iron,
// galvanized accents. Signal orange appears only in the spec layer, never
// on the machine. States: pumping / idle / down, carried by motion + lamp.
import * as THREE from "three";

// ---------- materials ----------
function noiseTexture(base, fleck, n = 900) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  g.fillStyle = fleck;
  for (let i = 0; i < n; i++) {
    g.globalAlpha = Math.random() * 0.16;
    g.fillRect(Math.random() * 128, Math.random() * 128, 1.6, 1.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const MAT = {
  paint: new THREE.MeshStandardMaterial({ map: noiseTexture("#43484d", "#6a7076"), color: 0xb9bdc2, roughness: 0.58, metalness: 0.35 }),
  paintDark: new THREE.MeshStandardMaterial({ map: noiseTexture("#2c2f33", "#454a4f"), color: 0xa8adb3, roughness: 0.66, metalness: 0.3 }),
  cast: new THREE.MeshStandardMaterial({ map: noiseTexture("#232527", "#3c4043"), color: 0x9fa4a9, roughness: 0.82, metalness: 0.25 }),
  galv: new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.34, metalness: 0.85 }),
  rod: new THREE.MeshStandardMaterial({ color: 0xd6dade, roughness: 0.18, metalness: 0.95 }),
  pad: new THREE.MeshStandardMaterial({ map: noiseTexture("#8d8578", "#a39a89", 1600), color: 0xbdb5a6, roughness: 1, metalness: 0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.95, metalness: 0 }),
};

// ---------- helpers ----------
function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}
function cyl(r, h, mat, x = 0, y = 0, z = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
  m.position.set(x, y, z);
  return m;
}
const UP = new THREE.Vector3(0, 1, 0);
function tubeBetween(a, b, r, mat, seg = 12) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(UP, dir.normalize());
  return m;
}
function stretchTube(mesh, a, b) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  mesh.position.copy(a).addScaledVector(dir, 0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
}

// ---------- dimensions (meters) ----------
const D = {
  padL: 12.4, padW: 5.4,
  skidL: 10.2, skidW: 2.3, skidH: 0.32, padTop: 0.16,
  pivotH: 4.42,                 // saddle bearing height above pad top
  beamLen: 6.6, beamFront: 3.55, beamTail: -2.95, tailPin: [-2.35, -0.34],
  crankC: [-1.72, 1.52], crankR: 0.85, pitmanZ: 0.34, crankZ: 0.66,
  headR: 1.5, wellX: 4.42, spm: 8,
};

export const PUMPJACK_SPEC = [
  { id: "01", name: "Horse head", dims: "arc R1.50 m", part: "horseHead", off: [0.4, 0.5, 0] },
  { id: "02", name: "Walking beam", dims: "6.60 m I-beam", part: "beam", off: [0.4, 0.35, 0] },
  { id: "03", name: "Saddle bearing", dims: "at 4.42 m", part: "saddle", off: [0, 0.1, 0.3] },
  { id: "04", name: "Samson post", dims: "A-frame, braced", part: "samson", off: [-0.3, -1.6, 0.6] },
  { id: "05", name: "Pitman arm", dims: "3.10 m, pair", part: "pitmanL", off: [0, 0, 0] },
  { id: "06", name: "Counterweight", dims: "cast, pair", part: "crank", off: [1.0, 0, 0.66] },
  { id: "07", name: "Gearbox", dims: "double reduction", part: "gearbox", off: [0, 0.5, 0] },
  { id: "08", name: "Prime mover", dims: "electric, finned", part: "motor", off: [0, 0.4, 0] },
  { id: "09", name: "Belt guard", dims: "galvanized", part: "beltGuard", off: [0, 0, 0.2] },
  { id: "10", name: "Polished rod + carrier", dims: "stroke ~1.2 m", part: "rodGroup", off: [0, -0.5, 0] },
  { id: "11", name: "Wellhead + pumping tee", dims: "flow line out", part: "wellhead", off: [0, 0.75, 0] },
  { id: "12", name: "Control panel + lamp", dims: "state lamp on top", part: "panel", off: [0, 0.85, 0] },
  { id: "13", name: "Base skid + pad", dims: "10.2 m skid on 12.4 m pad", part: "skid", off: [-3.4, 0.1, 0.8] },
  { id: "14", name: "Access ladder", dims: "5 rung", part: "ladder", off: [0, -1.4, 0.15] },
];

export function createPumpjack() {
  const g = new THREE.Group();
  const parts = {};
  const base = D.padTop + D.skidH; // top of skid

  // pad + skid
  const pad = box(D.padL, D.padTop, D.padW, MAT.pad, 0, D.padTop / 2, 0);
  parts.pad = pad; g.add(pad);
  const skid = new THREE.Group();
  skid.add(box(D.skidL, D.skidH, 0.28, MAT.paintDark, 0, 0, -D.skidW / 2 + 0.14));
  skid.add(box(D.skidL, D.skidH, 0.28, MAT.paintDark, 0, 0, D.skidW / 2 - 0.14));
  for (let i = -4; i <= 4; i++) skid.add(box(0.24, D.skidH * 0.8, D.skidW - 0.3, MAT.paintDark, i * 1.15, 0, 0));
  skid.position.y = D.padTop + D.skidH / 2;
  parts.skid = skid; g.add(skid);

  // samson post: A-frame in the Z plane at x=0, saddle at pivotH
  const samson = new THREE.Group();
  const legTopL = new THREE.Vector3(0, base + D.pivotH - 0.25, -0.16);
  const legTopR = new THREE.Vector3(0, base + D.pivotH - 0.25, 0.16);
  samson.add(tubeBetween(new THREE.Vector3(0.1, base, -1.02), legTopL, 0.09, MAT.paint));
  samson.add(tubeBetween(new THREE.Vector3(0.1, base, 1.02), legTopR, 0.09, MAT.paint));
  samson.add(tubeBetween(new THREE.Vector3(-0.55, base, -0.8), legTopL, 0.07, MAT.paint));
  samson.add(tubeBetween(new THREE.Vector3(-0.55, base, 0.8), legTopR, 0.07, MAT.paint));
  samson.add(tubeBetween(new THREE.Vector3(-0.18, base + 1.9, -0.72), new THREE.Vector3(-0.18, base + 1.9, 0.72), 0.045, MAT.paintDark));
  samson.add(tubeBetween(new THREE.Vector3(0.02, base + 3.1, -0.45), new THREE.Vector3(0.02, base + 3.1, 0.45), 0.04, MAT.paintDark));
  parts.samson = samson; g.add(samson);

  // saddle bearing housing at the pivot
  const saddle = new THREE.Group();
  saddle.add(box(0.62, 0.42, 0.56, MAT.cast, 0, 0, 0));
  const saddleShaft = cyl(0.11, 0.8, MAT.galv, 0, 0.05, 0);
  saddleShaft.rotation.x = Math.PI / 2;
  saddle.add(saddleShaft);
  saddle.position.set(0, base + D.pivotH - 0.12, 0);
  parts.saddle = saddle; g.add(saddle);

  // gearbox + crank
  const gearbox = new THREE.Group();
  gearbox.add(box(1.55, 1.3, 1.15, MAT.paint, 0, 0.65, 0));
  gearbox.add(box(1.65, 0.14, 1.25, MAT.paintDark, 0, 1.36, 0));
  gearbox.add(box(0.7, 0.3, 0.7, MAT.paintDark, -0.2, 1.5, 0));
  gearbox.position.set(D.crankC[0], base, 0);
  parts.gearbox = gearbox; g.add(gearbox);

  const crank = new THREE.Group();
  crank.position.set(D.crankC[0], base + D.crankC[1], 0);
  for (const s of [-1, 1]) {
    crank.add(box(1.6, 0.3, 0.12, MAT.paintDark, 0.42, 0, s * D.crankZ));            // arm
    crank.add(box(0.78, 1.34, 0.24, MAT.cast, D.crankR * 0.94, 0, s * D.crankZ));     // counterweight slab
    const shaft = cyl(0.1, 0.34, MAT.galv, 0, 0, s * (D.crankZ - 0.2));
    shaft.rotation.x = Math.PI / 2;
    crank.add(shaft);
    const pin = cyl(0.075, 0.8, MAT.galv, D.crankR, 0, s * D.pitmanZ * 0.6);
    pin.rotation.x = Math.PI / 2;
    crank.add(pin);
  }
  const mainShaft = cyl(0.13, 1.7, MAT.galv, 0, 0, 0);
  mainShaft.rotation.x = Math.PI / 2;
  crank.add(mainShaft);
  parts.crank = crank; g.add(crank);

  // motor + belt guard
  const motor = new THREE.Group();
  motor.add(box(1.15, 0.18, 0.85, MAT.paintDark, 0, 0.09, 0));
  motor.add(box(1.05, 0.72, 0.68, MAT.paint, 0, 0.55, 0));
  for (let i = 0; i < 6; i++) motor.add(box(1.0, 0.05, 0.74, MAT.paintDark, 0, 0.3 + i * 0.11, 0));
  const bell = cyl(0.3, 0.3, MAT.paintDark, -0.66, 0.55, 0);
  bell.rotation.z = Math.PI / 2;
  motor.add(bell);
  motor.position.set(-3.85, base, 0);
  parts.motor = motor; g.add(motor);

  const beltGuard = tubeBetween(
    new THREE.Vector3(-3.35, base + 0.95, 0), new THREE.Vector3(-2.25, base + 1.95, 0), 0.3, MAT.galv
  );
  beltGuard.scale.z = 0.42;
  parts.beltGuard = beltGuard; g.add(beltGuard);

  // walking beam (pivot group at the saddle)
  const beam = new THREE.Group();
  beam.position.set(0, base + D.pivotH, 0);
  const beamLen = D.beamFront - D.beamTail;
  const beamCx = (D.beamFront + D.beamTail) / 2;
  beam.add(box(beamLen, 0.09, 0.4, MAT.paint, beamCx, 0.22, 0));   // top flange
  beam.add(box(beamLen, 0.09, 0.4, MAT.paint, beamCx, -0.22, 0));  // bottom flange
  beam.add(box(beamLen, 0.36, 0.09, MAT.paint, beamCx, 0, 0));     // web
  beam.add(box(0.5, 0.6, 0.5, MAT.cast, 0, -0.1, 0));              // saddle block
  beam.add(box(0.34, 0.3, 0.62, MAT.paintDark, D.tailPin[0], D.tailPin[1], 0)); // tail pin housing
  parts.beam = beam; g.add(beam);

  // horse head: arc segment at the beam front; bridle hangs from its face
  const horseHead = new THREE.Group();
  const arcGeo = new THREE.CylinderGeometry(D.headR, D.headR, 0.4, 28, 1, false, -1.15, 2.3);
  arcGeo.rotateX(Math.PI / 2);   // cylinder axis Y -> Z; arc bulge ends up facing -Y
  arcGeo.rotateZ(Math.PI / 2);   // bulge -Y -> +X: a forward-facing curved face
  const arc = new THREE.Mesh(arcGeo, MAT.paint);
  horseHead.add(arc);
  horseHead.add(box(0.5, 0.52, 0.46, MAT.paint, -0.55, 0.28, 0)); // neck block
  horseHead.position.set(D.beamFront, 0.1, 0);
  parts.horseHead = horseHead; beam.add(horseHead);

  // pitman arms (unit cylinders, stretched per frame)
  const pitmanGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 10);
  const pitmanL = new THREE.Mesh(pitmanGeo, MAT.paint);
  const pitmanR = new THREE.Mesh(pitmanGeo, MAT.paint);
  parts.pitmanL = pitmanL; parts.pitmanR = pitmanR;
  g.add(pitmanL, pitmanR);

  // bridle + carrier bar + polished rod (world group, follows the head)
  const rodGroup = new THREE.Group();
  const bridleGeo = new THREE.CylinderGeometry(0.016, 0.016, 1, 6);
  const bridleL = new THREE.Mesh(bridleGeo, MAT.galv);
  const bridleR = new THREE.Mesh(bridleGeo, MAT.galv);
  const carrier = box(0.1, 0.14, 0.62, MAT.cast, 0, 0, 0);
  const rodMesh = cyl(0.035, 1, MAT.rod, 0, 0, 0, 10);
  rodGroup.add(bridleL, bridleR, carrier, rodMesh);
  parts.rodGroup = rodGroup; g.add(rodGroup);

  // wellhead + pumping tee + flow line
  const wellhead = new THREE.Group();
  wellhead.add(box(1.1, 0.22, 1.1, MAT.pad, 0, 0.11, 0));
  const flange = cyl(0.27, 0.16, MAT.cast, 0, 0.3, 0); wellhead.add(flange);
  wellhead.add(cyl(0.19, 0.52, MAT.paint, 0, 0.62, 0));
  wellhead.add(cyl(0.13, 0.34, MAT.paintDark, 0, 1.05, 0));
  const teeArm = cyl(0.075, 0.55, MAT.paint, 0, 0.98, 0.32);
  teeArm.rotation.x = Math.PI / 2;
  wellhead.add(teeArm);
  const flowPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.98, 0.55), new THREE.Vector3(0, 0.9, 1.1),
    new THREE.Vector3(0, 0.35, 1.5), new THREE.Vector3(0, 0.28, 3.1),
  ]);
  wellhead.add(new THREE.Mesh(new THREE.TubeGeometry(flowPath, 20, 0.07, 10), MAT.paint));
  wellhead.add(cyl(0.05, 0.5, MAT.galv, 0, 1.32, 0)); // stuffing box / rod guide
  wellhead.position.set(D.wellX, D.padTop, 0);
  parts.wellhead = wellhead; g.add(wellhead);

  // control panel + status lamp
  const panel = new THREE.Group();
  panel.add(cyl(0.045, 1.25, MAT.galv, 0, 0.62, 0));
  panel.add(box(0.56, 0.74, 0.26, MAT.paint, 0, 1.55, 0));
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x3ddc97, emissive: 0x3ddc97, emissiveIntensity: 1.6, roughness: 0.4 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), lampMat);
  lamp.position.set(0, 2.0, 0);
  panel.add(lamp);
  panel.position.set(-2.9, D.padTop, 1.75);
  parts.panel = panel; g.add(panel);

  // ladder up the samson post (front leg, +Z side)
  const ladder = new THREE.Group();
  ladder.add(tubeBetween(new THREE.Vector3(0.42, base + 0.1, 0.86), new THREE.Vector3(0.2, base + 3.5, 0.3), 0.028, MAT.galv));
  ladder.add(tubeBetween(new THREE.Vector3(0.78, base + 0.1, 0.98), new THREE.Vector3(0.56, base + 3.5, 0.42), 0.028, MAT.galv));
  for (let i = 0; i < 5; i++) {
    const k = i / 4;
    const a = new THREE.Vector3().lerpVectors(new THREE.Vector3(0.42, base + 0.35, 0.86), new THREE.Vector3(0.2, base + 3.4, 0.3), k);
    const b = new THREE.Vector3().lerpVectors(new THREE.Vector3(0.78, base + 0.35, 0.98), new THREE.Vector3(0.56, base + 3.4, 0.42), k);
    ladder.add(tubeBetween(a, b, 0.02, MAT.galv));
  }
  parts.ladder = ladder; g.add(ladder);

  // ---------- kinematics ----------
  const pivotY = base + D.pivotH;
  const tailLocal = new THREE.Vector2(D.tailPin[0], D.tailPin[1]);
  const L2 = (() => { // pitman length from the neutral pose
    const p = new THREE.Vector2(D.crankC[0] + D.crankR, D.crankC[1]);
    const t = new THREE.Vector2(tailLocal.x, tailLocal.y + D.pivotH);
    return p.distanceTo(t);
  })();
  let phi = 0.6;        // crank angle
  let theta = 0;        // beam angle
  let state = "pumping";
  let restPhi = null;

  function solveTheta() {
    const px = D.crankC[0] + D.crankR * Math.cos(phi);
    const py = D.crankC[1] + D.crankR * Math.sin(phi);
    for (let i = 0; i < 5; i++) {
      const c = Math.cos(theta), s = Math.sin(theta);
      const tx = tailLocal.x * c - tailLocal.y * s;
      const ty = tailLocal.x * s + tailLocal.y * c + D.pivotH;
      const dx = tx - px, dy = ty - py;
      const f = dx * dx + dy * dy - L2 * L2;
      const dtx = -tailLocal.x * s - tailLocal.y * c;
      const dty = tailLocal.x * c - tailLocal.y * s;
      const df = 2 * (dx * dtx + dy * dty);
      if (Math.abs(df) < 1e-6) break;
      theta -= f / df;
    }
    theta = THREE.MathUtils.clamp(theta, -0.26, 0.26);
  }

  const _p = new THREE.Vector3(), _t = new THREE.Vector3();
  function pose() {
    crank.rotation.z = phi;
    beam.rotation.z = theta;
    solveTheta();
    beam.rotation.z = theta;
    // pitman arms: crank pin -> beam tail pin, both sides
    const px = D.crankC[0] + D.crankR * Math.cos(phi);
    const py = base + D.crankC[1] + D.crankR * Math.sin(phi);
    const c = Math.cos(theta), s = Math.sin(theta);
    const tx = tailLocal.x * c - tailLocal.y * s;
    const ty = pivotY + tailLocal.x * s + tailLocal.y * c;
    for (const [mesh, z] of [[pitmanL, -D.pitmanZ], [pitmanR, D.pitmanZ]]) {
      _p.set(px, py, z); _t.set(tx, ty, z);
      stretchTube(mesh, _p, _t);
    }
    // horse head world position -> bridle + rod. The bridle leaves the head
    // arc at the point closest to the vertical rod line, so the rod stays
    // vertical and only its length changes: that is the head's whole job.
    const fx = D.beamFront * c - 0.1 * s;
    const fy = pivotY + D.beamFront * s + 0.1 * c;
    const dx = THREE.MathUtils.clamp(D.wellX - fx, -D.headR * 0.97, D.headR * 0.97);
    const topX = D.wellX;
    const topY = fy + Math.sqrt(D.headR * D.headR - dx * dx);
    const carrierY = topY - 0.85;
    for (const [mesh, z] of [[bridleL, -0.17], [bridleR, 0.17]]) {
      _p.set(topX, topY, z); _t.set(D.wellX, carrierY, z > 0 ? 0.24 : -0.24);
      stretchTube(mesh, _p, _t);
    }
    carrier.position.set(D.wellX, carrierY, 0);
    const rodTop = carrierY - 0.05;
    const rodBot = D.padTop + 1.5;
    rodMesh.position.set(D.wellX, (rodTop + rodBot) / 2, 0);
    rodMesh.scale.set(1, Math.max(rodTop - rodBot, 0.1), 1);
  }

  const LAMP = { pumping: [0x3ddc97, 1.6], idle: [0xffb224, 0.7], down: [0xff5147, 1.2] };
  function setState(next) {
    state = next;
    restPhi = null;
    const [color, intensity] = LAMP[next];
    lampMat.color.setHex(color);
    lampMat.emissive.setHex(color);
    lampMat.emissiveIntensity = intensity;
  }
  function update(dt) {
    if (state === "pumping") {
      phi += dt * Math.PI * 2 * (D.spm / 60);
    } else if (state === "down") {
      // ease the crank to the nearest bottom-dead-center and stop
      if (restPhi === null) {
        const target = Math.round((phi + Math.PI / 2) / (Math.PI * 2)) * Math.PI * 2 - Math.PI / 2;
        restPhi = target <= phi ? target + Math.PI * 2 : target;
      }
      const diff = restPhi - phi;
      if (Math.abs(diff) > 0.002) phi += diff * Math.min(dt * 2.2, 1);
    }
    pose();
  }
  pose();

  // expose spec anchors (object + local offset) for the blueprint layer
  const spec = PUMPJACK_SPEC.map((s) => ({ ...s, obj: parts[s.part] || g }));
  return { group: g, parts, spec, setState, update, dims: D };
}
