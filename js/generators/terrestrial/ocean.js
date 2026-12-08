import prng from "../../utils/prng.js";
import * as utils from "../../utils/utils.js";
import * as T from "../../data/types.js";
import consts from "../../data/consts.js";

import * as atmosphere from "./atmosphere.js";
import { getOrbitalTemperatureModel, getStellarSynodicDay } from "../surface-temperature.js";

const WATER_TRIPLE_TEMPERATURE = 273.16;
const WATER_CRITICAL_TEMPERATURE = 647.096;
const WATER_MOLAR_MASS = consts.PHY_MOLAR_MASSES.H2O;
export const WATER_ICE_COLOR = '#d7f0ffbf';
const METHANE_TRIPLE_TEMPERATURE = 90.6941;
const METHANE_TRIPLE_PRESSURE = 11696;
const METHANE_CRITICAL_TEMPERATURE = 190.564;
const METHANE_CRITICAL_PRESSURE = 4599200;
const METHANE_ICE_COLOR = '#eadcc6';
// Representative onset of silicate melting and transition to mobile magma.
const LAVA_SOLIDUS = 1500;
const LAVA_FLOW_TEMPERATURE = 1670;
// The renderer centers the effect on the star, so allow only a small thermal lag.
const MAX_EYEBALL_PHASE_LAG = 20 * Math.PI / 180;
const ORBIT_AVERAGE_STEPS = 32;

// The Earth's ocean covers 71% of its surface at a mass fraction of 0.00022.
const FULL_OCEAN_MASS_FRACTION = 0.00067;
const OCEANS = {
	water: { name: 'Water', color: '#0b4187', albedo: 0.06, density: 1025, bulk: 2.2e9 },
	ammonia: { name: 'Ammonia water', color: '#1397c7', albedo: 0.05, density: 890, bulk: 11e9 },
	methane: { name: 'Methane', color: '#954804', albedo: 0.02, density: 423, bulk: 1.3e8 },
	lava: { name: 'Lava', color: '#ff4400', albedo: 0.04, density: 2200, bulk: 3e9 },
};
export const oceanSubstances = Object.freeze(Object.values(OCEANS).map(substance => substance.name));

export function getOceanSubstance(planet, eyeball) {
	return eyeball?.liquidName ?? planet.ocean?.replace(/ \(frozen\)$/, '');
}

function getSurfaceWaterMass(planet, vaporMass) {
	const ice = planet.core.composition.ice;
	const allocation = 0.99 * Math.min(1, planet.genData.sma_norm ** 2);
	const waterBudget = planet.mass.as(T.units.Mass.kg) * ice * allocation;
	// Preset atmospheric water already uses part of the available inventory.
	return Math.max(0, waterBudget - vaporMass);
}

export function initializeSurfaceWater(planet) {
	const gasMasses = atmosphere.getGasMasses(planet.atmosphere.composition, planet.atmosphere.mass.as(T.units.Mass.kg));
	// The condensed reservoir is stored in kg, separately from atmospheric losses.
	planet.surfaceWaterMass = getSurfaceWaterMass(planet, gasMasses.H2O ?? 0);
}

export function createOceanModel(planet, gasMasses, surfaceWaterMass, pressurePerMass) {
	const partitionWater = createWaterPartition(planet, gasMasses, surfaceWaterMass, pressurePerMass);
	const geometry = getOceanGeometry(planet);
	return temperature => {
		const water = partitionWater(temperature);
		const pressure = water.atmosphere.pressure.as(T.units.Press.Pa);
		const ocean = calculateOcean(planet, geometry, temperature, pressure, water.surfaceWaterMass / geometry.mass);
		return { ...ocean, ...water };
	};
}

function getOceanGeometry(planet) {
	return {
		mass: planet.mass.as(T.units.Mass.kg),
		area: 4 * Math.PI * planet.radius.as(T.units.Dist.m) ** 2,
		gravity: planet.g.as(T.units.Acc.m_s2),
		mountainHeight: planet.mountainHeight?.as(T.units.Dist.m) ?? Infinity,
	};
}

