
import prng from "../../utils/prng.js";
import * as T from "../../data/types.js";

import * as terrestrial from "./terrestrial.js";
import * as atmosphere from "./atmosphere.js";
import { getWaterEyeballHabitat } from "./ocean.js";

const WATER_FREEZING_TEMPERATURE = 273.15; // K
const ICE_THERMAL_CONDUCTIVITY = 3; // W/(m K)
const REFERENCE_HABITAT_COVER = 0.2;
const REFERENCE_PHOTOSYNTHETIC_LIGHT = 0.2; // Fraction of the sphere with overhead illumination

// Bulk silicate Earth heat production at 4.567 Gy, from McDonough et al. (2020), Table 3.
// https://doi.org/10.1029/2019GC008865
const RADIOGENIC_REFERENCE_AGE = 4.567; // Gy
const RADIOGENIC_ISOTOPES = [
	// [Half-life in Gy, reference heat production in W/kg of rock]
	[4.468, 1.89e-12], // Uranium-238
	[0.703, 8.1e-14],  // Uranium-235
	[14.1, 1.97e-12],  // Thorium-232
	[1.262, 9.48e-13], // Potassium-40
];

/**
 * Estimates global mean radiogenic heat flux in W/m² from the mass of silicate rock.
 * @param {T.Planet} planet
 * @param {number} radius - Radius in meters.
 */
function getRadiogenicHeatFlux(planet, radius) {
	const coreMass = planet.core?.mass;
	const rockFraction = planet.core?.composition?.rock ?? 0;
	if (!coreMass || rockFraction <= 0)
		return 0;

	const age = planet.age.as(T.units.Time.Gy);
	let specificPower = 0;
	for (const [halfLife, referencePower] of RADIOGENIC_ISOTOPES) {
		specificPower += referencePower * 2 ** ((RADIOGENIC_REFERENCE_AGE - age) / halfLife);
	}

	const rockMass = coreMass.as(T.units.Mass.kg) * rockFraction;
	return specificPower * rockMass / (4 * Math.PI * radius ** 2);
}

/**
 * Calculates life presence on a planet.
 * 
 * If post-prokaryotic life calculated and set, the planet's atmosphere will be transformed.
 * 
 * @param {T.Planet} planet
 * @param {number} lifeChance
 * @param {() => import("./ocean.js").OrbitalTemperatureRanges} [getTemperatureRanges]
 * @returns {number}
 */
