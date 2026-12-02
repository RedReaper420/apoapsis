import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import { getEquatorialNormal } from "../../utils/utils.js";
import { getKeplerianPosition } from "../kepler.js";

const _offset = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _field = new THREE.Vector3();
const _moonVelocity = new THREE.Vector3();
const _hostVelocity = new THREE.Vector3();

function getMagnetopauseRatio(body, host) {
	if (body === host || !(host?.magneticField > 0)) return Infinity;

	const magnetopause = host.magnetosphereRadius?.as(T.units.Dist.m);
	const position = body.position?.absolute;
	const center = host.position?.absolute;
	if (!position || !center || !Number.isFinite(magnetopause) || !(magnetopause > 0)) return Infinity;

	const distance = Math.hypot(position.x - center.x, position.y - center.y, (position.z ?? 0) - (center.z ?? 0));
	return Number.isFinite(distance) && distance > 0 ? distance / magnetopause : Infinity;
}

function getOrbitalVelocity(body, simTime, target) {
	const before = getKeplerianPosition(body.orbit, simTime - 1, body.parentBody);
	const after = getKeplerianPosition(body.orbit, simTime + 1, body.parentBody);
	return target.set(after.x - before.x, after.y - before.y, after.z - before.z).multiplyScalar(0.5);
}

/** Estimates the local plasma flow in the moon's frame and the axis of its auroral spots. */
export function sampleParentPlasma(body, simTime, flow, flank) {
	const parent = body.parentBody;
	let host;
	let distanceRatio;
	if (parent instanceof T.Planet) {
		host = parent;
		distanceRatio = getMagnetopauseRatio(body, host);
	} else if (parent instanceof T.BinaryPlanet) {
		const primaryRatio = getMagnetopauseRatio(body, parent.primary);
		const secondaryRatio = getMagnetopauseRatio(body, parent.secondary);
		host = primaryRatio <= secondaryRatio ? parent.primary : parent.secondary;
		distanceRatio = Math.min(primaryRatio, secondaryRatio);
	} else {
		return 0;
	}

	if (distanceRatio >= 1) return 0;
	const boundary = 1 - THREE.MathUtils.smoothstep(distanceRatio, 0.9, 1);

	const moonPosition = body.position.absolute;
	const hostPosition = host.position.absolute;
	_offset.set(
		moonPosition.x - hostPosition.x,
		moonPosition.y - hostPosition.y,
		(moonPosition.z ?? 0) - (hostPosition.z ?? 0)
	);
	const axis = getEquatorialNormal(host);
	_axis.set(axis.x, axis.y, axis.z);
	const rotationPeriod = host.rotationPeriod?.as(T.units.Time.s);
	const spin = Number.isFinite(rotationPeriod) && rotationPeriod !== 0 ? (2 * Math.PI) / rotationPeriod : 0;
	flow.crossVectors(_axis, _offset).multiplyScalar(spin);
	const plasmaSpeed = flow.length();

	getOrbitalVelocity(body, simTime, _moonVelocity);
	if (host !== parent) _moonVelocity.sub(getOrbitalVelocity(host, simTime, _hostVelocity));
	flow.sub(_moonVelocity);
	const relativeSpeed = flow.length();
	if (!Number.isFinite(relativeSpeed) || relativeSpeed <= 1e-6) return 0;
	flow.multiplyScalar(1 / relativeSpeed);

	// The flanks lie perpendicular to the incoming flow and the local host dipole field.
	_offset.normalize();
	_field.copy(_offset).multiplyScalar(3 * _axis.dot(_offset)).sub(_axis).normalize();
	flank.crossVectors(flow, _field);
	const transverse = flank.length();
	flank.normalize();
	const slip = Math.min(1, 4 * relativeSpeed / Math.max(1, plasmaSpeed, _moonVelocity.length()));
	return boundary * slip * transverse;
}
