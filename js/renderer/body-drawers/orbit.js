
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";

const ORBIT_SEGMENTS = 360;

/**
 * Precomputed non-linear angular offsets around the body (in eccentric anomaly):
 * - Index 0 is exactly at the body's center (dE = 0).
 * - Near the body (u -> 0), points are densely packed with micro-radian spacing (~u^4),
 *   so the curve passes smoothly through the body without chord sagitta jumps even at maximum zoom.
 * - Far from the body (|u| -> 1), spacing smoothly transitions to ~1.5-2 deg so the entire
 *   ellipse remains visually smooth without angular corners.
 */
const ORBIT_DELTA_TABLE = (() => {
	const dE = new Float64Array(ORBIT_SEGMENTS);
	const sinHalfDE = new Float64Array(ORBIT_SEGMENTS);
	const halfDE = new Float64Array(ORBIT_SEGMENTS);

	for (let i = 0; i < ORBIT_SEGMENTS; i++) {
		// Map index [0 .. N-1] to symmetric parameter u in (-1, 1], with i = 0 -> u = 0
		const raw = (i <= ORBIT_SEGMENTS / 2)
			? (i / (ORBIT_SEGMENTS / 2))
			: ((i - ORBIT_SEGMENTS) / (ORBIT_SEGMENTS / 2));

		const sign = Math.sign(raw);
		const absU = Math.abs(raw);

		// Quartic concentration near 0 blended with cubic/quad progression towards pi:
		// At |u| = 1/180 (first neighbor): delta ~= pi * (0.85 * (1/180)^4 + 0.15 * (1/180)^3) ~= 8.3e-8 rad
		// At |u| = 1 (opposite side of orbit): delta = pi
		const delta = sign * Math.PI * (0.85 * Math.pow(absU, 4) + 0.15 * Math.pow(absU, 3));

		dE[i] = delta;
		halfDE[i] = 0.5 * delta;
		sinHalfDE[i] = Math.sin(0.5 * delta);
	}

	return { dE, halfDE, sinHalfDE };
})();

export default function drawOrbit() {
	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	if (this.parentBody === null)
		return;

	const a_px = this.orbit.a / rend.metersPerPixel;
	const visible = (rend.setting_drawTrails === 1) && (a_px >= 0.5);

	if (!visible) {
		if (b3d.orbitLine) b3d.orbitLine.visible = false;
		return;
	}

	if (!b3d.orbitLine) {
		// Duplicate the vertex at the body so each end of the gradient has its own alpha.
		const vertexCount = ORBIT_SEGMENTS + 1;
		const positions = new Float32Array(vertexCount * 3);
		const geo = new THREE.BufferGeometry();
		const posAttr = new THREE.BufferAttribute(positions, 3);
		posAttr.setUsage(THREE.DynamicDrawUsage);
		geo.setAttribute('position', posAttr);

		const colors = new THREE.BufferAttribute(new Float32Array(vertexCount * 4), 4);
		const reversed = this.orbit.n < 0;
		const orbitFading = 0.67;
		for (let i = 0; i < ORBIT_SEGMENTS; i++) {
			const fraction = ORBIT_DELTA_TABLE.dE[i] / (2 * Math.PI);
			const progress = fraction < 0 ? 1 + fraction : fraction;
			colors.setXYZW(i, 1, 1, 1, reversed ? 1 - progress * orbitFading : (1 - orbitFading) + progress * orbitFading);
		}
		colors.setXYZW(ORBIT_SEGMENTS, 1, 1, 1, reversed ? 0 : 1);
		geo.setAttribute('color', colors);

		const color = utils.parseColor(this.color);
		for (const c in color) {
			color[c] = Math.round(Math.pow(Math.max(1, color[c]) / 255, 0.5) * 255);
		}

		const mat = new THREE.LineBasicMaterial({
			color: new THREE.Color(color.r / 255, color.g / 255, color.b / 255),
			vertexColors: true,
			transparent: true,
			opacity: 0.5,
			depthWrite: false
		});

		const line = new THREE.Line(geo, mat);
		line.frustumCulled = false;
		b3d.orbitLine = line;
		b3d.orbitPositions = positions;
		b3d.orbitBasis = computeOrbitBasis(this.orbit, this.parentBody);
		b3d.lastOrbitE = NaN;
		rend.orbitGroup.add(line);
	}

	b3d.orbitLine.visible = true;

	const E0 = this.position.local.E ?? 0;
	if (b3d.lastOrbitE !== E0) {
		b3d.lastOrbitE = E0;
		updateOrbitPositions(b3d.orbitPositions, b3d.orbitBasis, E0);
		b3d.orbitLine.geometry.getAttribute('position').needsUpdate = true;
	}

	const bodyRel = this.position.relative;
	const invScale = 1 / rend.metersPerPixel;

	b3d.orbitLine.position.set(
		bodyRel.x * invScale,
		bodyRel.y * invScale,
		(bodyRel.z ?? 0) * invScale
	);
	b3d.orbitLine.scale.setScalar(invScale);
}

