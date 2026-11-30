
import * as THREE from "../dependencies/three.module.min.js";
import * as T from "../data/types.js";

import drawTrail from "./body-drawers/trail.js";
import drawOrbit from "./body-drawers/orbit.js";
import drawHint from "./body-drawers/hint.js";

import drawHabitableZone from "./body-drawers/habitable-zone.js";
import drawMagneticField from "./body-drawers/magnetic-field.js";

import drawBarycenter from "./body-drawers/barycenter.js";
import drawStar from "./body-drawers/star.js";
import drawPlanet from "./body-drawers/planet.js";

import drawRings from "./body-drawers/rings.js";
import drawAtmosphere from "./body-drawers/atmosphere.js";
import drawLighting from "./body-drawers/lighting.js";

const _zAxis = new THREE.Vector3(0, 0, 1);
const _tiltAxisVec = new THREE.Vector3();

/**
 * Computes a quaternion that tilts the local +Z axis (0, 0, 1) to align with the body's
 * rotation axis line in the upper hemisphere (z >= 0), avoiding 180-deg flip singularities.
 *
 * @param {T.Body} body
 * @param {THREE.Quaternion} targetQuat
 * @returns {THREE.Quaternion}
 */
export function getBodyTiltQuaternion(body, targetQuat = new THREE.Quaternion()) {
	const axis = body?.rotationAxis;
	if (!axis) {
		return targetQuat.identity();
	}

	let ax = axis.x ?? 0;
	let ay = axis.y ?? 0;
	let az = axis.z ?? 1;

	// Use the upper-hemisphere direction of the rotation axis line;
	// retrograde direction is encoded by the sign of rotationPeriod.
	if (az < 0) {
		ax = -ax;
		ay = -ay;
		az = -az;
	}

	_tiltAxisVec.set(ax, ay, az);
	if (_tiltAxisVec.lengthSq() > 1e-12) {
		_tiltAxisVec.normalize();
		targetQuat.setFromUnitVectors(_zAxis, _tiltAxisVec);
	} else {
		targetQuat.identity();
	}

	return targetQuat;
}

/**
 * 
 * @param {T.Body} body 
 */
export function setDrawFunctions(body, renderer) {
	Object.defineProperty(body, 'renderer', {
		value: renderer,
		enumerable: false,
		writable: true,
		configurable: true
	});

	body.updateVisualState = updateVisualState;
	body.drawOverlays = drawOverlays;
	body.drawBody = drawBody;

	body.drawTrail = drawTrail;
	body.drawOrbit = drawOrbit;

	body.drawHabitableZone = drawHabitableZone;
	body.drawMagneticField = drawMagneticField;

	body.drawBarycenter = drawBarycenter;
	body.drawStar = drawStar;
	body.drawPlanet = drawPlanet;

	body.drawRings = drawRings;
	body.drawAtmosphere = drawAtmosphere;
	body.drawLighting = drawLighting;

	body.drawHint = drawHint;
}

function updateVisualState() {
	const rend = this.renderer;

	this.sim.radius_vis = this.sim.radius / rend.metersPerPixel;
	this.sim.radius_atm_vis = this.sim.radius_atm / rend.metersPerPixel;
	this.sim.system_vis = this.systemRadius / rend.metersPerPixel;
	this.sim.radius_vis_scaled = this instanceof T.Binary ? 0.5 : Math.log10(1.0 + (this.sim.radius / 1000) * 0.1);

	if (!rend.setting_showAtmospheres)
		this.sim.radius_atm_vis = (this.sim.radius + 1) / rend.metersPerPixel;

	if (!rend.setting_applyScaling)
		this.sim.radius_vis_scaled = this.sim.radius_vis;
}

function isOffscreen() {
	const coords = this.position.screen;
	const rend = this.renderer;
	return Math.hypot(coords.x, coords.y) > Math.max(rend.screenWidth, rend.screenHeight) * 50;
}

/** Updates 3D overlays: orbits, trails, habitable zones and magnetic fields. */
function drawOverlays() {
	this.drawOrbit();
	this.drawTrail();
	this.drawHabitableZone();
	this.drawMagneticField();
}

function drawBody() {
	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	const invScale = 1 / rend.metersPerPixel;
	b3d.group.position.set(
		this.position.relative.x * invScale,
		this.position.relative.y * invScale,
		(this.position.relative.z ?? 0) * invScale
	);

	if (isOffscreen.call(this)) {
		b3d.group.visible = false;
		return;
	}
	b3d.group.visible = true;

	this.drawBarycenter();
	this.drawStar(rend.simTimeSeconds);
	this.drawPlanet(rend.simTimeSeconds);
	this.drawLighting();
	this.drawAtmosphere();
	this.drawRings();
	this.drawHint();
}