export function calculateLife(planet, lifeChance, getTemperatureRanges) {
	let lifeLevel = 0; // 0: No life

	planet.lifeHistory = new Map();
	planet.lifeOriginHabitat = undefined;

	// Assumed no life in giant planets' atmospheres
	if (planet.type !== T.planetTypes.Terrestrial)
		return lifeLevel;

	const canHaveLife = prng() < lifeChance;
	if (!canHaveLife)
		return lifeLevel;

	// Life needs a solvent medium to emerge
	if ((planet.ocean === 'Dry') || (planet.ocean === 'Lava'))
		return lifeLevel;

	const getHabitat = () => getWaterEyeballHabitat(planet, getTemperatureRanges);
	let eyeball = getHabitat();
	const surfaceWater = eyeball?.area();
	const hasOpenWater = surfaceWater?.water > 0;
	if (!hasOpenWater && planet.oceanCover < 0.2)
		return lifeLevel;

	const radius = planet.radius.as(T.units.Dist.m);
	const isFrozen = !hasOpenWater && (planet.ocean.includes('frozen') || eyeball?.iceTemperature != null);
	if (eyeball && !hasOpenWater && !isFrozen)
		return lifeLevel;

	const habitatTemperature = hasOpenWater ? surfaceWater.temperature
		: eyeball?.iceTemperature ?? planet.temperature.as(T.units.Temp.K);
	let liquidDepth = planet.oceanDepth.as(T.units.Dist.m);
	if (isFrozen && planet.ocean.includes('Water')) {
		const tidalFlux = planet.F_tidal?.total ?? 0;
		const internalHeatFlux = tidalFlux + getRadiogenicHeatFlux(planet, radius);
		if (!Number.isFinite(internalHeatFlux) || internalHeatFlux <= 0)
			return lifeLevel;

		// Estimate the thickness of an ice shell conducting the internal heat flux.
		const temperatureDifference = Math.max(0, WATER_FREEZING_TEMPERATURE - habitatTemperature);
		const iceThickness = ICE_THERMAL_CONDUCTIVITY * temperatureDifference / internalHeatFlux;
		liquidDepth -= iceThickness;
	}
	else if (isFrozen) {
		liquidDepth /= 2;
	}

	const depthRatio = liquidDepth / radius;
	if (!(depthRatio >= 1e-4))
		return lifeLevel;

	const planetAge = planet.age.as(T.units.Time.My);
	
	let timestamp = 0; // Similar to Earth chronology: 4500 Myr ago

	const hadean = 50 + 350 * Math.pow(planet.mass.as(T.units.Mass.M_Earth), 0.4) * prng.range(0.75, 1.25);
	timestamp += hadean; // Similar to Earth chronology: around 4100 Myr ago

	if (timestamp > planetAge)
		return lifeLevel;

	let expTime = 100; // Approximate time for the Earth-like abiogenesis emergence (in water)

	if (isFrozen) expTime *= 5; // Isolation under the ice crust complicates life emergence
	if (planet.ocean.includes('Ammonia')) expTime *= 10; // Low temperatures, lower dielectric permeability
	if (planet.ocean.includes('Methane')) expTime *= 50; // Extremely low temperatures, even lower dielectric permeability
	
	// Reactions slow down exponentially with decreasing temperature. Deceleration ramps up around 200K
	expTime *= 1 / (1 - Math.exp(-1 * (0.015 ** 3) * habitatTemperature ** 3));

	const microbialDelay = hasOpenWater ? getHabitatDelay(surfaceWater.water) : 1;
	const prebioticOrigin = Math.max(10, -expTime * microbialDelay * Math.log(1 - prng()));
	timestamp += prebioticOrigin; // Similar to Earth chronology: around 4000 Myr ago

	if (timestamp > planetAge)
		return lifeLevel;

	lifeLevel++; // 1: Abiogenesis
	planet.lifeHistory.set('Abiogenesis', timestamp);
	// Record the initial habitat before oxygenation can alter the surface climate.
	if (isFrozen)
		planet.lifeOriginHabitat = T.lifeHabitats.SubglacialOcean;
	else if (hasOpenWater)
		planet.lifeOriginHabitat = T.lifeHabitats.WarmSideWater;
	else if (planet.ocean === 'Water')
		planet.lifeOriginHabitat = T.lifeHabitats.SurfaceWater;
	else if (planet.ocean === 'Ammonia water')
		planet.lifeOriginHabitat = T.lifeHabitats.SurfaceAmmoniaWater;
	else if (planet.ocean === 'Methane')
		planet.lifeOriginHabitat = T.lifeHabitats.SurfaceMethane;

	expTime *= 2; // Prokaryotes expected emergence time is 200 Myr

	const prokaryoticOrigin = Math.max(20, -expTime * microbialDelay * Math.log(1 - prng()));
	timestamp += prokaryoticOrigin; // Similar to Earth chronology: around 3800 Myr ago

	if (timestamp > planetAge)
		return lifeLevel;
	
	lifeLevel++; // 2: Prokaryotes
	planet.lifeHistory.set('Prokaryotic life', timestamp);

	// Assumed that ammonia- and methane-based life can't get more advanced than early prokaryotes
	if (planet.ocean.includes('Water') === false) // "Ammonia water" ≠ "Water", the difference is in capital W
		return lifeLevel;

	// Assumed that subglacial life will not develop photosynthesis, thus, no complicated life forms
	if (isFrozen)
		return lifeLevel;

	expTime *= 9; // Multicellular life emergence time is 1800 Myr

	const photosyntheticWater = eyeball?.area(273, 340);
	if (photosyntheticWater && photosyntheticWater.water === 0)
		return lifeLevel;

	const multicellularDelay = photosyntheticWater ? getHabitatDelay(photosyntheticWater.water) : 1;
	const multicellularOrigin = Math.max(180, -expTime * multicellularDelay * Math.log(1 - prng()));
	
	let GOE_triggered = false;
	if ((timestamp + (multicellularOrigin * 5/6)) <= planetAge) {
		// Similar to Earth chronology: around 2300 Myr ago
		GOE_triggered = greatOxidationEvent(planet, photosyntheticWater, getHabitat);
	}

	timestamp += multicellularOrigin; // Similar to Earth chronology: around 2000 Myr ago

	if (timestamp > planetAge)
		return lifeLevel;

	lifeLevel++; // 3: Multicellular life
	planet.lifeHistory.set('Multicellular life', timestamp);

	if (!GOE_triggered) {
		// No conditions for GOE -> life can't get even more complex
		return lifeLevel;
	}
	
	// Assumed that if a planet has turned into a snowball or lost its water ocean after the GOE, complex life cannot emerge
	eyeball = getHabitat();
	if (!planet.ocean.includes('Water') || (!eyeball && planet.ocean.includes('frozen')))
		return lifeLevel;

	// ====== COMPLEX LIFE GATES & MODIFIERS ======

	const T_surf = planet.temperature.as(T.units.Temp.K);
	const P_surf = planet.atmosphere.pressure.as(T.units.Press.atm);
	const comp = planet.atmosphere.composition;
	const F_tidal = planet.F_tidal ? planet.F_tidal.total : 0;

	// Complex eukaryotic metabolism & protein stability thermal window (-5°C .. +52°C)
	const complexHabitat = eyeball?.area(268, 325);
	if (complexHabitat ? complexHabitat.water === 0 : (T_surf < 268 || T_surf > 325))
		return lifeLevel;

	// Deep panthalassic ocean with high-pressure ice (Ice VI/VII) sealing the mantle prevents mineral & phosphorus cycling
	if ((planet.oceanCover >= 1.0) && (planet.oceanDepth.as(T.units.Dist.km) > 50))
		return lifeLevel;

	// Extreme tidal volcanism (constant flood basalts & mass extinctions) or lethal toxic gas partial pressures
	const P_SO2 = P_surf * (comp['SO2'] || 0);
	const P_CO2 = P_surf * (comp['CO2'] || 0);
	if ((F_tidal > 4.0) || (P_SO2 > 0.005) || (P_CO2 > 0.15))
		return lifeLevel;

	const isStarLocked = planet.isTidallyLocked && !planet.genData.isMoon && !(planet.parentBody instanceof T.BinaryPlanet);

	// Tidally locked planets with thin atmospheres suffer from atmospheric collapse / extreme day-night dichotomy
	if (isStarLocked && (P_surf < 0.6))
		return lifeLevel;

	expTime /= 1.2; // Base Cambrian explosion expected time is 1500 Myr

	// Radiation environment penalty (magnetosphere + atmospheric shielding + host star flare activity)
	expTime *= getRadiationPenaltyFactor(planet, P_surf);

	// Nutrient starvation on nearly landless ocean worlds (lack of continental weathering & shallow shelves)
	if (planet.oceanCover > 0.98)
		expTime *= 3.0;

	// Climatic & seasonal stress from tidal locking or extreme axial tilt
	const tiltDeg = getEffectiveAxialTiltDeg(planet);
	if (complexHabitat)
		expTime *= getHabitatDelay(complexHabitat.water);
	else if (isStarLocked)
		expTime *= 2.0;
	if (tiltDeg > 65)
		expTime *= 2.0;

	// Elevated volcanic stress slows down diversification via frequent extinctions
	if (F_tidal > 0.5)
		expTime *= 1 + 0.5 * F_tidal;

	// Suboptimal thermal edges slow down complex macroscopic evolution
	const complexTemperature = complexHabitat?.temperature ?? T_surf;
	if ((complexTemperature < 275) || (complexTemperature > 315))
		expTime *= 1.5;

	const cambrianExplosion = Math.max(150, -expTime * Math.log(1 - prng()));
	timestamp += cambrianExplosion; // Similar to Earth chronology: around 500 Myr ago

	if (timestamp > planetAge)
		return lifeLevel;

	lifeLevel++; // 4: Complex life
	planet.lifeHistory.set('Complex life', timestamp);

	// ====== CIVILIZATION GATES & MODIFIERS ======

	// Technological civilization requires exposed land (for fire & metallurgy) and sufficient ocean (for hydrological stability)
	const coast = eyeball?.area(269, 318);
	if (coast ? (coast.water === 0 || coast.land === 0) : (planet.oceanCover < 0.25 || planet.oceanCover > 0.92))
		return lifeLevel;

	// Surface gravity limits for large terrestrial fauna, relief, and spacefaring capability
	const g_Earth = planet.g.as(T.units.Acc.g);
	if ((g_Earth < 0.35) || (g_Earth > 2.2))
		return lifeLevel;

	// Breathable & combustion-compatible atmosphere corridor
	const f_O2 = comp['O2'] || 0;
	const P_O2 = P_surf * f_O2;
	if ((P_surf < 0.5) || (P_surf > 5.0))
		return lifeLevel;
	if ((P_O2 < 0.09) || (P_O2 > 1.0) || (f_O2 < 0.14) || (f_O2 > 0.35))
		return lifeLevel;
	if (P_CO2 > 0.05) // Hypercapnia threshold for complex neural tissue
		return lifeLevel;

	// Stricter climatic & geological stability for civilization emergence
	if (!coast && (T_surf < 269 || T_surf > 318))
		return lifeLevel;
	if (F_tidal > 1.0)
		return lifeLevel;
	if (tiltDeg > 55)
		return lifeLevel;

	// Base expected sapience & civilization emergence time (Myr), modulated by environmental drivers
	let civExpTime = 1200 * getCivilizationEnvironmentFactor(planet, {
		isStarLocked,
		coast,
		tiltDeg,
		g_Earth,
		P_O2,
		T_surf: coast?.temperature ?? T_surf,
		F_tidal,
	});

	const civilizationOrigin = Math.max(100, -civExpTime * Math.log(1 - prng()));
	timestamp += civilizationOrigin;

	if (timestamp > planetAge)
		return lifeLevel;

	lifeLevel++; // 5: Civilization
	planet.lifeHistory.set('Civilization', timestamp);

	return lifeLevel;
}

