
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";

let sharedMagTemplate = null;

/**
 * Builds a reusable unit-scale 3D magnetosphere template (R_Mp = 1).
 * Local coordinate convention:
 *  -X : direction toward the star / incoming plasma flow (magnetopause apex at x = -1)
 *  +X : direction of stellar radiation / magnetotail (field lines compressed/pushed along +X)
 *  ±Z / ±Y : dipole axis poles (top/bottom in polar plane XZ and ecliptic cross-section XY)
 */
function createMagnetosphereGroup() {
	const group = new THREE.Group();

	const loopMat = new THREE.LineBasicMaterial({
		color: 0x00bfff,
		transparent: true,
		opacity: 0.20,
		depthWrite: false
	});

	const shockMat = new THREE.LineBasicMaterial({
		color: 0x00ffff,
		transparent: true,
		opacity: 0.33,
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
		mat.opacity = 0.20 * opacityScale;

		for (let i = 1; i <= lineCount; i++) {
			const norm = i / lineCount;
			const sizeFactor = norm * 1.5;

			// side = -1: dayside loops facing the star (-X), compressed/pushed in +X direction
			// side = +1: nightside loops facing the tail (+X), stretched along +X direction
			for (const side of [-1, 1]) {
				const pts = [];
				for (let j = 0; j <= steps; j++) {
					// theta runs from top pole (0) to bottom pole (PI)
					const theta = (j / steps) * Math.PI;
					const sinT = Math.sin(theta);
					const cosT = Math.cos(theta);

					// Dipole radial distance r = L * sin^2(theta), zero at the poles (theta = 0, PI)
					const rDip = sizeFactor * (sinT ** 2);
					const perp = rDip * cosT * (1.0 + 0.12 * side * sinT);

					let x;
					if (side < 0) {
						// Dayside (-X): compressed toward the planet and indented by stellar radiation along +X
						x = -rDip * sinT * (0.72 - 0.24 * norm * (sinT ** 2)) + 0.18 * rDip * (cosT ** 2);
						const mpLimit = -0.92 + (perp ** 2) / 3.5;
						if (x < mpLimit) {
							x = mpLimit;
						}
					} else {
						// Nightside (+X): swept back and elongated along the stellar radiation direction (+X)
						x = rDip * (1.05 * sinT + 0.25 * (cosT ** 2));
					}

					pts.push(new THREE.Vector3(x, perp * cosP, perp * sinP));
				}
				const geo = new THREE.BufferGeometry().setFromPoints(pts);
				group.add(new THREE.LineLoop(geo, mat));
			}
		}

		// Magnetopause / bow shock parabola in this plane (apex at x = -1 facing the star, tail opening toward +X)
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

const _xAxisVec = new THREE.Vector3();
const _yAxisVec = new THREE.Vector3();
const _zAxisVec = new THREE.Vector3();
const _poleVec = new THREE.Vector3();
const _fallbackUp = new THREE.Vector3();
const _rotMatrix = new THREE.Matrix4();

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

	// Determine radiation / plasma flow direction (+X of magGroup points along radiation flow, -X magnetopause faces star)
	const starPos = this.genData.parentStar.position.absolute;
	const myPos = this.position.absolute;

	let dirX = myPos.x - starPos.x;
	let dirY = myPos.y - starPos.y;
	let dirZ = (myPos.z ?? 0) - (starPos.z ?? 0);

	if (this.parentBody instanceof T.Planet) {
		if (this.parentBody.magneticField > 0) {
			if (this.parentBody.magnetosphereRadius.as(T.units.Dist.m) > this.sma.as(T.units.Dist.m)) {
				const parentPos = this.parentBody.position.absolute;
				const rx = parentPos.x - myPos.x;
				const ry = parentPos.y - myPos.y;
				const rz = (parentPos.z ?? 0) - (myPos.z ?? 0);
				const orbitNormal = utils.getOrbitNormal(this);
				const sign = this.genData?.retrograde ? -1 : 1;
				// Tail (+X) points opposite to orbital motion so the magnetopause (-X) faces forward along the orbit
				dirX = (orbitNormal.y * rz - orbitNormal.z * ry) * sign;
				dirY = (orbitNormal.z * rx - orbitNormal.x * rz) * sign;
				dirZ = (orbitNormal.x * ry - orbitNormal.y * rx) * sign;
			}
		}
	}

	_xAxisVec.set(dirX, dirY, dirZ);
	if (_xAxisVec.lengthSq() > 1e-12) {
		_xAxisVec.normalize();

		const eqNormal = utils.getEquatorialNormal(this);
		_poleVec.set(eqNormal.x, eqNormal.y, eqNormal.z);
		if (_poleVec.lengthSq() > 1e-12) {
			_poleVec.normalize();
		} else {
			_poleVec.set(0, 0, 1);
		}

		_yAxisVec.crossVectors(_poleVec, _xAxisVec);
		if (_yAxisVec.lengthSq() < 1e-12) {
			_fallbackUp.set(0, 0, 1);
			if (Math.abs(_xAxisVec.z) > 0.9) _fallbackUp.set(0, 1, 0);
			_yAxisVec.crossVectors(_fallbackUp, _xAxisVec);
		}
		_yAxisVec.normalize();
		_zAxisVec.crossVectors(_xAxisVec, _yAxisVec).normalize();

		_rotMatrix.makeBasis(_xAxisVec, _yAxisVec, _zAxisVec);
		b3d.magGroup.quaternion.setFromRotationMatrix(_rotMatrix);
	}
}