export function createWaterPartition(
	planet,
	gasMasses = atmosphere.getGasMasses(planet.atmosphere.composition, planet.atmosphere.mass.as(T.units.Mass.kg)),
	surfaceWaterMass = planet.surfaceWaterMass,
	pressurePerMass = atmosphere.getPressurePerMass(planet),
) {
	const { H2O: initialVaporMass = 0, ...dryGasMasses } = gasMasses;
	const waterBudget = (surfaceWaterMass ?? getSurfaceWaterMass(planet, initialVaporMass)) + initialVaporMass;
	let dryMass = 0;
	let dryGasEquivalent = 0;
	for (const [gas, mass] of Object.entries(dryGasMasses)) {
		dryMass += mass;
		dryGasEquivalent += mass * WATER_MOLAR_MASS / atmosphere.getMolarMass(gas);
	}

	return temperature => {
		const vaporMass = getWaterVaporMass(temperature, waterBudget, dryMass, dryGasEquivalent, pressurePerMass);
		const equilibratedMasses = { ...dryGasMasses, H2O: vaporMass };
		return {
			gasMasses: equilibratedMasses,
			atmosphere: atmosphere.getAtmosphereFromGasMasses(equilibratedMasses, pressurePerMass),
			surfaceWaterMass: waterBudget - vaporMass,
		};
	};
}

function getWaterVaporMass(temperature, waterBudget, dryMass, dryGasEquivalent, pressurePerMass) {
	if (waterBudget === 0 || temperature < 50) return 0;
	if (temperature >= WATER_CRITICAL_TEMPERATURE) return waterBudget;

	const saturationMass = getWaterSaturationPressure(temperature) / pressurePerMass;
	if (dryMass === 0) return Math.min(waterBudget, saturationMass);

	// p_H2O = (g/A) * (dryMass + m) * m / (dryGasEquivalent + m).
	// Solve for m with p_H2O at saturation, using the stable form of the positive root.
	const linear = dryMass - saturationMass;
	const constant = saturationMass * dryGasEquivalent;
	const discriminant = Math.sqrt(linear ** 2 + 4 * constant);
	const vaporMass = linear >= 0
		? 2 * constant / (discriminant + linear)
		: (discriminant - linear) / 2;
	return Math.min(waterBudget, vaporMass);
}

export function getWaterSaturationPressure(temperature) {
	if (temperature < 50) return 0;
	if (temperature >= WATER_CRITICAL_TEMPERATURE) return Infinity;

	if (temperature < WATER_TRIPLE_TEMPERATURE) {
		// IAPWS R14-08(2011), equation (6), sublimation of ice Ih.
		// https://iapws.org/technical-guidance/release/MeltSub
		const theta = temperature / WATER_TRIPLE_TEMPERATURE;
		const exponent = (
			-21.2144006 * theta ** 0.00333333333
			+ 27.3203819 * theta ** 1.20666667
			- 6.10598130 * theta ** 1.70333333
		) / theta;
		return 611.657 * Math.exp(exponent);
	}

	// IAPWS SR1-86(1992), equation (1), saturation over liquid water.
	// https://iapws.org/technical-guidance/release/Supp-sat
	const tau = 1 - temperature / WATER_CRITICAL_TEMPERATURE;
	const exponent = (
		-7.85951783 * tau
		+ 1.84408259 * tau ** 1.5
		- 11.7866497 * tau ** 3
		+ 22.6807411 * tau ** 3.5
		- 15.9618719 * tau ** 4
		+ 1.80122502 * tau ** 7.5
	) * WATER_CRITICAL_TEMPERATURE / temperature;
	return 22064000 * Math.exp(exponent);
}

function getEyeballTemperatureModel(planet) {
	if (!(planet instanceof T.Planet) || planet.type !== T.planetTypes.Terrestrial) return null;
	const model = getOrbitalTemperatureModel(planet, getStellarSynodicDay(planet));
	return model && model.phaseLag <= MAX_EYEBALL_PHASE_LAG ? model : null;
}