// Smaller habitats slow each transition, with the original rate at the reference coverage.
function getHabitatDelay(area) {
	return Math.sqrt(Math.max(1, REFERENCE_HABITAT_COVER / area));
}

/**
 * Calculates radiation penalty multiplier (>= 1) for complex life emergence based on
 * planetary/parent magnetosphere, atmospheric column density, and host star flare activity.
 * 
 * @param {T.Planet} planet 
 * @param {number} P_surf - Surface pressure in atm
 * @returns {number}
 */
function getRadiationPenaltyFactor(planet, P_surf) {
	const R_p = planet.radius.as(T.units.Dist.m);
	const ownMagRatio = planet.magnetosphereRadius
		? planet.magnetosphereRadius.as(T.units.Dist.m) / R_p
		: 1.0;

	let parentMagRatio = 0;
	if ((planet.parentBody instanceof T.Planet) || (planet.parentBody instanceof T.BinaryPlanet)) {
		const sma_m = planet.sma.as(T.units.Dist.m);
		if (planet.parentBody instanceof T.BinaryPlanet) {
			if (planet === planet.parentBody.secondary && planet.parentBody.primary.magnetosphereRadius) {
				parentMagRatio = Math.max(0, (planet.parentBody.primary.magnetosphereRadius.as(T.units.Dist.m) - sma_m) / R_p);
			}
			else if (planet !== planet.parentBody.primary) {
				const r1 = planet.parentBody.primary.magnetosphereRadius
					? planet.parentBody.primary.magnetosphereRadius.as(T.units.Dist.m) - sma_m
					: 0;
				const r2 = planet.parentBody.secondary.magnetosphereRadius
					? planet.parentBody.secondary.magnetosphereRadius.as(T.units.Dist.m) - sma_m
					: 0;
				parentMagRatio = Math.max(0, Math.max(r1, r2) / R_p);
			}
		}
		else if (planet.parentBody.magnetosphereRadius) {
			parentMagRatio = Math.max(0, (planet.parentBody.magnetosphereRadius.as(T.units.Dist.m) - sma_m) / R_p);
		}
	}

	const magRatio = Math.max(ownMagRatio, parentMagRatio);

	// Magnetosphere shielding deficit: 0 when magRatio >= 2.0, 1 when magRatio <= 1.0
	const magDeficit = Math.max(0, Math.min(1, (2.0 - magRatio) / 1.0));
	// Thick atmospheres partially compensate for weak magnetic shielding at the surface
	const atmShielding = Math.min(1, P_surf / 2.5);

	let penalty = 1.0;

	if (magDeficit > 0) {
		// Up to 5x slower on unmagnetized thin-atmosphere worlds, ~2.2x slower with thick atmosphere
		penalty *= 1 + magDeficit * (4.0 - 2.8 * atmShielding);
	}

	// Host star XUV / flare activity (cool M-dwarfs < 3900 K and K-dwarfs < 4600 K)
	const parentStar = planet.genData.parentStar;
	const starTemp = parentStar && parentStar.temperature
		? parentStar.temperature.as(T.units.Temp.K)
		: 5778;

	if (starTemp < 3900) {
		// Flare M-dwarfs severely punish worlds with weak magnetospheres
		const flareVulnerability = 1.5 + 2.5 * magDeficit * (1 - 0.5 * atmShielding);
		penalty *= flareVulnerability;
	}
	else if (starTemp < 4600 && magDeficit > 0.3) {
		penalty *= 1.0 + 0.8 * magDeficit;
	}

	return penalty;
}

