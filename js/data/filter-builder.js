import * as T from './types.js';
import { getBinaryCompanion, isMoon } from './body-role.js';
import consts from './consts.js';
import { getOrbitalPeriod, getOrbitalSemiMajorAxis } from './orbit-measurements.js';
import { radToDeg } from '../utils/utils.js';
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

export const parentBodyTypes = new Map([
	['planet', 'Planet'],
	['planetPair', 'Planet pair'],
]);

export const moonCountOperators = new Map([
	['gte', 'At least'],
	['eq', 'Exactly'],
	['lte', 'At most'],
]);
export const defaultMoonCount = Object.freeze({ operator: 'gte', value: 1 });

export function canFilterParent(target) {
	return target === 'moon' || target === 'world';
}

export function canFilterCompanion(target) {
	return target === 'binaryComponent' || target === 'world';
}

const comparisons = new Map([
	['eq', { label: 'Is', test: (actual, value) => actual === value }],
	['neq', { label: 'Is not', test: (actual, value) => actual !== value }],
	['gte', { label: '≥', test: (actual, value) => actual >= value }],
	['lte', { label: '≤', test: (actual, value) => actual <= value }],
	['between', { label: 'Between', test: (actual, value, max) => actual >= value && actual <= max }],
]);
const numericOperators = ['gte', 'lte', 'between'];
const yesNo = [[true, 'Yes'], [false, 'No']];
const pressureUnits = [T.units.Press.bar, T.units.Press.atm, T.units.Press.Pa];
const periodUnits = [T.units.Time.d, T.units.Time.h, T.units.Time.y, T.units.Time.s];
const gasChoices = Object.keys(consts.PHY_MOLAR_MASSES)
	.filter(gas => gas !== 'SiO2' && gas !== 'NaK') // Used for giant planet visuals.
	.map(gas => [gas, gas]);

function readSurfaceCoverage(body, phase) {
	if (body.type !== T.planetTypes.Terrestrial || typeof body.ocean !== 'string') return undefined;
	return 100 * getOceanSurfaceCoverage(body, getEyeballOcean(body))[phase];
}

function readMagnetopauseKm(body) {
	return body.magneticField > 0 ? body.magnetosphereRadius?.as(T.units.Dist.km) : undefined;
}

function readGasFraction(body, gas) {
	const atmosphere = body.atmosphere;
	if (body.type !== T.planetTypes.Terrestrial || !(atmosphere?.pressure?.value > 0) || !atmosphere.composition)
		return undefined;
	return atmosphere.composition[gas] ?? 0;
}

function readCompanionMassRatio(body) {
	const companion = getBinaryCompanion(body);
	if (!(companion instanceof T.Planet)) return undefined;
	const mass = body.mass.as(T.units.Mass.kg);
	const otherMass = companion.mass.as(T.units.Mass.kg);
	return 100 * Math.min(mass, otherMass) / Math.max(mass, otherMass);
}