function* sampleOrbit({ atDistance, eccentricity }) {
	if (eccentricity === 0) {
		yield { ...atDistance(1), distance: 1, weight: 1 };
		return;
	}
	// Distance is symmetric about periapsis. In eccentric anomaly, dt is proportional to r/a.
	for (let step = 0; step <= ORBIT_AVERAGE_STEPS; step++) {
		const anomaly = Math.PI * step / ORBIT_AVERAGE_STEPS;
		const distance = 1 - eccentricity * Math.cos(anomaly);
		const endpoint = step === 0 || step === ORBIT_AVERAGE_STEPS;
		yield { ...atDistance(distance), distance, weight: distance * (endpoint ? 0.5 : 1) };
	}
}

function hasLocalizedPhases(climate) {
	return Boolean(climate && (climate.lavaClimate || (climate.hasLiquid && climate.hasIce) ||
		(climate.vaporLine >= 0 && climate.vaporLine < 1)));
}

/** Gets a representative climate for the surface renderer and inspector. */
export function getEyeballOcean(planet) {
	const model = getEyeballTemperatureModel(planet);
	if (!model) return null;

	const climate = getOceanPhases(planet, model.atDistance(1));
	if (hasLocalizedPhases(climate)) return climate;
	if (model.eccentricity === 0) return null;

	// A seasonal eye can exist only on part of the orbit. Use the closest sampled
	// distance to the semimajor axis where the phases coexist.
	let nearestClimate = null;
	let nearestDistance = Infinity;
	for (const sample of sampleOrbit(model)) {
		const distance = Math.abs(sample.distance - 1);
		if (distance >= nearestDistance) continue;
		const seasonalClimate = getOceanPhases(planet, sample);
		if (!hasLocalizedPhases(seasonalClimate)) continue;
		nearestClimate = seasonalClimate;
		nearestDistance = distance;
	}
	return nearestClimate;
}

