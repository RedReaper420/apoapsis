
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";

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

	const segments = 360;

	if (!b3d.orbitLine) {
		const positions = new Float32Array(segments * 3);
		for (let i = 0; i < segments; i++) {
			const nu = (i / segments) * 2 * Math.PI;
			const pos = getPositionAtTrueAnomaly(nu, this.orbit, this.parentBody);
			positions[i * 3]     = pos.x;
			positions[i * 3 + 1] = pos.y;
			positions[i * 3 + 2] = pos.z;
		}

		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

		const color = utils.parseColor(this.color);
		for (const c in color) {
			color[c] = Math.round(Math.pow(Math.max(1, color[c]) / 255, 0.5) * 255);
		}

		const mat = new THREE.LineBasicMaterial({
			color: new THREE.Color(color.r / 255, color.g / 255, color.b / 255),
			transparent: true,
			opacity: 0.5,
			depthWrite: false
		});

		const line = new THREE.LineLoop(geo, mat);
		line.frustumCulled = false;
		b3d.orbitLine = line;
		rend.orbitGroup.add(line);
	}

	b3d.orbitLine.visible = true;
	const parentRel = this.parentBody.position.relative;
	const invScale = 1 / rend.metersPerPixel;

	b3d.orbitLine.position.set(
		parentRel.x * invScale,
		parentRel.y * invScale,
		(parentRel.z ?? 0) * invScale
	);
	b3d.orbitLine.scale.setScalar(invScale);
}

/**
 * @param {number} nu
 * @param {T.Orbit} orbit
 * @param {T.Body|null} [parentBody=null]
 */
function getPositionAtTrueAnomaly(nu, orbit, parentBody = null) {
	const r = (orbit.a * (1 - orbit.e ** 2)) / (1 + orbit.e * Math.cos(nu));

	const xOrb = r * Math.cos(nu);
	const yOrb = r * Math.sin(nu);

	const cosW = Math.cos(orbit.w), sinW = Math.sin(orbit.w);
	const cosI = Math.cos(orbit.i), sinI = Math.sin(orbit.i);
	const cosO = Math.cos(orbit.Omega), sinO = Math.sin(orbit.Omega);

	const Px = cosW * cosO - sinW * cosI * sinO;
	const Py = cosW * sinO + sinW * cosI * cosO;
	const Pz = sinW * sinI;

	const Qx = -sinW * cosO - cosW * cosI * sinO;
	const Qy = -sinW * sinO + cosW * cosI * cosO;
	const Qz = cosW * sinI;

	const x = xOrb * Px + yOrb * Qx;
	const y = xOrb * Py + yOrb * Qy;
	const z = xOrb * Pz + yOrb * Qz;

	if (parentBody) {
		const parentEqNormal = utils.getEquatorialNormal(parentBody);
		return utils.rotateFromZAxis({ x, y, z }, parentEqNormal);
	}

	return {
		x,
		y,
		z
	};
}