/**
 * Returns effective axial tilt deviation from orbital normal in degrees [0..90].
 * @param {T.Planet} planet 
 * @returns {number}
 */
function getEffectiveAxialTiltDeg(planet) {
	const tiltRad = typeof planet.axialTilt === 'number' ? planet.axialTilt : 0;
	const rawDeg = Math.abs(tiltRad) * (180 / Math.PI);
	return Math.min(rawDeg, Math.abs(180 - rawDeg));
}

/**
 * Calculates combined environmental multiplier for civilization emergence time.
 * 
 * @param {T.Planet} planet 
 * @param {{ isStarLocked: boolean, coast?: { water: number, land: number }, tiltDeg: number, g_Earth: number, P_O2: number, T_surf: number, F_tidal: number }} env
 * @returns {number}
 */
function getCivilizationEnvironmentFactor(planet, env) {
	let factor = 1.0;

	// 1. Companion / Moon stimulus (tidal zones, night illumination, timekeeping, astronomical orientation, axial stabilization)
	const isBinaryPlanet = (planet.parentBody instanceof T.BinaryPlanet) &&
		((planet === planet.parentBody.primary) || (planet === planet.parentBody.secondary));
	const isMoon = Boolean(planet.genData.isMoon) && !isBinaryPlanet;

	if (isBinaryPlanet) {
		// Binary companion planet in the sky: strong tidal rhythms and prominent astronomical reference
		factor *= 0.65;
	}
	else if (isMoon) {
		// Orbiting a larger host planet: strong sky orientation, eclipses, and tidal cycles
		factor *= 0.75;
	}
	else if (planet.bodies && planet.bodies.length > 0) {
		// Check relative mass of the most significant moon
		const planetMass = planet.mass.as(T.units.Mass.kg);
		let maxMoonMassRatio = 0;
		for (const moon of planet.bodies) {
			const ratio = moon.mass.as(T.units.Mass.kg) / planetMass;
			if (ratio > maxMoonMassRatio)
				maxMoonMassRatio = ratio;
		}

		if (maxMoonMassRatio >= 1e-3) {
			// Large Moon (Earth-Moon ratio is ~0.0123): strong coastal tides, bright night sky, calendar stimulus
			factor *= 0.75;
		}
		else {
			// Minor moons (Mars-like or small regular moons): modest sky orientation stimulus
			factor *= 0.90;
		}
	}
	else {
		// Moonless planet: lack of lunar tides and nocturnal sky reference slows down sapience & navigation
		factor *= 1.35;
	}

	// 2. Tidal locking & day length (diurnal rhythms and habitat diversity)
	if (env.isStarLocked) {
		// Static sun in the sky, narrow terminator belt, no diurnal cycle (compounds with moonlessness)
		if (!env.coast) factor *= 2.5;
	}
	else if (planet.rotationPeriod) {
		const rotDays = Math.abs(planet.rotationPeriod.as(T.units.Time.d));
		if (rotDays > 10) {
			// Very long days cause harsh diurnal thermal swings
			factor *= Math.min(1.8, 1.0 + 0.04 * (rotDays - 10));
		}
	}

	// 3. Seasonality (axial tilt as an evolutionary pressure for foresight, storage, and social cooperation)
	if (env.tiltDeg < 5) {
		// Near-zero seasonality: monotonous climate, weaker selection pressure for long-term planning
		factor *= 1.4;
	}
	else if (env.tiltDeg <= 35) {
		// Moderate Earth-like seasonality: optimal stimulus for cognitive adaptability
		factor *= 0.85;
	}
	else {
		// Harsh seasonality (35°..55°): severe annual climate stress
		factor *= 1.5;
	}

	// 4. Land/Ocean balance (optimal coastline complexity & continental diversity around 60-75% ocean cover)
	const cover = env.coast ? env.coast.water / (env.coast.water + env.coast.land) : planet.oceanCover;
	if (env.coast)
		factor *= getHabitatDelay(Math.min(env.coast.water, env.coast.land));
	if ((cover >= 0.55) && (cover <= 0.78)) {
		factor *= 0.90;
	}
	else {
		// Penalty ramps up toward supercontinental deserts (0.25) or scattered island worlds (0.92)
		const distFromOpt = cover < 0.55
			? (0.55 - cover) / (0.55 - 0.25)
			: (cover - 0.78) / (0.92 - 0.78);
		factor *= 1.0 + 0.8 * Math.pow(Math.max(0, Math.min(1, distFromOpt)), 1.5);
	}

	// 5. Crustal metal availability (iron fraction proxy for accessible ore deposits)
	const ironFraction = planet.core?.composition?.iron ?? 0.2;
	if (ironFraction < 0.10) {
		factor *= 1.5;
	}
	else if (ironFraction >= 0.25) {
		factor *= 0.90;
	}

	// 6. Surface gravity, oxygen metabolism, thermal comfort, and volcanic stability
	if (env.g_Earth > 1.2) {
		factor *= Math.pow(env.g_Earth, 1.2);
	}
	if ((env.P_O2 < 0.16) || (env.P_O2 > 0.50)) {
		factor *= 1.35;
	}
	if ((env.T_surf < 275) || (env.T_surf > 310)) {
		factor *= 1.25;
	}
	if (env.F_tidal > 0.2) {
		factor *= 1.0 + 1.5 * env.F_tidal;
	}

	return factor;
}

