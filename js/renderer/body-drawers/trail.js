
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";

const MAX_TRAIL_POINTS = 300;

export default function drawTrail() {
	if (this instanceof T.Binary)
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	if (rend.setting_drawTrails !== 2) {
		if (b3d.trailLine) b3d.trailLine.visible = false;
		return;
	}

	const simTime = rend.simTimeSeconds;
	if (this.sim.lastTrailTime !== simTime) {
		this.sim.lastTrailTime = simTime;
		this.sim.trail.push({
			x: this.position.absolute.x,
			y: this.position.absolute.y,
			z: this.position.absolute.z ?? 0
		});

		if (this.sim.trail.length > MAX_TRAIL_POINTS)
			this.sim.trail.shift();
	}

	const trailLen = this.sim.trail.length;
	if (trailLen < 2) {
		if (b3d.trailLine) b3d.trailLine.visible = false;
		return;
	}

	if (!b3d.trailLine) {
		const positions = new Float32Array(MAX_TRAIL_POINTS * 3);
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
		geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_TRAIL_POINTS * 4), 4));

		const color = utils.parseColor(this.color);
		for (const c in color) {
			color[c] = Math.round(Math.pow(Math.max(1, color[c]) / 255, 0.5) * 255);
		}

		const mat = new THREE.LineBasicMaterial({
			color: new THREE.Color(color.r / 255, color.g / 255, color.b / 255),
			vertexColors: true,
			transparent: true,
			depthWrite: false
		});

		const line = new THREE.Line(geo, mat);
		line.frustumCulled = false;
		b3d.trailLine = line;
		b3d.trailPositions = positions;
		rend.orbitGroup.add(line);
	}

	b3d.trailLine.visible = true;
	const posArr = b3d.trailPositions;
	const camPos = rend.cameraPosition;
	const invScale = 1 / rend.metersPerPixel;

	for (let i = 0; i < trailLen; i++) {
		const p = this.sim.trail[i];
		posArr[i * 3]     = (p.x - camPos.x) * invScale;
		posArr[i * 3 + 1] = (p.y - camPos.y) * invScale;
		posArr[i * 3 + 2] = ((p.z ?? 0) - (camPos.z ?? 0)) * invScale;
	}

	const geometry = b3d.trailLine.geometry;
	geometry.getAttribute('position').needsUpdate = true;

	const trailOpacity = 0.55;

	if (geometry.drawRange.count !== trailLen) {
		const colors = geometry.getAttribute('color');
		for (let i = 0; i < trailLen; i++) {
			colors.setXYZW(i, 1, 1, 1, trailOpacity * i / (trailLen - 1));
		}
		colors.needsUpdate = true;
		geometry.setDrawRange(0, trailLen);
	}
}