/**
 * Precomputes scaled 3D orbital basis vectors A = a * P and B = b * Q in world space
 * so each vertex can be evaluated with just additions and multiplications.
 * @param {T.Orbit} orbit
 * @param {T.Body|null} [parentBody=null]
 */
function computeOrbitBasis(orbit, parentBody = null) {
	const a = orbit.a;
	const b = orbit.a * Math.sqrt(1 - orbit.e * orbit.e);

	const cosW = Math.cos(orbit.w), sinW = Math.sin(orbit.w);
	const cosI = Math.cos(orbit.i), sinI = Math.sin(orbit.i);
	const cosO = Math.cos(orbit.Omega), sinO = Math.sin(orbit.Omega);

	let P = {
		x: cosW * cosO - sinW * cosI * sinO,
		y: cosW * sinO + sinW * cosI * cosO,
		z: sinW * sinI
	};

	let Q = {
		x: -sinW * cosO - cosW * cosI * sinO,
		y: -sinW * sinO + cosW * cosI * cosO,
		z: cosW * sinI
	};

	if (parentBody) {
		const parentEqNormal = utils.getEquatorialNormal(parentBody);
		P = utils.rotateFromZAxis(P, parentEqNormal);
		Q = utils.rotateFromZAxis(Q, parentEqNormal);
	}

	return {
		Ax: a * P.x,
		Ay: a * P.y,
		Az: a * P.z,
		Bx: b * Q.x,
		By: b * Q.y,
		Bz: b * Q.z
	};
}

/**
 * Updates vertex coordinates in Float64 relative to the body's current orbital position E0,
 * using trig difference identities to avoid catastrophic cancellation near dE = 0:
 *   cos(E0 + dE) - cos(E0) = -2 * sin(E0 + dE/2) * sin(dE/2)
 *   sin(E0 + dE) - sin(E0) =  2 * cos(E0 + dE/2) * sin(dE/2)
 *
 * @param {Float32Array} positions
 * @param {{ Ax: number, Ay: number, Az: number, Bx: number, By: number, Bz: number }} basis
 * @param {number} E0
 */
function updateOrbitPositions(positions, basis, E0) {
	const { halfDE, sinHalfDE } = ORBIT_DELTA_TABLE;
	const { Ax, Ay, Az, Bx, By, Bz } = basis;

	// The first and last vertices stay at the body's center (0, 0, 0).
	for (let i = 1; i < ORBIT_SEGMENTS; i++) {
		const midE = E0 + halfDE[i];
		const twoSinHalf = 2 * sinHalfDE[i];

		const dCos = -Math.sin(midE) * twoSinHalf;
		const dSin =  Math.cos(midE) * twoSinHalf;

		const idx = i * 3;
		positions[idx]     = dCos * Ax + dSin * Bx;
		positions[idx + 1] = dCos * Ay + dSin * By;
		positions[idx + 2] = dCos * Az + dSin * Bz;
	}
}


