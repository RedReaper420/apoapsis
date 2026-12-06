import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { calculateOrbitalPeriod } from "../../generators/planet-gen.js";
import { getBinaryCompanion, isMoon } from "../../data/body-role.js";

const distanceUnits = [T.units.Dist.m, T.units.Dist.km, T.units.Dist.AU, T.units.Dist.ly];
const periodUnits = [T.units.Time.s, T.units.Time.h, T.units.Time.d, T.units.Time.y];

function orbitField(section, field) {
	return section.querySelector(`[data-orbit="${field}"]`);
}

function cloneOrbitSection() {
	return document.importNode(document.getElementById('template_orbit').content, true);
}

function getOrbitalPeriod(body) {
	return body.orbitalPeriod?.value > 0 ? body.orbitalPeriod : calculateOrbitalPeriod(body);
}

function formatDistance(distance) {
	const { value, unit } = utils.getFittingValue(distance, T.units.Dist.m, distanceUnits);
	return `${value.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ${unit}`;
}

function formatAngle(angle) {
	return Number.isFinite(angle) ? `${utils.radToDeg(angle).toFixed(2)}°` : '—';
}

function renderMeasurements(section, axis, eccentricity, period) {
	const { value, unit } = utils.getFittingValue(period, T.units.Time.s, periodUnits, 0.9);
	orbitField(section, 'period').textContent = `${value.toFixed(2)} ${unit}`;
	orbitField(section, 'axis').textContent = formatDistance(axis);
	orbitField(section, 'periapsis').textContent = formatDistance(new T.Value(axis.value * (1 - eccentricity), axis.unit));
	orbitField(section, 'apoapsis').textContent = formatDistance(new T.Value(axis.value * (1 + eccentricity), axis.unit));
	orbitField(section, 'eccentricity').textContent = eccentricity.toPrecision(2);
}

function formatBody(body) {
	const icon = body instanceof T.Binary ? '♋'
		: body instanceof T.Star ? '☀️'
		: body.type === T.planetTypes.Terrestrial ? '🌑' : '🪐';
	return `${icon} ${body.name}`;
}

function getBarycentricAxis(body, companion) {
	if (Number.isFinite(body.orbit.a) && body.orbit.a > 0) {
		return new T.Value(body.orbit.a, T.units.Dist.m);
	}

	// Older saves may only have the relative semi-major axis of the pair.
	const companionFraction = companion.mass.as(T.units.Mass.kg) / body.parentBody.mass.as(T.units.Mass.kg);
	return new T.Value(body.sma.value * companionFraction, body.sma.unit);
}

export default function generateOrbitSection(body) {
	const section = cloneOrbitSection();
	const host = body.parentBody;
	const companion = getBinaryCompanion(body);
	const axis = companion ? getBarycentricAxis(body, companion) : body.sma;
	const period = getOrbitalPeriod(body);

	orbitField(section, 'center').textContent = formatBody(host);
	if (body instanceof T.Binary) section.querySelector('summary').textContent = 'External orbit';

	if (companion) {
		if (!(body instanceof T.Binary)) section.querySelector('summary').textContent = 'Orbit around barycenter';
		orbitField(section, 'center-label').textContent = 'Barycenter';
		orbitField(section, 'companion').textContent = formatBody(companion);
		const share = body.mass.as(T.units.Mass.kg) / host.mass.as(T.units.Mass.kg);
		orbitField(section, 'mass-share').textContent = `${(100 * share).toFixed(1)}%`;
		orbitField(section, 'axis-label').textContent = 'Barycentric semi-major axis';
		orbitField(section, 'periapsis-label').textContent = 'Periapsis from barycenter';
		orbitField(section, 'apoapsis-label').textContent = 'Apoapsis from barycenter';
	} else {
		orbitField(section, 'companion-row').remove();
		orbitField(section, 'mass-share-row').remove();
		if (host instanceof T.Binary) orbitField(section, 'center-label').textContent = 'Orbited pair';
		else if (isMoon(body)) orbitField(section, 'center-label').textContent = 'Orbited body';
	}

	renderMeasurements(section, axis, body.orbit.e, period);
	const speed = 2 * Math.PI * axis.as(T.units.Dist.km) / period.as(T.units.Time.s);
	orbitField(section, 'speed').textContent = `${speed.toFixed(2)} km/s`;
	orbitField(section, 'inclination').textContent = formatAngle(body.orbit.i);
	orbitField(section, 'retrograde').textContent = body instanceof T.Planet && body.genData?.retrograde ? 'Yes' : 'No';
	orbitField(section, 'arg-of-periapsis').textContent = formatAngle(body.orbit.w);
	orbitField(section, 'long-asc-node').textContent = formatAngle(body.orbit.Omega);
	return section;
}

export function generateMutualOrbitSection(binary) {
	const section = cloneOrbitSection();
	const component = binary.primary;
	section.querySelector('summary').textContent = 'Mutual orbit';
	orbitField(section, 'identity').remove();
	orbitField(section, 'orientation').remove();
	orbitField(section, 'speed-row').remove();
	orbitField(section, 'axis-label').textContent = 'Relative semi-major axis';
	orbitField(section, 'periapsis-label').textContent = 'Closest separation';
	orbitField(section, 'apoapsis-label').textContent = 'Farthest separation';
	renderMeasurements(section, component.sma, component.orbit.e, getOrbitalPeriod(component));
	return section;
}