/**
 * Attempts to convert the planet's atmosphere composition into Earth-like.
 * @param {T.Planet} planet 
 * @param {{ light: number }|undefined} photosyntheticWater
 * @param {() => ReturnType<typeof getWaterEyeballHabitat>} getHabitat
 * @returns {boolean} Event trigger status
 */
function greatOxidationEvent(planet, photosyntheticWater, getHabitat) {
	const T_surf = planet.temperature.as(T.units.Temp.K);
	const P_surf = planet.atmosphere.pressure.as(T.units.Press.atm);
	const h2 = planet.atmosphere.composition['H2'] || 0;

	const strength = photosyntheticWater ? Math.min(1, photosyntheticWater.light / REFERENCE_PHOTOSYNTHETIC_LIGHT) : 1;
	const isHabitableThermal = photosyntheticWater ? strength > 0 : (273 <= T_surf && T_surf <= 340);
	const isHabitablePressure = (0.4 <= P_surf) && (P_surf <= 10.0);

	if (!(isHabitableThermal && isHabitablePressure && (h2 < 0.05)))
		return false;

	// Photosynthesis simulation: conversion of CO2 & CH4 into O2, and photochemical/aqueous scrubbing of CO & SO2

	const currentComp = { ...planet.atmosphere.composition };
	const massFactor = Math.sqrt(planet.atmosphere.mass.as(T.units.Mass.M_Earth));
	const F_tidal = planet.F_tidal ? planet.F_tidal.total : 0;
	const volcanicRetention = 1 + Math.min(10, F_tidal);

	currentComp['N2'] = (currentComp['N2'] || 0) * 0.25 + prng.range(0.73, 0.80) * 0.75;
	currentComp['O2'] = (currentComp['O2'] || 0) * 0.25 + prng.range(0.18, 0.24) * 0.75;
	if (currentComp['CO2']) currentComp['CO2'] *= prng.range(0.002, 0.010) * massFactor * volcanicRetention; // CO2 drawdown
	if (currentComp['CH4']) currentComp['CH4'] *= prng.range(0.001, 0.005) * massFactor; // Methane oxidation
	if (currentComp['CO'])  currentComp['CO']  *= prng.range(0.001, 0.005) * massFactor; // Carbon monoxide oxidation
	if (currentComp['SO2']) currentComp['SO2'] *= prng.range(0.001, 0.005) * massFactor * volcanicRetention; // Sulfur dioxide scrubbing

	if (strength < 1) {
		for (const [gas, target] of Object.entries(currentComp)) {
			const initial = planet.atmosphere.composition[gas] ?? 0;
			currentComp[gas] = initial + strength * (target - initial);
		}
	}
	applyDryComposition(planet, currentComp);

	if (planet.ocean.includes('frozen') && (!photosyntheticWater || !(getHabitat()?.area().water > 0))) {
		// "Second chance": greenhouse gases accumulation
		const composition = { ...planet.atmosphere.composition };
		composition.O2 = (composition.O2 || 0) * prng.range(0.75, 0.85);
		composition.CO2 = ((composition.CO2 || 0) + prng.range(0.001, 0.002)) * 4;
		composition.CH4 = ((composition.CH4 || 0) + prng.range(0.0001, 0.0005)) * 2;
		applyDryComposition(planet, composition);
	}

	return true;
}

function applyDryComposition(planet, { H2O, ...composition }) {
	const mass = planet.atmosphere.mass.as(T.units.Mass.kg);
	const { H2O: waterMass = 0 } = atmosphere.getGasMasses(planet.atmosphere.composition, mass);
	const gasMasses = atmosphere.getGasMasses(composition, mass - waterMass);
	gasMasses.H2O = waterMass;
	Object.assign(planet.atmosphere, atmosphere.getAtmosphereFromGasMasses(gasMasses, atmosphere.getPressurePerMass(planet)));
	terrestrial.setOcean(planet, planet.temperature.as(T.units.Temp.K));
}
