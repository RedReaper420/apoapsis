import prng from "../../utils/prng.js";
import * as utils from "../../utils/utils.js";
import * as T from "../../data/types.js";
import consts from "../../data/consts.js";

import * as atmosphere from "./atmosphere.js";

const WATER_TRIPLE_TEMPERATURE = 273.16;
const WATER_CRITICAL_TEMPERATURE = 647.096;
const WATER_MOLAR_MASS = consts.PHY_MOLAR_MASSES.H2O;
const WATER_ICE_COLOR = '#d7f0ffbf';

// The Earth's ocean covers 71% of its surface at a mass fraction of 0.00022.
const FULL_OCEAN_MASS_FRACTION = 0.00067;
const OCEANS = {
	lava: { name: 'Lava', color: '#ff4400', albedo: 0.04, density: 2200, bulk: 3e9 },
	water: { name: 'Water', color: '#0b4187', albedo: 0.06, density: 1025, bulk: 2.2e9 },
	methane: { name: 'Methane', color: '#954804', albedo: 0.02, density: 423, bulk: 1.3e8 },
	ammonia: { name: 'Ammonia water', color: '#1397c7', albedo: 0.05, density: 890, bulk: 11e9 },
};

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
	const geometry = {
		mass: planet.mass.as(T.units.Mass.kg),
		area: 4 * Math.PI * planet.radius.as(T.units.Dist.m) ** 2,
		gravity: planet.g.as(T.units.Acc.m_s2),
		mountainHeight: planet.mountainHeight?.as(T.units.Dist.m) ?? Infinity,
	};
	return temperature => {
		const water = partitionWater(temperature);
		const pressure = water.atmosphere.pressure.as(T.units.Press.Pa);
		const ocean = calculateOcean(planet, geometry, temperature, pressure, water.surfaceWaterMass / geometry.mass);
		return { ...ocean, ...water };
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

/** Derives the local water phases of a terrestrial planet locked to its stellar host. */
export function getEyeballOcean(planet) {
	if (!(planet instanceof T.Planet) || planet.type !== T.planetTypes.Terrestrial || !planet.isTidallyLocked)
		return null;

	const host = planet.parentBody;
	if (!(host instanceof T.Star) && !(host instanceof T.BinaryStar))
		return null;
	const ammoniaWater = planet.ocean === OCEANS.ammonia.name || planet.ocean === `${OCEANS.ammonia.name} (frozen)`;
	if (!ammoniaWater && planet.ocean !== OCEANS.water.name && planet.ocean !== `${OCEANS.water.name} (frozen)`)
		return null;
	const substance = ammoniaWater ? OCEANS.ammonia : OCEANS.water;
	// The cold-ocean model records the liquid and the remaining ice as disjoint areas.
	const cover = planet.oceanCover + (ammoniaWater ? (planet.surfaceIceCover ?? 0) : 0);
	if (!(cover > 0 && cover <= 1))
		return null;
	// Older saves have the ocean type and coverage but may lack the water inventory.
	if (planet.surfaceWaterMass !== undefined && !(planet.surfaceWaterMass > 0))
		return null;

	const cold = planet.temperature_min?.as?.(T.units.Temp.K);
	const hot = planet.temperature_max?.as?.(T.units.Temp.K);
	const pressure = planet.atmosphere?.pressure?.as?.(T.units.Press.Pa);
	if (!(cold > 0 && cold < hot && Number.isFinite(hot)) || !(pressure >= 0 && Number.isFinite(pressure)))
		return null;

	const ammoniaLimits = ammoniaWater ? getAmmoniaWaterPhaseLimits(planet, pressure) : null;
	if (ammoniaWater && !ammoniaLimits)
		return null;

	const melt = ammoniaLimits?.melt ?? WATER_TRIPLE_TEMPERATURE;
	const canMelt = hot > melt && (ammoniaLimits ? melt < ammoniaLimits.boil : pressure > getWaterSaturationPressure(melt));
	const canVaporize = ammoniaLimits ? hot > ammoniaLimits.boil : pressure < getWaterSaturationPressure(hot);
	const hasIce = cold < melt && (ammoniaLimits ? cold < ammoniaLimits.boil : pressure >= getWaterSaturationPressure(cold));
	if (!canVaporize && !(canMelt && hasIce))
		return null;

	// The dayside T^4 rises with the cosine of the angle from the substellar point.
	const coldFourth = cold ** 4;
	const dayHeating = hot ** 4 - coldFourth;
	const phaseLine = temperature => temperature <= cold ? -1 : (temperature ** 4 - coldFourth) / dayHeating;
	const meltLine = canMelt ? phaseLine(melt) : 2;
	const vaporLine = canVaporize ? phaseLine(ammoniaLimits?.boil ?? getWaterVaporizationTemperature(cold, hot, pressure)) : 2;
	const liquidEnd = Math.min(vaporLine, 1);
	const hasLiquid = meltLine < liquidEnd;

	// Set aside part of the water for a basin centered on the warmest liquid zone.
	// A cap or ring with a cosine span of d covers d/2 of the sphere.
	const liquidCover = hasLiquid ? (liquidEnd - Math.max(0, meltLine)) / 2 : 0;
	const basinCover = Math.min(liquidCover, 0.25 * cover * (1 - cover));
	const basinEdge = basinCover > 0 ? liquidEnd - 2 * basinCover : 2;
	return {
		meltLine, vaporLine, basinEdge, hasIce, hasLiquid, canVaporize,
		terrainCover: cover - basinCover,
		liquidName: substance.name,
		liquidColor: substance.color,
		iceColor: WATER_ICE_COLOR
	};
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
	const methaneFraction = planet.core.composition.ice * 0.005;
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

function getLiquidMethaneShare(temperature, pressure) {
	if (pressure < 11700) return 0;
	const tripleTemperature = 90.69;
	const criticalTemperature = 190.56;
	const logPressure = Math.log10(pressure);
	const boilingTemperature = logPressure < 8.928 ? 405.42 / (8.928 - logPressure) + 5.88 : criticalTemperature;
	const upperTemperature = Math.min(criticalTemperature, boilingTemperature);
	return getLiquidShare(temperature, tripleTemperature, upperTemperature);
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

export function setOceanAppearance(planet, previousOcean) {
	if (planet.ocean === 'Dry') {
		const color = utils.parseColor(planet.color);
		const rgb = ['r', 'g', 'b'].map(channel => Math.floor(color[channel] * 0.85).toString(16).padStart(2, '0'));
		planet.oceanColor = '#' + rgb.join('');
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