const fields = [
	{
		id: 'type', label: 'Planet type', planetary: true, operators: ['eq', 'neq'],
		choices: Object.values(T.planetTypes).map(type => [type, type]),
		read: body => body.type,
	},
	{
		id: 'mass', label: 'Mass', planetPair: true, operators: numericOperators,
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
		units: pressureUnits,
		read: (body, unit) => body.type === T.planetTypes.Terrestrial ? body.atmosphere?.pressure?.as(unit) : undefined,
	},
	{
		id: 'gasFraction', label: 'Atmospheric gas (mol %)', planetary: true, operators: numericOperators,
		gasChoices,
		read: (body, unit, gas) => {
			const fraction = readGasFraction(body, gas);
			return fraction === undefined ? undefined : 100 * fraction;
		},
	},
	{
		id: 'gasPartialPressure', label: 'Gas partial pressure', planetary: true, operators: numericOperators,
		gasChoices, units: pressureUnits,
		read: (body, unit, gas) => {
			const fraction = readGasFraction(body, gas);
			return fraction === undefined ? undefined : body.atmosphere.pressure.as(unit) * fraction;
		},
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
		id: 'eccentricity', label: 'Orbital eccentricity', planetPair: true, operators: numericOperators,
		read: body => body.parentBody ? body.orbit.e : undefined,
	},
	{
		id: 'orbitalPeriod', label: 'Orbital period', planetPair: true, operators: numericOperators,
		units: periodUnits,
		read: (body, unit) => body.parentBody ? getOrbitalPeriod(body).as(unit) : undefined,
	},
	{
		id: 'semiMajorAxis', label: 'Orbital semi-major axis', planetPair: true, operators: numericOperators,
		units: [T.units.Dist.AU, T.units.Dist.km],
		read: (body, unit) => body.parentBody ? getOrbitalSemiMajorAxis(body).as(unit) : undefined,
	},
	{
		id: 'inclination', label: 'Orbital inclination (°)', planetPair: true, operators: numericOperators,
		read: body => body.parentBody ? radToDeg(body.orbit.i) : undefined,
	},
	{
		id: 'retrograde', label: 'Retrograde orbit', planetary: true, operators: ['eq'],
		choices: yesNo,
		read: body => Boolean(body.genData?.retrograde),
	},
	{
		id: 'rotationPeriod', label: 'Rotation period', operators: numericOperators,
		units: periodUnits,
		read: (body, unit) => Math.abs(body.rotationPeriod.as(unit)),
	},
	{
		id: 'synodicDay', label: 'Solar day', planetary: true, operators: numericOperators,
		units: periodUnits,
		read: (body, unit) => body.synodicDay?.as(unit),
	},
	{
		id: 'axialTilt', label: 'Axial tilt (°)', operators: numericOperators,
		read: body => radToDeg(body.axialTilt ?? (body.rotationPeriod.value < 0 ? Math.PI : 0)),
	},
	{
		id: 'retrogradeRotation', label: 'Retrograde rotation', planetary: true, operators: ['eq'],
		choices: yesNo,
		read: body => body.rotationPeriod.value < 0,
	},
	{
		id: 'tidallyLocked', label: 'Tidally locked', planetary: true, operators: ['eq'],
		choices: yesNo,
		read: body => Boolean(body.isTidallyLocked),
	},
	{
		id: 'companionMassRatio', label: 'Binary mass ratio (%)', binaryComponent: true, operators: numericOperators,
		read: readCompanionMassRatio,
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
	const available = fields.filter(field => {
		if (target === 'planetPair') return field.planetPair;
		if (field.binaryComponent) return canFilterCompanion(target);
		return target === 'star' ? !field.planetary : !field.stellar;
	});
	return new Map(available.map(field => [field.id, field]));
}

export function getBuilderOperators(field) {
	return field.operators.map(operator => [operator, comparisons.get(operator).label]);
}

function compileConditions(target, conditions, label) {
	const availableFields = getBuilderFields(target);

	function compileCondition(condition, row) {
		const { field, operator, value, max, unit, gas } = condition ?? {};
		const property = availableFields.get(field);
		if (!property?.operators.includes(operator))
			throw new Error(`${row} needs a supported field and comparison.`);
		if (property.gasChoices && !property.gasChoices.some(([choice]) => choice === gas))
			throw new Error(`${row} needs a supported gas.`);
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
			const actual = property.read(body, unit, gas);
			return actual !== undefined && test(actual, value, max);
		};
	}

	const checks = conditions.map((condition, index) => {
		const row = `${label} ${index + 1}`;
		if (condition?.anyOf === undefined) return compileCondition(condition, row);
		if (!Array.isArray(condition.anyOf) || condition.anyOf.length === 0)
			throw new Error(`${row} needs at least one alternative.`);

		const alternatives = condition.anyOf.map((alternative, index) =>
			compileCondition(alternative, `${row}, alternative ${index + 1}`));
		return body => alternatives.some(check => check(body));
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

function compileMoonFilter(conditions, count = defaultMoonCount) {
	const { operator, value } = count ?? {};
	if (!moonCountOperators.has(operator) || !Number.isSafeInteger(value) || value < 0)
		throw new Error('Choose a whole number of moons, zero or higher.');

	const matchesMoon = compileConditions('moon', conditions, 'Moon condition');
	const { test } = comparisons.get(operator);
	return body => {
		let matchingMoons = 0;
		for (const moon of body.bodies) {
			if (moon.parentBody === body && isMoon(moon) && matchesMoon(moon)) matchingMoons++;
		}
		return test(matchingMoons, value);
	};
}

function compileParentFilter(config) {
	const { type, conditions } = config ?? {};
	if (!parentBodyTypes.has(type) || !Array.isArray(conditions))
		throw new Error('Invalid parent body filter.');

	const ParentType = type === 'planet' ? T.Planet : T.BinaryPlanet;
	const matchesParent = compileConditions(type, conditions, 'Parent body condition');
	return body => isMoon(body) && body.parentBody instanceof ParentType && matchesParent(body.parentBody);
}

function compileCompanionFilter(conditions) {
	const matchesCompanion = compileConditions('binaryComponent', conditions, 'Binary companion condition');
	return body => {
		const companion = getBinaryCompanion(body);
		return companion instanceof T.Planet && matchesCompanion(companion);
	};
}

export function compileBuilderFilter(config) {
	if (config?.version !== builderFilterVersion)
		throw new Error('Unsupported filter version.');
	const { enabled, target, systemType, attempts, conditions, moonConditions, moonCount,
		hostStar, parentBody, companionConditions } = config;
	const bodyType = builderTargets.get(target);
	if (typeof enabled !== 'boolean' || !bodyType || !Array.isArray(conditions))
		throw new Error('Invalid filter settings.');
	if (systemType !== '' && !Object.values(T.systemTypes).includes(systemType))
		throw new Error('Choose a system type.');
	if (!Number.isInteger(attempts) || attempts < minBuilderAttempts || attempts > maxBuilderAttempts)
		throw new Error(`Choose an attempt limit from ${minBuilderAttempts} to ${maxBuilderAttempts}.`);

	const matchesConditions = compileConditions(target, conditions, 'Condition');
	let matchesMoons;
	if (moonConditions !== undefined || moonCount !== undefined) {
		if (!bodyType.canHaveMoons || !Array.isArray(moonConditions))
			throw new Error('Invalid moon filter for the selected body type.');
		matchesMoons = compileMoonFilter(moonConditions, moonCount);
	}
	if (hostStar !== undefined && target === 'star')
		throw new Error('Host star conditions apply to planetary bodies.');
	const matchesHost = hostStar === undefined ? null : compileHostStarFilter(hostStar);
	if (parentBody !== undefined && !canFilterParent(target))
		throw new Error('Parent body conditions apply to orbiting moons.');
	const matchesParent = parentBody === undefined ? null : compileParentFilter(parentBody);
	if (companionConditions !== undefined && (!canFilterCompanion(target) || !Array.isArray(companionConditions)))
		throw new Error('Invalid binary companion filter for the selected body type.');
	const matchesCompanion = companionConditions === undefined ? null : compileCompanionFilter(companionConditions);

	function findBody(body) {
		if (bodyType.matches(body) && matchesConditions(body) &&
			(!matchesHost || matchesHost(body)) &&
			(!matchesParent || matchesParent(body)) &&
			(!matchesCompanion || matchesCompanion(body)) &&
			(!matchesMoons || matchesMoons(body)))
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