function getOceanPhases(planet, { cold, hot }) {
	if (!(cold > 0 && cold < hot && Number.isFinite(hot)))
		return null;

	// The dayside T^4 rises with the cosine of the angle from the substellar point.
	const coldFourth = cold ** 4;
	const hotFourth = hot ** 4;
	const phaseLine = temperature => getDaysideTemperatureLine(temperature, coldFourth, hotFourth);
	if ((planet.ocean === 'Dry' || planet.ocean === OCEANS.lava.name) && planet.core?.composition?.rock > 0
		&& cold < LAVA_SOLIDUS && hot > LAVA_FLOW_TEMPERATURE) {
		return {
			liquidName: OCEANS.lava.name,
			liquidColor: OCEANS.lava.color,
			terrainCover: 0,
			lavaClimate: {
				coldFourth, hotFourth,
				solidus: LAVA_SOLIDUS,
				flowTemperature: LAVA_FLOW_TEMPERATURE,
				oceanCover: (1 - phaseLine(LAVA_FLOW_TEMPERATURE)) / 2
			}
		};
	}

	const oceanName = getOceanSubstance(planet);
	if (oceanName !== OCEANS.water.name && oceanName !== OCEANS.ammonia.name && oceanName !== OCEANS.methane.name)
		return null;

	const pressure = planet.atmosphere?.pressure?.as?.(T.units.Press.Pa);
	if (!(pressure >= 0 && Number.isFinite(pressure)))
		return null;

	// A globally frozen planet can expose its modeled methane inventory where the dayside thaws.
	const frozenMethane = planet.ocean === `${OCEANS.water.name} (frozen)` && cold < METHANE_TRIPLE_TEMPERATURE
		&& hot > METHANE_TRIPLE_TEMPERATURE && hot < WATER_TRIPLE_TEMPERATURE
		&& planet.temperature?.as?.(T.units.Temp.K) < METHANE_TRIPLE_TEMPERATURE
		&& pressure > METHANE_TRIPLE_PRESSURE && getMethaneFraction(planet) > 0;
	const methane = oceanName === OCEANS.methane.name || frozenMethane;
	const ammoniaWater = oceanName === OCEANS.ammonia.name;
	const substance = methane ? OCEANS.methane : (ammoniaWater ? OCEANS.ammonia : OCEANS.water);
	// Only the water-based oceans depend on the water inventory recorded in recent saves.
	if (!methane && planet.surfaceWaterMass !== undefined && !(planet.surfaceWaterMass > 0))
		return null;

	const inferredOcean = frozenMethane ? getOceanProperties(getOceanGeometry(planet), substance, getMethaneFraction(planet)) : null;
	const cover = inferredOcean?.oceanCover ?? (planet.oceanCover + (ammoniaWater ? (planet.surfaceIceCover ?? 0) : 0));
	if (!(cover > 0 && cover <= 1))
		return null;

	const phaseLimits = methane ? getMethanePhaseLimits(pressure)
		: (ammoniaWater ? getAmmoniaWaterPhaseLimits(planet, pressure) : null);
	if (substance !== OCEANS.water && !phaseLimits)
		return null;

	const melt = phaseLimits?.melt ?? WATER_TRIPLE_TEMPERATURE;
	const canMelt = hot > melt && (phaseLimits ? melt < phaseLimits.boil : pressure > getWaterSaturationPressure(melt));
	const canVaporize = phaseLimits ? hot > phaseLimits.boil : pressure < getWaterSaturationPressure(hot);
	const hasIce = cold < melt && (phaseLimits ? cold < phaseLimits.boil : pressure >= getWaterSaturationPressure(cold));

	const meltLine = canMelt ? phaseLine(melt) : 2;
	const vaporLine = canVaporize ? phaseLine(phaseLimits?.boil ?? getWaterVaporizationTemperature(cold, hot, pressure)) : 2;
	const liquidEnd = Math.min(vaporLine, 1);
	const hasLiquid = meltLine < liquidEnd;

	// Set aside part of the ocean inventory for a basin centered on the warmest liquid zone.
	// A cap or ring with a cosine span of d covers d/2 of the sphere.
	const liquidCover = hasLiquid && (hasIce || canVaporize) ? (liquidEnd - Math.max(0, meltLine)) / 2 : 0;
	const basinCover = Math.min(liquidCover, 0.25 * cover * (1 - cover));
	const basinEdge = basinCover > 0 ? liquidEnd - 2 * basinCover : 2;
	return {
		meltLine, vaporLine, basinEdge, hasIce, hasLiquid, canVaporize,
		terrainCover: cover - basinCover,
		liquidName: substance.name,
		liquidColor: substance.color,
		iceColor: methane ? METHANE_ICE_COLOR : WATER_ICE_COLOR,
		waterIceCover: methane ? getMethaneWaterIceCover(planet, frozenMethane) : 0,
		inferredOcean
	};
}

function getDaysideTemperatureLine(temperature, coldFourth, hotFourth) {
	const fourth = temperature ** 4;
	return fourth <= coldFourth ? -1 : (fourth - coldFourth) / (hotFourth - coldFourth);
}

/** Estimates liquid and ice cover as fractions of the entire surface. */
export function getOceanSurfaceCoverage(planet, eyeball) {
	if (eyeball?.lavaClimate) {
		return { liquid: eyeball.lavaClimate.oceanCover, ice: 0 };
	}
	if (eyeball) {
		// In the cosine coordinate equal widths have equal area. A negative phase line
		// represents the whole sphere in the climate model, including its nightside.
		const melt = eyeball.meltLine < 0 ? -1 : Math.min(1, eyeball.meltLine);
		const vapor = eyeball.vaporLine < 0 ? -1 : Math.min(1, eyeball.vaporLine);
		const terrain = eyeball.terrainCover;
		const liquidBasin = (1 - terrain) * Math.max(0, vapor - Math.max(melt, eyeball.basinEdge)) / 2;
		const liquid = terrain * Math.max(0, vapor - melt) / 2 + liquidBasin;
		const frozenOcean = eyeball.hasIce ? terrain * (1 + Math.min(melt, vapor)) / 2 : 0;
		const exposedSurface = 1 - terrain * (1 + vapor) / 2 - liquidBasin;
		return { liquid, ice: frozenOcean + eyeball.waterIceCover * exposedSurface };
	}

	const cover = utils.clamp(planet.oceanCover ?? 0, 0, 1);
	const frozen = planet.ocean?.endsWith(' (frozen)');
	const liquid = frozen || planet.ocean === 'Dry' ? 0 : cover;
	const waterIce = planet.surfaceIceCover ?? 0;
	const ice = utils.clamp(frozen ? Math.max(cover, waterIce) : waterIce, 0, 1 - liquid);
	return { liquid, ice };
}

