import * as T from './types.js';
import { getBinaryCompanion, isMoon } from './body-role.js';
import { getStellarOrbiter } from '../generators/giants/thermal.js';
import { stellarSpectralClasses } from '../generators/star-gen.js';
import { getEyeballOcean, getOceanSubstance, getOceanSurfaceCoverage, oceanSubstances } from '../generators/terrestrial/ocean.js';

export const builderFilterVersion = 1;
export const minBuilderAttempts = 100;
export const defaultBuilderAttempts = 1000;
export const maxBuilderAttempts = 100000;

export const builderTargets = new Map([
	['planet', { label: 'Planet', canHaveMoons: true, matches: body => body instanceof T.Planet &&
		(body.parentBody instanceof T.Star || body.parentBody instanceof T.BinaryStar) }],
	['moon', { label: 'Moon', matches: isMoon }],
	['binaryComponent', { label: 'Binary planet component', canHaveMoons: true, matches: body =>
		body instanceof T.Planet && getBinaryCompanion(body) !== null }],
	['world', { label: 'Any planetary body', canHaveMoons: true, matches: body => body instanceof T.Planet }],
	['star', { label: 'Star', matches: body => body instanceof T.Star }],
]);

export const hostOrbitTypes = new Map([
	['any', 'Any'],
	['single', 'Around one star'],
	['binary', 'Around a stellar pair'],
]);

const comparisons = new Map([
	['eq', { label: 'Is', test: (actual, value) => actual === value }],
	['neq', { label: 'Is not', test: (actual, value) => actual !== value }],
	['gte', { label: '≥', test: (actual, value) => actual >= value }],
	['lte', { label: '≤', test: (actual, value) => actual <= value }],
	['between', { label: 'Between', test: (actual, value, max) => actual >= value && actual <= max }],
]);
const numericOperators = ['gte', 'lte', 'between'];
const yesNo = [[true, 'Yes'], [false, 'No']];

function readSurfaceCoverage(body, phase) {
	if (body.type !== T.planetTypes.Terrestrial || typeof body.ocean !== 'string') return undefined;
	return 100 * getOceanSurfaceCoverage(body, getEyeballOcean(body))[phase];
}

function readMagnetopauseKm(body) {
	return body.magneticField > 0 ? body.magnetosphereRadius?.as(T.units.Dist.km) : undefined;
}

const fields = [
	{
		id: 'type', label: 'Planet type', planetary: true, operators: ['eq', 'neq'],
		choices: Object.values(T.planetTypes).map(type => [type, type]),
		read: body => body.type,
	},
	{
		id: 'mass', label: 'Mass', operators: numericOperators,
		units: [T.units.Mass.M_Earth, T.units.Mass.M_Jupiter, T.units.Mass.M_Moon, T.units.Mass.M_Sun, T.units.Mass.kg],
		starUnit: T.units.Mass.M_Sun,
		read: (body, unit) => body.mass.as(unit),
	},
	{
		id: 'radius', label: 'Radius', operators: numericOperators,
		units: [T.units.Dist.R_Earth, T.units.Dist.R_Jupiter, T.units.Dist.R_Moon, T.units.Dist.R_Sun, T.units.Dist.km],
		starUnit: T.units.Dist.R_Sun,
		read: (body, unit) => body.radius.as(unit),
	},
	{
		id: 'temperature', label: 'Temperature', operators: numericOperators,
		units: [T.units.Temp.C, T.units.Temp.K],
		starUnit: T.units.Temp.K,
		read: (body, unit) => body.temperature.as(unit),
	},
	{
		id: 'spectralClass', label: 'Spectral class', stellar: true, operators: ['eq', 'neq'],
		choices: stellarSpectralClasses.map(type => [type, type]),
		read: body => body.type?.[0],
	},
	{
		id: 'stellarAge', label: 'Age', stellar: true, operators: numericOperators,
		units: [T.units.Time.Gy, T.units.Time.My],
		read: (body, unit) => body.age?.as(unit),
	},
	{
		id: 'luminosity', label: 'Luminosity (L☉)', stellar: true, operators: numericOperators,
		read: body => body.luminosity,
	},
	{
		id: 'metallicity', label: 'Metallicity [Fe/H]', stellar: true, operators: numericOperators,
		read: body => body.metallicity,
	},
	{
		id: 'surfacePressure', label: 'Surface pressure (terrestrial)', planetary: true, operators: numericOperators,
		units: [T.units.Press.bar, T.units.Press.atm, T.units.Press.Pa],
		read: (body, unit) => body.type === T.planetTypes.Terrestrial ? body.atmosphere?.pressure?.as(unit) : undefined,
	},
	{
		id: 'surfaceGravity', label: 'Surface gravity', planetary: true, operators: numericOperators,
		units: [T.units.Acc.g, T.units.Acc.m_s2],
		read: (body, unit) => body.g?.as(unit),
	},
	{
		id: 'oceanSubstance', label: 'Ocean substance', planetary: true, operators: ['eq'],
		choices: oceanSubstances.map(substance => [substance, substance]),
		read: body => body.type === T.planetTypes.Terrestrial ? getOceanSubstance(body, getEyeballOcean(body)) : undefined,
	},
	{
		id: 'liquidCoverage', label: 'Liquid coverage (%)', planetary: true, operators: numericOperators,
		read: body => readSurfaceCoverage(body, 'liquid'),
	},
	{
		id: 'iceCoverage', label: 'Ice coverage (%)', planetary: true, operators: numericOperators,
		read: body => readSurfaceCoverage(body, 'ice'),
	},
	{
		id: 'hasMagneticField', label: 'Has magnetic field', planetary: true, operators: ['eq'],
		choices: yesNo,
		read: body => Number.isFinite(body.magneticField) ? body.magneticField > 0 : undefined,
	},
	{
		id: 'magneticFluxDensity', label: 'Magnetic flux density (μT)', planetary: true, operators: numericOperators,
		read: body => Number.isFinite(body.magneticField) ? body.magneticField * 1e6 : undefined,
	},
	{
		id: 'magnetopauseKm', label: 'Magnetopause radius (km)', planetary: true, operators: numericOperators,
		read: readMagnetopauseKm,
	},
	{
		id: 'magnetopauseRadii', label: 'Magnetopause (body radii)', planetary: true, operators: numericOperators,
		read: body => {
			const radius = readMagnetopauseKm(body);
			return radius === undefined ? undefined : radius / body.radius.as(T.units.Dist.km);
		},
	},
	{
		id: 'eccentricity', label: 'Orbital eccentricity', operators: numericOperators,
		read: body => body.parentBody ? body.orbit.e : undefined,
	},
	{
		id: 'retrograde', label: 'Retrograde orbit', planetary: true, operators: ['eq'],
		choices: yesNo,
		read: body => Boolean(body.genData?.retrograde),
	},
	{
		id: 'rings', label: 'Has rings', planetary: true, operators: ['eq'],
		choices: yesNo,
		read: body => body.rings.length > 0,
	},
	{
		id: 'life', label: 'Life stage', planetary: true, operators: ['eq', 'gte', 'lte'],
		choices: ['No life', 'Abiogenesis', 'Microbial life', 'Multicellular life', 'Complex life', 'Civilization']
			.map((label, stage) => [stage, label]),
		read: body => body.life,
	},
];

