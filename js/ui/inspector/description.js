import * as T from "../../data/types.js";
import { getPlanetTemperatureCategory } from "../../generators/planet-gen.js";
import { getEyeballOcean, getOceanSurfaceCoverage } from "../../generators/terrestrial/ocean.js";
import { isMoon } from "./body-role.js";

const planetLabels = new Map([
	[T.planetTypes.Terrestrial, 'terrestrial planet'],
	[T.planetTypes.MiniNeptune, 'mini-Neptune'],
	[T.planetTypes.GasDwarf, 'gas dwarf'],
	[T.planetTypes.IceGiant, 'ice giant'],
	[T.planetTypes.GasGiant, 'gas giant'],
	[T.planetTypes.BrownDwarf, 'brown dwarf']
]);

const surfaceLiquids = new Map([
	['Water', 'liquid water'],
	['Methane', 'liquid methane'],
	['Ammonia water', 'a liquid mixture of ammonia and water'],
	['Lava', 'molten rock']
]);

const lifeStages = [
	'',
	'abiogenesis',
	'microbial life',
	'multicellular life',
	'complex life',
	'a civilization'
];

const lifeOrigins = new Map([
	[T.lifeHabitats.SubglacialOcean, 'an ocean beneath the ice'],
	[T.lifeHabitats.WarmSideWater, 'liquid water on the warmer side'],
	[T.lifeHabitats.SurfaceWater, 'surface water'],
	[T.lifeHabitats.SurfaceAmmoniaWater, 'a surface ocean of ammonia and water'],
	[T.lifeHabitats.SurfaceMethane, 'a surface methane ocean']
]);

function describeOrbit(body) {
	const host = body.parentBody;
	if (host instanceof T.Binary) {
		if (host.primary === body || host.secondary === body) {
			const companion = host.primary === body ? host.secondary : host.primary;
			return companion?.name ? ` in a binary with ${companion.name}` : ' in a binary';
		}
		if (host.primary?.name && host.secondary?.name)
			return ` orbiting both ${host.primary.name} and ${host.secondary.name}`;
		return ' orbiting a binary';
	}
	if (!host?.name) return '';
	return body.isTidallyLocked ? ` tidally locked to ${host.name}` : ` orbiting ${host.name}`;
}

function orbitingWorlds(body) {
	return (body.bodies ?? [])
		.flatMap(child => child instanceof T.BinaryPlanet ? [child.primary, child.secondary] : [child])
		.filter(child => child instanceof T.Planet);
}

function getLifeStage(planet) {
	if (planet.type === T.planetTypes.Terrestrial && Number.isInteger(planet.life))
		return lifeStages[planet.life];
}

export function getLifeOrigin(planet) {
	if (getLifeStage(planet)) return lifeOrigins.get(planet.lifeOriginHabitat);
}

function describeLife(planet, worldLabel = '') {
	const stage = getLifeStage(planet);
	if (!stage) return '';
	const location = worldLabel ? ` on ${worldLabel} ${planet.name}` : '';
	const statement = `The model predicts ${stage}${location}`;
	const origin = getLifeOrigin(planet);
	if (!origin) return `${statement}.`;
	if (planet.life === 1) return `${statement} in ${origin}.`;
	if (planet.life === 2) return `The model predicts that microbial life${location} first arose in ${origin}.`;
	return `${statement}. Life first arose in ${origin}.`;
}

function highlightLivingWorld(worlds, worldLabel) {
	let highlight;
	for (const world of worlds) {
		if (!world.name || world.life < 2 || !getLifeStage(world)) continue;
		if (!highlight || world.life > highlight.life) highlight = world;
	}
	return highlight ? describeLife(highlight, worldLabel) : '';
}

function describeSurface(planet, eyeball) {
	const { liquid, ice } = getOceanSurfaceCoverage(planet, eyeball);
	if (eyeball?.lavaClimate) return 'Molten rock pools on its hottest side.';
	const localLiquid = surfaceLiquids.get(eyeball?.liquidName);
	if (eyeball && liquid > 0 && localLiquid) {
		return ice > 0
			? `Its warmer regions have ${localLiquid}, while ice persists in colder areas.`
			: `Parts of its surface have ${localLiquid}.`;
	}
	if (eyeball?.canVaporize) return 'Surface volatiles evaporate in its hottest regions.';

	if (planet.ocean === 'Water (frozen)') {
		if (ice === 1) return 'Water ice covers its entire surface.';
		if (ice >= 0.95) return 'Water ice covers nearly the entire surface.';
		return ice > 0 ? 'Water ice covers part of its surface.' : '';
	}
	if (planet.ocean === 'Water' && liquid >= 0.05)
		return `An ocean of liquid water covers about ${Math.round(liquid * 100)}% of its surface.`;
	const surfaceLiquid = surfaceLiquids.get(planet.ocean);
	return liquid > 0 && surfaceLiquid ? `Its surface has ${surfaceLiquid}.` : '';
}