/**
 * Estimates time-averaged habitable areas as fractions of the whole sphere.
 * @param {T.Planet} planet
 */
export function getWaterEyeballHabitat(planet) {
	if (getOceanSubstance(planet) !== OCEANS.water.name) return null;
	const model = getEyeballTemperatureModel(planet);
	if (!model) return null;

	const samples = Array.from(sampleOrbit(model), sample => ({ ...sample, climate: getOceanPhases(planet, sample) }));
	const hasWaterEye = ({ climate }) => climate?.liquidName === OCEANS.water.name && hasLocalizedPhases(climate);
	if (!samples.some(hasWaterEye)) return null;

	const totalWeight = samples.reduce((sum, sample) => sum + sample.weight, 0);
	const pressure = planet.atmosphere.pressure.as(T.units.Press.Pa);
	const warmestNight = model.atDistance(1 - model.eccentricity).cold;
	const iceTemperature = warmestNight < WATER_TRIPLE_TEMPERATURE &&
		pressure >= getWaterSaturationPressure(warmestNight) ? warmestNight : null;

	function area(minimum = WATER_TRIPLE_TEMPERATURE, maximum = Infinity) {
		let water = 0;
		let land = 0;
		let light = 0;
		let waterTemperature = 0;
		for (const { cold, hot, weight, climate } of samples) {
			if (climate?.liquidName !== OCEANS.water.name || !climate.hasLiquid || maximum < cold) continue;

			const coldFourth = cold ** 4;
			const hotFourth = hot ** 4;
			const low = Math.max(climate.meltLine, getDaysideTemperatureLine(minimum, coldFourth, hotFourth));
			const upperLine = maximum === cold ? 0 : getDaysideTemperatureLine(maximum, coldFourth, hotFourth);
			const high = Math.min(1, climate.vaporLine, upperLine);
			if (!(high > low)) continue;

			// Equal intervals of cosine have equal area. Only the dayside receives light.
			const terrain = climate.terrainCover;
			const basinLow = Math.min(high, Math.max(low, climate.basinEdge));
			const span = (high - low) / 2;
			const wet = terrain * span + (1 - terrain) * (high - basinLow) / 2;
			if (wet <= 0) continue;
			const illuminated = (Math.max(0, high) ** 2 - terrain * Math.max(0, low) ** 2 -
				(1 - terrain) * Math.max(0, basinLow) ** 2) / 4;
			const temperature = (coldFourth + (hotFourth - coldFourth) * illuminated / wet) ** 0.25;
			water += weight * wet;
			land += weight * (span - wet);
			light += weight * illuminated;
			waterTemperature += weight * wet * temperature;
		}
		return {
			water: water / totalWeight,
			land: land / totalWeight,
			light: light / totalWeight,
			temperature: water > 0 ? waterTemperature / water : 0
		};
	}

	return { area, iceTemperature };
}

function getMethaneWaterIceCover(planet, frozenMethane) {
	if (frozenMethane) return planet.oceanCover ?? 0;
	if (planet.oceanCover < 1 && Number.isFinite(planet.surfaceIceCover)) {
		// The saved ice fraction describes the surface outside the ocean basins.
		return utils.clamp(planet.surfaceIceCover / (1 - planet.oceanCover), 0, 1);
	}
	if (!(planet.surfaceWaterMass > 0)) return 0;
	const geometry = getOceanGeometry(planet);
	return getOceanProperties(geometry, OCEANS.water, planet.surfaceWaterMass / geometry.mass, true).oceanCover;
}

function getWaterVaporizationTemperature(cold, hot, pressure) {
	if (getWaterSaturationPressure(cold) > pressure) return cold;
	let lower = cold;
	let upper = Math.min(hot, WATER_CRITICAL_TEMPERATURE);
	for (let i = 0; i < 24; i++) {
		const mid = (lower + upper) / 2;
		if (getWaterSaturationPressure(mid) > pressure) upper = mid;
		else lower = mid;
	}
	return (lower + upper) / 2;
}

