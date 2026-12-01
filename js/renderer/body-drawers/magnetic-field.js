
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";

let sharedMagTemplate = null;

/**
 * Builds a reusable unit-scale 3D magnetosphere template (R_Mp = 1)
 * with dipole loops in 4 azimuth planes around the tail axis (+X) and a 3D bow shock.
 */
function createMagnetosphereGroup() {
	const group = new THREE.Group();

	const loopMat = new THREE.LineBasicMaterial({
		color: 0x00bfff,
		transparent: true,
		opacity: 0.25,
		depthWrite: false
	});

	const shockMat = new THREE.LineBasicMaterial({
		color: 0x00ffff,
		transparent: true,
		opacity: 0.38,
		depthWrite: false
	});

	const lineCount = 8;
	const steps = 45;
	// 2 orthogonal planes (0 deg = ecliptic XY, 90 deg = polar XZ) so it looks great in both 2D and 3D
	const planes = [0, Math.PI / 2];

	for (const planeAngle of planes) {
		const cosP = Math.cos(planeAngle);
		const sinP = Math.sin(planeAngle);
		const opacityScale = planeAngle === 0 ? 1.0 : 0.7;
		const mat = planeAngle === 0 ? loopMat : loopMat.clone();
		mat.opacity = 0.25 * opacityScale;

		for (let i = 1; i <= lineCount; i++) {
			const sizeFactor = (i / lineCount) * 1.5;

			for (const side of [1, -1]) {
				const pts = [];
				for (let j = 0; j <= steps; j++) {
					const theta = (j / steps) * Math.PI;
					let r = sizeFactor * (Math.sin(theta) ** 2);
					const asymmetry = 1.0 - 0.4 * (1.0 - Math.cos(theta));
					r *= asymmetry;

					if (Math.cos(theta) < 0 && r > 1.0) {
						r = 1.0;
					}

					const x = r * Math.cos(theta);
					const perp = r * Math.sin(theta) * side;
					pts.push(new THREE.Vector3(x, perp * cosP, perp * sinP));
				}
				const geo = new THREE.BufferGeometry().setFromPoints(pts);
				group.add(new THREE.LineLoop(geo, mat));
			}
		}

		// Bow shock parabola in this plane
		const shockPts = [];
		for (let s = -2.5; s <= 2.5001; s += 5.0 / 45) {
			const x = -1.0 + (s ** 2) / 3.5;
			shockPts.push(new THREE.Vector3(x, s * cosP, s * sinP));
		}
		const shockGeo = new THREE.BufferGeometry().setFromPoints(shockPts);
		group.add(new THREE.Line(shockGeo, shockMat));
	}

	return group;
}

const _zAxis = new THREE.Vector3(0, 0, 1);
const _qTilt = new THREE.Quaternion();
const _qAzimuth = new THREE.Quaternion();

export default function drawMagneticField() {
	if (!(this instanceof T.Planet))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	const visible = rend.setting_showMagnetospheres && (this.sim.radius_vis >= 0.1) && (this.magneticField > 0);
	if (!visible) {
		if (b3d.magGroup) b3d.magGroup.visible = false;
		return;
	}

	if (!b3d.magGroup) {
		if (!sharedMagTemplate) {
			sharedMagTemplate = createMagnetosphereGroup();
		}
		b3d.magGroup = sharedMagTemplate.clone();
		b3d.group.add(b3d.magGroup);
	}

	b3d.magGroup.visible = true;

	const R_Mp = this.magnetosphereRadius.as(T.units.Dist.m) / rend.metersPerPixel;
	b3d.magGroup.scale.setScalar(Math.max(0.01, R_Mp));

	// Determine tail direction (+X of magGroup points away from star / plasma flow)
	const starPos = this.genData.parentStar.position.absolute;
	const myPos = this.position.absolute;

	let dirX = myPos.x - starPos.x;
	let dirY = myPos.y - starPos.y;

	if (this.parentBody instanceof T.Planet) {
		if (this.parentBody.magneticField > 0) {
			if (this.parentBody.magnetosphereRadius.as(T.units.Dist.m) > this.sma.as(T.units.Dist.m)) {
				const parentPos = this.parentBody.position.absolute;
				const rx = parentPos.x - myPos.x;
				const ry = parentPos.y - myPos.y;
				const sign = this.genData?.retrograde ? -1 : 1;
				// Tail points opposite to orbital motion so the bow shock (-X) faces forward along the orbit
				dirX = -ry * sign;
				dirY = rx * sign;
			}
		}
	}

	if (dirX * dirX + dirY * dirY > 1e-12) {
		const azimuth = Math.atan2(dirY, dirX);
		getBodyTiltQuaternion(this, _qTilt);
		_qAzimuth.setFromAxisAngle(_zAxis, azimuth);
		b3d.magGroup.quaternion.multiplyQuaternions(_qTilt, _qAzimuth);
	}
}