function describeSatellites(planet, moons) {
	const ringed = planet.rings?.length > 0;
	if (!ringed && moons === 0) return '';
	const satellites = moons === 1 ? 'one moon' : `${moons} moons`;
	if (ringed && moons > 0) return `It has rings and ${satellites}.`;
	return ringed ? 'It has rings.' : `It has ${satellites}.`;
}

function describeAtmosphere(planet) {
	const pressure = planet.atmosphere?.pressure?.as?.(T.units.Press.atm);
	if (!(pressure > 0 && Number.isFinite(pressure))) return '';
	const majorGas = Object.entries(planet.atmosphere.composition ?? {})
		.find(([, fraction]) => fraction > 0.5)?.[0];
	if (!majorGas) return '';
	return `Its atmosphere is mostly ${majorGas}, with a surface pressure of ${Number(pressure.toPrecision(2))} atm.`;
}

function describePlanet(planet) {
	const terrestrial = planet.type === T.planetTypes.Terrestrial;
	const moon = isMoon(planet);
	const core = planet.core?.composition;
	let label = moon ? 'moon' : planetLabels.get(planet.type) ?? 'planet';
	if (!moon && terrestrial && core && core.rock > core.ice && core.rock > core.iron)
		label = 'rocky planet';
	const kelvin = planet.temperature?.as?.(T.units.Temp.K);
	const kind = Number.isFinite(kelvin) && kelvin > 0
		? `${getPlanetTemperatureCategory(kelvin).label} ${label}`
		: label;
	const article = /^[aeiou]/i.test(kind) ? 'An' : 'A';
	const intro = `${article} ${kind}${describeOrbit(planet)}.`;

	const eyeball = terrestrial && typeof planet.ocean === 'string' ? getEyeballOcean(planet) : null;
	const moons = orbitingWorlds(planet);

	return [
		intro,
		terrestrial && describeSurface(planet, eyeball),
		describeLife(planet),
		terrestrial && describeAtmosphere(planet),
		describeSatellites(planet, moons.length),
		highlightLivingWorld(moons, 'its moon')
	].filter(Boolean).join(' ');
}

/** Builds a short description from the current body data, independent of the scene and DOM. */
export default function describeBody(body) {
	if (body instanceof T.Planet) return describePlanet(body);

	if (body instanceof T.Star) {
		const spectralClass = /^[OBAFGKM]\dV?$/i.test(body.type) ? `${body.type.replace(/V$/i, '')}V` : '';
		const label = spectralClass ? `${spectralClass} main-sequence star` : 'star';
		const article = /^[AFMO]/i.test(spectralClass) ? 'An' : 'A';
		const planets = orbitingWorlds(body).length;
		const companions = planets === 1 ? ' One planet orbits it.' : planets > 1 ? ` ${planets} planets orbit it.` : '';
		return `${article} ${label}${describeOrbit(body)}.${companions}`;
	}

	if (body instanceof T.Binary) {
		const stellar = body instanceof T.BinaryStar;
		const label = stellar ? 'binary star system' : 'binary planet system';
		const pair = body.primary?.name && body.secondary?.name ? ` made up of ${body.primary.name} and ${body.secondary.name}` : '';
		const worlds = orbitingWorlds(body);
		const noun = stellar ? 'planet' : 'moon';
		let shared = '';
		if (worlds.length === 1) {
			const name = worlds[0].name ? `, ${worlds[0].name},` : '';
			shared = `One ${noun}${name} orbits the pair.`;
		} else if (worlds.length > 1) {
			shared = `${worlds.length} ${noun}s orbit the pair.`;
		}
		return [
			`A ${label}${pair}.`,
			shared,
			highlightLivingWorld(worlds, stellar ? 'the circumbinary planet' : 'the circumbinary moon')
		].filter(Boolean).join(' ');
	}

	return '';
}