function calculateOcean(planet, geometry, temperature, pressure, waterFraction) {
	const lavaFraction = planet.core.composition.rock * 0.001 * Math.max(0, (temperature - 1000) / 400);
	if (lavaFraction > 0)
		return getOceanProperties(geometry, OCEANS.lava, lavaFraction);
	if (temperature < WATER_TRIPLE_TEMPERATURE)
		return calculateColdOcean(planet, geometry, temperature, pressure, waterFraction);
	if (waterFraction > 0) return getOceanProperties(geometry, OCEANS.water, waterFraction);
	return drySurface();
}

function calculateColdOcean(planet, geometry, temperature, pressure, waterFraction) {
	const methaneShare = getLiquidMethaneShare(temperature, pressure);
	const ammoniaShare = getLiquidAmmoniaWaterShare(planet, temperature, pressure);
	const methaneFraction = getMethaneFraction(planet);
	const methane = getPartialOcean(geometry, OCEANS.methane, methaneFraction, methaneShare);
	const ammonia = getPartialOcean(geometry, OCEANS.ammonia, waterFraction, ammoniaShare);
	const ice = waterFraction > 0 ? getOceanProperties(geometry, OCEANS.water, waterFraction, true) : drySurface();
	const methaneCover = methane?.oceanCover ?? 0;
	const ammoniaCover = ammonia?.oceanCover ?? 0;
	const summedCover = methaneCover + ammoniaCover;
	if (summedCover === 0) return ice;

	// Blend the reflectance continuously even when the dominant ocean changes.
	const oceanCover = 1 - (1 - methaneCover) * (1 - ammoniaCover);
	const oceanAlbedo = (methaneCover * OCEANS.methane.albedo + ammoniaCover * OCEANS.ammonia.albedo) / summedCover;
	const dominant = waterFraction * ammoniaShare >= methaneFraction * methaneShare ? ammonia : methane;
	return { ...dominant, oceanCover, oceanAlbedo, surfaceIceCover: (1 - oceanCover) * ice.oceanCover };
}

function getMethaneFraction(planet) {
	return (planet.core?.composition?.ice ?? 0) * 0.005;
}

function getLiquidMethaneShare(temperature, pressure) {
	if (pressure < 11700) return 0;
	const tripleTemperature = 90.69;
	const criticalTemperature = 190.56;
	const logPressure = Math.log10(pressure);
	const boilingTemperature = logPressure < 8.928 ? 405.42 / (8.928 - logPressure) + 5.88 : criticalTemperature;
	const upperTemperature = Math.min(criticalTemperature, boilingTemperature);
	return getLiquidShare(temperature, tripleTemperature, upperTemperature);
}

function getMethanePhaseLimits(pressure) {
	if (pressure <= METHANE_TRIPLE_PRESSURE) return null;
	if (pressure >= METHANE_CRITICAL_PRESSURE)
		return { melt: METHANE_TRIPLE_TEMPERATURE, boil: Infinity };

	// Invert Setzmann and Wagner (1991), equation (3.2), for the local boiling threshold.
	// https://www.nist.gov/system/files/documents/srd/jpcrd425.pdf#page=7
	const logPressure = Math.log(pressure / METHANE_CRITICAL_PRESSURE);
	let lower = METHANE_TRIPLE_TEMPERATURE;
	let upper = METHANE_CRITICAL_TEMPERATURE;
	for (let i = 0; i < 24; i++) {
		const temperature = (lower + upper) / 2;
		const tau = 1 - temperature / METHANE_CRITICAL_TEMPERATURE;
		const logSaturation = (-6.036219 * tau + 1.409353 * tau ** 1.5 - 0.4945199 * tau ** 2 - 1.443048 * tau ** 4.5) / (1 - tau);
		if (logSaturation > logPressure) upper = temperature;
		else lower = temperature;
	}
	return { melt: METHANE_TRIPLE_TEMPERATURE, boil: (lower + upper) / 2 };
}