export function getBuilderFields(target) {
	return new Map(fields.filter(field => target === 'star' ? !field.planetary : !field.stellar)
		.map(field => [field.id, field]));
}

export function getBuilderOperators(field) {
	return field.operators.map(operator => [operator, comparisons.get(operator).label]);
}

function compileConditions(target, conditions, label) {
	const availableFields = getBuilderFields(target);
	const checks = conditions.map((condition, index) => {
		const { field, operator, value, max, unit } = condition ?? {};
		const property = availableFields.get(field);
		const row = `${label} ${index + 1}`;
		if (!property?.operators.includes(operator))
			throw new Error(`${row} needs a supported field and comparison.`);
		if (property.choices) {
			if (!property.choices.some(([choice]) => choice === value))
				throw new Error(`${row} needs a value.`);
		} else {
			if (property.units && !property.units.includes(unit))
				throw new Error(`${row} needs a supported unit.`);
			if (!property.units && unit !== undefined)
				throw new Error(`${row} takes a number without a unit.`);
			if (!Number.isFinite(value))
				throw new Error(`${row} needs a number.`);
			if (operator === 'between' && (!Number.isFinite(max) || max < value))
				throw new Error(`${row} needs a maximum at least as large as its minimum.`);
		}

		const { test } = comparisons.get(operator);
		return body => {
			const actual = property.read(body, unit);
			return actual !== undefined && test(actual, value, max);
		};
	});
	return body => checks.every(check => check(body));
}

function compileHostStarFilter(config) {
	const { orbit, conditions } = config ?? {};
	if (!hostOrbitTypes.has(orbit) || !Array.isArray(conditions))
		throw new Error('Invalid host star filter.');

	const matchesStar = compileConditions('star', conditions, 'Host star condition');
	return body => {
		const host = getStellarOrbiter(body).parentBody;
		if (host instanceof T.BinaryStar)
			return orbit !== 'single' && (matchesStar(host.primary) || matchesStar(host.secondary));
		return orbit !== 'binary' && host instanceof T.Star && matchesStar(host);
	};
}

export function compileBuilderFilter(config) {
	if (config?.version !== builderFilterVersion)
		throw new Error('Unsupported filter version.');
	const { enabled, target, systemType, attempts, conditions, moonConditions, hostStar } = config;
	const bodyType = builderTargets.get(target);
	if (typeof enabled !== 'boolean' || !bodyType || !Array.isArray(conditions))
		throw new Error('Invalid filter settings.');
	if (systemType !== '' && !Object.values(T.systemTypes).includes(systemType))
		throw new Error('Choose a system type.');
	if (!Number.isInteger(attempts) || attempts < minBuilderAttempts || attempts > maxBuilderAttempts)
		throw new Error(`Choose an attempt limit from ${minBuilderAttempts} to ${maxBuilderAttempts}.`);

	const matchesConditions = compileConditions(target, conditions, 'Condition');
	let matchesMoon;
	if (moonConditions !== undefined) {
		if (!bodyType.canHaveMoons || !Array.isArray(moonConditions))
			throw new Error('Invalid moon filter for the selected body type.');
		matchesMoon = compileConditions('moon', moonConditions, 'Moon condition');
	}
	if (hostStar !== undefined && target === 'star')
		throw new Error('Host star conditions apply to planetary bodies.');
	const matchesHost = hostStar === undefined ? null : compileHostStarFilter(hostStar);

	function findBody(body) {
		if (bodyType.matches(body) && matchesConditions(body) &&
			(!matchesHost || matchesHost(body)) &&
			(!matchesMoon || body.bodies.some(moon => moon.parentBody === body && isMoon(moon) && matchesMoon(moon))))
			return body;
		if (body instanceof T.Binary) {
			const match = findBody(body.primary) ?? findBody(body.secondary);
			if (match) return match;
		}
		return findAmong(body.bodies);
	}

	function findAmong(bodies) {
		for (const body of bodies) {
			const match = findBody(body);
			if (match) return match;
		}
		return null;
	}

	return {
		attempts,
		matchSystem: system => systemType && system.type !== systemType ? null : findAmong(system.bodies),
	};
}