function getLiquidAmmoniaWaterShare(planet, temperature, pressure) {
	const limits = getAmmoniaWaterPhaseLimits(planet, pressure);
	return limits ? getLiquidShare(temperature, limits.melt, limits.boil) : 0;
}

function getAmmoniaWaterPhaseLimits(planet, pressure) {
	const iceFactor = Math.min(1, (planet.core?.composition?.ice * 15) ** 3);
	const distanceFactor = Math.min(1, Math.exp(2 * (planet.genData?.sma_norm - consts.PHY_DIST_SNOW_LINE)));
	const ammonia = 0.33 * iceFactor * distanceFactor;
	if (!(ammonia >= 0.05 && pressure > 0)) return null;

	// Approximate the liquidus around the 32.1% ammonia eutectic.
	const melt = ammonia <= 0.321
		? 273.15 - (273.15 - 176.15) * (ammonia / 0.321) ** 0.85
		: 176.15 + (195.42 - 176.15) * ((ammonia - 0.321) / (1 - 0.321)) ** 1.2;
	const boilAtOneAtm = 373.15 * (1 - ammonia) + 239.82 * ammonia;
	const inverseBoil = 1 / boilAtOneAtm - consts.PHY_R_GAS * Math.log(pressure / 101325) / 35000;
	const boil = inverseBoil > 0 ? 1 / inverseBoil : Infinity;
	return { melt, boil };
}

function getLiquidShare(temperature, melt, boil) {
	// Approximate partial coverage within 2 K of a phase boundary.
	return utils.clamp(Math.min(temperature - melt, boil - temperature) / 2, 0, 1);
}

function getPartialOcean(geometry, substance, fraction, liquidShare) {
	if (fraction === 0 || liquidShare === 0) return undefined;
	const ocean = getOceanProperties(geometry, substance, fraction);
	ocean.oceanCover *= liquidShare;
	ocean.oceanDepth.value *= liquidShare;
	return ocean;
}

function getOceanProperties(geometry, substance, fraction, frozen = false) {
	const mass = geometry.mass * fraction;
	const depth = mass / (geometry.area * substance.density);
	const compressedDepth = depth * (1 - depth * geometry.gravity / (2 * substance.bulk));
	const flooded = compressedDepth > geometry.mountainHeight;

	return {
		ocean: frozen ? substance.name + ' (frozen)' : substance.name,
		oceanColor: frozen ? WATER_ICE_COLOR : substance.color,
		oceanDepth: new T.Value(compressedDepth, T.units.Dist.m),
		oceanCover: flooded ? 1 : Math.min(1, Math.cbrt(fraction / FULL_OCEAN_MASS_FRACTION)),
		oceanAlbedo: frozen ? 0.7 : substance.albedo,
		surfaceIceCover: 0,
	};
}

function drySurface() {
	return { ocean: 'Dry', oceanCover: 0, oceanAlbedo: 0, surfaceIceCover: 0, oceanDepth: new T.Value(0, T.units.Dist.m) };
}

export function setDryBasinColor(planet) {
	const color = utils.parseColor(planet.color);
	const rgb = ['r', 'g', 'b'].map(channel => Math.floor(color[channel] * 0.85).toString(16).padStart(2, '0'));
	planet.oceanColor = '#' + rgb.join('');
}

export function setOceanAppearance(planet, previousOcean) {
	if (planet.ocean === 'Dry') {
		if (planet.color) setDryBasinColor(planet);
		if (previousOcean !== 'Dry' || planet.oceanCoverVisual === undefined) {
			const ice = Math.min(1, Math.cbrt(planet.core.composition.ice / FULL_OCEAN_MASS_FRACTION));
			planet.oceanCoverVisual = ice * 0.75 + prng.range(0.25, 0.75) * 0.25;
		}
	} else {
		planet.oceanCoverVisual = planet.oceanCover;
		if (planet.ocean === 'Lava' && planet.glowColor)
			planet.oceanColor = planet.glowColor.slice(0, -2);
	}
	planet.landscape ??= prng.range(0.01, 0.05);
}
