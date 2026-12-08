
import prng from "../utils/prng.js";
import * as utils from "../utils/utils.js";
import * as T from "../data/types.js";
import consts from "../data/consts.js";

import * as planetSystemGen from "./planet-system-gen.js";
import * as planetGen from "./planet-gen.js";

/**
 * Attempts to generate a moon system for a planet. Possible outcomes:
 * - Planet gets a regular moons system.
 * - A single impact disk produces moons, a ring, or no surviving satellites.
 * - Planet gets a similar mass companion (1:1...1:25 mass ratio), the pair turns into a binary planet. Additionally, the binary may get regular moons.
 * - No moons generated (insufficient mass, no giant impacts).
 * 
 * @param {T.GeneratorSettings} settings - Generation settings configuration.
 * @param {T.Planet} planet - Current planet.
 * 
 * @see {@link generateBinary}
 * @see {@link generateImpactMoons}
 * @see {@link generateRegularMoons}
 */
export function generateMoons(settings, planet) {
	const planetSeed = planet.genData?.seed || 'planet';

	prng.scope([planetSeed, 'moons'], () => {
		const planetMass_MEarth = planet.mass.as(T.units.Mass.M_Earth);
		const planetRadius_REarth = planet.radius.as(T.units.Dist.R_Earth);

		const hillSphere = getHillSphere(planet, planet.parentBody);
		const hillSphere_REarth = hillSphere.as(T.units.Dist.R_Earth);
		const moonSmaMax_REarth = hillSphere_REarth * 0.3; // Maximal stable orbit's SMA for a moon around its parent body.

		// Minimal SMA values are rough approximations of Roche limits.
		const safetyFactor = 2.0;
		const binarySmaMin_REarth = 3.0 * (1 + 1) * planetRadius_REarth * safetyFactor;
		const regularMoonSmaMin_REarth = 3.0 * (1 + 0.5) * planetRadius_REarth * safetyFactor;

		if (moonSmaMax_REarth <= planetRadius_REarth)
			return;
		
		// Relatively big chance for Pluto-Charon-like pairs, extremely small chance for binary supergiants.
		const binaryChance = settings.planet_binary_chance * Math.exp(-Math.log10(planetMass_MEarth + 1));

		// Calculating a binary companion mass budget that won't disturb orbits of neighbor planets.
		const maxSafeMass = calculateMaxSafeMass(planet, planet.parentBody, settings.planet_orbit_migration_hill_safety_factor);
		const maxSafeMass_MEarth = maxSafeMass.as(T.units.Mass.M_Earth);
		const maxCompanionMass_MEarth = Math.min(maxSafeMass_MEarth, planetMass_MEarth);
		const availableMassRatio = Math.min(0.99, maxCompanionMass_MEarth / planetMass_MEarth);
		
		// Chance to add impacts to the planet's stats, even if there were no legit impacts during the migration simulation.
		const bonusImpactChance = settings.planet_bonus_giant_impact_chance * Math.exp(-0.05 * planetMass_MEarth); 
		prng.scope('bonus-impacts', () => {
			for (let i = 0; i < settings.planet_max_bonus_giant_impacts; i++)
				if (prng() < bonusImpactChance)
					planet.genData.impacts += 1;
		});
		
		let impactDiskChance = 0;
		let isBinary = false; // Meaning: if the planet didn't have giant impacts, it won't have a binary companion.
		if (planet.genData.impacts > 0) {
			// Deciding about making an impact moon or regular moons.
			const impactMoonsOnlyMass = 5; // M⊕
			const regularMoonsOnlyMass = 20; // M⊕

			if (planetMass_MEarth <= impactMoonsOnlyMass)
				impactDiskChance = 1.0;
			else if (planetMass_MEarth >= regularMoonsOnlyMass) 
				impactDiskChance = 0.0;
			else 
				impactDiskChance = Math.exp(-0.75 * (planetMass_MEarth - impactMoonsOnlyMass));
			
			// Deciding about making a binary planet instead of moons.
			if (moonSmaMax_REarth > binarySmaMin_REarth) { // There should be a corridor between binary's Roche limit and reduced Hill sphere.
				if (availableMassRatio >= consts.DEF_BINARY_PLANET_MASS_RATIO) { // There should be enough mass available for a binary companion.
					prng.scope('binary-decision', () => {
						for (let i = 0; i < planet.genData.impacts; i++) { // Trials per each impact.
							if (prng() < binaryChance) {
								isBinary = true;
								break;
							}
						}
					});
				}
			}
		}

		// Generation
		if (isBinary === true) {
			// Binary planet decided.
			prng.scope('binary', () => {
				generateBinary(settings, planet, binarySmaMin_REarth, moonSmaMax_REarth, availableMassRatio);
			});
		}
		else {
			// Moon(s) decided.
			const hasImpactDisk = prng.scope('impact-decision', () => prng() < impactDiskChance);

			if (hasImpactDisk) {
				const outerLimit_REarth = moonSmaMax_REarth * (1 - Math.max(0, planet.eccentricity));
				prng.scope('impact-moon', () => {
					generateImpactMoons(settings, planet, outerLimit_REarth);
				});
			}
			else if (moonSmaMax_REarth >= regularMoonSmaMin_REarth) {
				// Regular moons generation.
				prng.scope('regular-moons', () => {
					generateRegularMoons(settings, planet, moonSmaMax_REarth);
				});
			}
		}
	});
}

/**
 * Calculates Hill sphere radius of a planet.
 * 
 * @param {T.Planet} planet - Current planet.
 * @param {T.Star|T.BinaryStar} star - Star around which the planet is orbiting.
 * 
 * @returns {T.Value} Hill sphere radius (unit: `Dist`).
 */
function getHillSphere(planet, star) {
	const a = planet.sma.as(T.units.Dist.m);
	const mass_p = planet.mass.as(T.units.Mass.kg);
	const mass_s = star.mass.as(T.units.Mass.kg);

	const R_H = a * Math.pow(mass_p / (3 * mass_s), 1/3);
	return new T.Value(R_H, T.units.Dist.m);
}

/**
 * Calculates maximal allowed mass that won't destabilize neighbors' orbits.
 * 
 * @param {T.Planet} planet - Current planet.
 * @param {T.Star|T.BinaryStar} star - Star around which the planet is orbiting.
 * @param {number} safetyFactor - Stability factor (usually >=3.5).
 * 
 * @returns {T.Value} Maximal allowed mass (unit: `Mass`).
 */
function calculateMaxSafeMass(planet, star, safetyFactor = 4.0) {
	const M_star = star.mass.as(T.units.Mass.kg);
	const a_current = planet.sma.as(T.units.Dist.m);
	const M_planet = planet.mass.as(T.units.Mass.kg);

	let maxMassPrev = Infinity;
	let maxMassNext = Infinity;

	// Calculation function for a mass limit alongside a neighbor 
	const getLimitByNeighbor = (neighbor) => {
		const a_neigh = neighbor.sma.as(T.units.Dist.m);
		const M_neigh = neighbor.mass.as(T.units.Mass.kg);

		const deltaA = Math.abs(a_current - a_neigh);
		const meanA = (a_current + a_neigh) / 2;

		// Hill criteria
		const massLimit = 3 * M_star * Math.pow(deltaA / (safetyFactor * meanA), 3) - M_neigh;
		return massLimit - M_planet;
	};

	// Calculating limit for the inner neighbor (if there is one)
	if (planet.genData.neighborPrev) {
		maxMassPrev = getLimitByNeighbor(planet.genData.neighborPrev);
	}

	// Calculating limit for the outer neighbor (if there is one)
	if (planet.genData.neighborNext) {
		maxMassNext = getLimitByNeighbor(planet.genData.neighborNext);
	}

	// Taking the strictest mass limit as the result
	const maxSafeMass = Math.min(maxMassPrev, maxMassNext);

	return new T.Value(maxSafeMass, T.units.Mass.kg);
}

/**
 * Calculates moon's Roche limit.
 * 
 * @param {T.Planet} planet - Current planet hosting a moon.
 * @param {T.Planet} moon - Current moon orbiting the planet.
 * 
 * @returns {T.Value} Roche limit (unit: `Dist`)
 */
function getRocheLimit(planet, moon) {
	const r_p = planet.radius.as(T.units.Dist.m);
	const rho_p = planet.density.as(T.units.Dens.g_cm3);
	const rho_m = moon.density.as(T.units.Dens.g_cm3);

	const R = 2.44 * r_p * Math.pow(rho_p / rho_m, 1/3);
	return new T.Value(R, T.units.Dist.m);
}

/**
 * Generates a binary companion for a planet, turns the pair into a binary planet, and generates regular moons for the binary.
 * 
 * @param {T.GeneratorSettings} settings - Generation settings configuration.
 * @param {T.Planet} planet - Current planet.
 * @param {number} binarySmaMin_REarth - Calculated minimal SMA of a binary (approximate Roche limit).
 * @param {number} binarySmaMax_REarth - Calculated maximal SMA of a binary (planet's Hill sphere fraction).
 * @param {number} availableMassRatio - Calculated maximal safe mass ratio of a binary.
 * 
 * @see {@link generateRegularMoons}
 */
function generateBinary(settings, planet, binarySmaMin_REarth, binarySmaMax_REarth, availableMassRatio) {
	// --- 1. Generating a companion planet ---
	const hostSeed = planet.genData?.seed || 'planet';
	const companionSeed = `${hostSeed}:companion`;

	// Marking the planet as "binary moon"
	planet.genData.isMoon = true;
	planet.genData.moonType = T.moonTypes.Binary;

	const { companionSma, companionMass } = prng.scope('companion-params', () => {
		// Companion's SMA around the planet (later will be assigned to the planet too).
		const companionSma_REarth = utils.clamp(
			utils.randomRangeGaussian(binarySmaMin_REarth, binarySmaMin_REarth * 20), 
			binarySmaMin_REarth,
			binarySmaMax_REarth
		);
		const smaVal = new T.Value(companionSma_REarth, T.units.Dist.R_Earth);
		
		// Generating companion mass.
		const companionMass_MEarth = planet.core.mass.as(T.units.Mass.M_Earth) * prng.range(consts.DEF_BINARY_PLANET_MASS_RATIO, availableMassRatio);
		const massVal = new T.Value(companionMass_MEarth, T.units.Mass.M_Earth);

		return { companionSma: smaVal, companionMass: massVal };
	});

	const companion = prng.scope(companionSeed, () =>
		planetGen.generatePlanet(settings, planet, companionSma,
			{
				seed: companionSeed,
				isMoon: true,
				mass: companionMass,
				retrograde: false,
				moonType: T.moonTypes.Binary,
				companion: planet
			}
		)
	);
	
	// --- 2. Making a binary planet instance ---
	
	// Determining the primary and secondary components
	const binary_primary = planet.mass.as(T.units.Mass.M_Earth) >= companion.mass.as(T.units.Mass.M_Earth)
		? planet
		: companion;
	const binary_secondary = binary_primary === planet
		? companion
		: planet;
	
	// Removing the planet that receives the companion from the parent's bodies list
	for (let i = 0; i < planet.parentBody.bodies.length; i++) {
		if (planet.parentBody.bodies[i] === planet) {
			planet.parentBody.bodies.splice(i, 1);
			break;
		}
	}

	// Making and setting up a binary container

	// Saving values for binary
	const binaryParent = planet.parentBody;
	const binarySma = new T.Value(planet.sma.value, planet.sma.unit);

	// Binary constructor reassigns values of the planets
	const binary = new T.BinaryPlanet(binary_primary, binary_secondary, companion.sma); 
	binary.genData.seed = `${hostSeed}:binary`;

	// Setting saved values for binary
	binary.sma = binarySma;
	binary.parentBody = binaryParent;

	// Setting eccentricity
	prng.scope([binary.genData.seed, 'eccentricity'], () => {
		planetGen.setEccentricity(binary);
	});

	const e_min = Math.min(binary.primary.eccentricity, binary.secondary.eccentricity);
	binary.primary.eccentricity = e_min;
	binary.secondary.eccentricity = e_min;

	binaryParent.bodies.push(binary); // Adding the binary to the star's bodies list

	// --- 3. Generating regular moons ---

	// Calculating maximal safe SMA for circumbinary moons.
	const hillSphere = getHillSphere(binary, binaryParent);
	const hillSphere_REarth = hillSphere.as(T.units.Dist.R_Earth);
	const moonSmaMax_REarth = hillSphere_REarth * 0.3;

	// Calculating minimal stable P-type orbit.
	const moonSmaStartOffset = planetSystemGen.getMinimalPTypeOrbit(binary.primary.mass, binary.secondary.mass, binary.primary.sma);
	const moonSmaStartOffset_AU = moonSmaStartOffset.as(T.units.Dist.AU) * settings.planet_orbit_p_type_safety_factor;
	
	// Generating circumbinary moons.
	prng.scope([binary.genData.seed, 'p-moons'], () => {
		generateRegularMoons(settings, binary, moonSmaMax_REarth, moonSmaStartOffset_AU);
	});
	
	// Calculating maximal stable S-type orbit for the primary, then generating moons.
	const moonSmaMax_primary = planetSystemGen.getMaximalSTypeOrbit(binary.primary.mass, binary.secondary.mass, binary.primary.sma);
	const moonSmaMax_primary_REarth = moonSmaMax_primary.as(T.units.Dist.R_Earth);
	prng.scope([binary.primary.genData.seed, 's-moons'], () => {
		generateRegularMoons(settings, binary.primary, moonSmaMax_primary_REarth);
	});

	// Calculating maximal stable S-type orbit for the secondary, then generating moons.
	const moonSmaMax_secondary = planetSystemGen.getMaximalSTypeOrbit(binary.secondary.mass, binary.primary.mass, binary.primary.sma);
	const moonSmaMax_secondary_REarth = moonSmaMax_secondary.as(T.units.Dist.R_Earth);
	prng.scope([binary.secondary.genData.seed, 's-moons'], () => {
		generateRegularMoons(settings, binary.secondary, moonSmaMax_secondary_REarth);
	});
}

/**
 * Attempts to generate regular moons for a planet.
 * 
 * Moons minimal mass threshold is 0.1 M☾, minimal possible moon mass is 0.01 M☾.
 * 
 * @param {T.GeneratorSettings} settings - Generation settings configuration.
 * @param {T.Planet} planet - Current planet.
 * @param {number} moonSmaMax_REarth - Calculated maximal SMA of a moon (planet's Hill sphere fraction).
 * @param {number} moonSmaStartOffset_AU - SMA start offset: 0 for normal moons (default), a calculated minimal P-orbit value for circumbinary moons.
 */
function generateRegularMoons(settings, planet, moonSmaMax_REarth, moonSmaStartOffset_AU = 0) {
	const hostSeed = planet.genData?.seed || 'planet';

	// Mass budget calculation
	const planetMass_MMoon = planet.mass.as(T.units.Mass.M_Moon);
	const planetMassFactor = 0.5 * Math.log10(planet.mass.as(T.units.Mass.M_Earth) + 1);
	const planetRadius_AU = planet.radius.as(T.units.Dist.AU);

	const { moonMasses, moonSmaStart_AU } = prng.scope('budget', () => {
		let massBudget = planetMass_MMoon * planetMassFactor * 1e-4 * utils.randomRangeGaussian(0.7, 1.3);
		if (planet instanceof T.BinaryPlanet)
			massBudget /= 2.5; // A semblance of mass preservation (B1-S-moons + B2-S-moons + P-moons)

		const masses = [];
		const massThreshold = 0.1; // M☾
		while (massBudget >= massThreshold) {
			const moonMass = masses.length === 0 
				// The first moon in the list may be deliberately placed too close to later give rings to the planet.
				// That moon is made smaller, so 2nd and 3rd moons are turning more interesting.
				? massBudget * prng.range(0.1, 0.4) // Minimal mass for the first: budget 0.1 * random 0.1 = 0.01 M☾
				: massBudget * prng.range(0.2, 0.6); // Minimal mass for the rest: budget 0.1 * random 0.2 = 0.02 M☾
			massBudget -= moonMass;
			
			masses.push(moonMass);
		}

		// Picking SMA for the first moon
		const start_AU = planetRadius_AU * (10 ** prng.range(0.25, 1.0));

		return { moonMasses: masses, moonSmaStart_AU: start_AU };
	});

	const moonDisk = planet.type === T.planetTypes.GasGiant && moonMasses.length > 0
		? prng.scope('moon-disk', () => {
			const stellarOrbiter = planet.parentBody instanceof T.BinaryPlanet ? planet.parentBody : planet;
			// The stellar orbit before migration approximates the disk's supply of water ice.
			const formationSma = Math.max(0.01, stellarOrbiter.genData.sma_init_norm ?? planet.genData.sma_norm);
			const stellarSnowLine = consts.PHY_DIST_SNOW_LINE;
			const iceSupply = 1 / (1 + Math.exp((stellarSnowLine - formationSma) / 0.72));
			const iceLineInPlanetRadii = prng.range(10, 30) * utils.clamp(Math.sqrt(stellarSnowLine / formationSma), 0.55, 2.5);
			return { iceLineInPlanetRadii, outerIceFraction: iceSupply * prng.range(0.25, 0.60) };
		})
		: undefined;

	// Chance to loose a moon due to violent collissions in the past
	const moonLossChance = planet.genData.impacts > 0
		? Math.pow(0.5, 1/(0.25 * (planet.genData.impacts + 1)))
		: 0;
	
	const moonSmaMax_AU = new T.Value(moonSmaMax_REarth, T.units.Dist.R_Earth).as(T.units.Dist.AU);

	let sma = moonSmaStart_AU + moonSmaStartOffset_AU;
	for (let i = 0; i < moonMasses.length; i++) {
		sma = prng.scope(['orbit-skip', i], () => planetSystemGen.tryToSkipOrbit(sma));

		if (sma > moonSmaMax_AU)
			break;

		const slotOutcome = prng.scope(['slot-fate', i], () => {
			let moonSma_AU = sma;
			let ejected = false;

			if (prng() < moonLossChance) {
				if (prng() < 0.5)
					ejected = true; // 50% chance: moon "ejects"
				else
					moonSma_AU = 0; // 50% chance: moon "plunges"
			}

			// 25% chance to make a retrograde moon if SMA passed over the half of the limit
			const moonIsRetrograde = (!ejected && sma > (moonSmaMax_AU / 2)) ? prng() < 0.25 : false;

			return { ejected, moonSma_AU, moonIsRetrograde };
		});

		if (slotOutcome.ejected)
			continue;

		const moonSma = new T.Value(slotOutcome.moonSma_AU, T.units.Dist.AU);

		const moonMass_MMoon = moonMasses[i];
		const moonMass = new T.Value(moonMass_MMoon, T.units.Mass.M_Moon);

		const moonDiskIceFraction = moonDisk && !slotOutcome.moonIsRetrograde
			? prng.scope(['disk-ice', i], () => {
				// Use the original slot even if the moon later plunges and becomes rings.
				const orbitInPlanetRadii = sma / planetRadius_AU;
				const condensedFraction = 1 / (1 + (moonDisk.iceLineInPlanetRadii / orbitInPlanetRadii) ** 5);
				const traceIce = 0.0001 * 10 ** prng.range(0, 1.3);
				return Math.min(0.65, traceIce + moonDisk.outerIceFraction * condensedFraction * prng.range(0.7, 1.15));
			})
			: undefined;

		const moonSeed = `${hostSeed}:moon:${i}`;
		const moon = prng.scope(moonSeed, () =>
			planetGen.generatePlanet(settings, planet, moonSma, 
				{ 
					seed: moonSeed,
					isMoon: true,
					mass: moonMass,
					retrograde: slotOutcome.moonIsRetrograde,
					moonType: T.moonTypes.Regular,
					moonDiskIceFraction,
				}
			)
		);
		planet.bodies.push(moon);

		sma = prng.scope(['orbit-next', i], () => planetSystemGen.getNextOrbit(sma));
	}
	
	// Destroying moons within the Roche limit and turning them into rings.
	for (let i = planet.bodies.length-1; i >= 0; i--) {
		const moon = planet.bodies[i];
		const rocheLimit = getRocheLimit(planet, moon);

		const moonSma_km = moon.sma.as(T.units.Dist.km);
		const rocheLimit_km = rocheLimit.as(T.units.Dist.km);

		if (moonSma_km <= rocheLimit_km) {
			if (planet instanceof T.BinaryPlanet === false) {
				planet.rings.push(new T.RingSystem(
					new T.Value(planet.radius.value * 1.2, planet.radius.unit), 
					rocheLimit, 
					moon.mass, 
					moon.core.composition.ice
				));
			}
			planet.bodies.splice(i, 1);
		}
	}
}

/**
 * Samples the surviving satellites and debris of one post-impact disk.
 * 
 * @param {T.GeneratorSettings} settings - Generation settings configuration.
 * @param {T.Planet} planet - Current planet.
 * @param {number} outerLimit_REarth - Outer edge of the stable region at planetary periapsis.
 */
function generateImpactMoons(settings, planet, outerLimit_REarth) {
	const hostSeed = planet.genData?.seed || 'planet';
	const planetMass = planet.mass.as(T.units.Mass.M_Earth);
	const planetRadius = planet.radius.as(T.units.Dist.R_Earth);
	if (outerLimit_REarth <= planetRadius)
		return;

	const minSmaRangeRatio = 4;

	// The disk regimes and accretion efficiencies are generator parameters.
	const lightDiskChance = 0.20;
	const { lightDisk, moonMasses } = prng.scope('disk', () => {
		const lightDisk = prng() < lightDiskChance;
		if (!lightDisk) {
			const diskMass = planetMass * prng.range(0.02, 0.06);
			return { lightDisk, moonMasses: [diskMass / 3] };
		}

		const diskMass = planetMass * 10 ** prng.range(-5, -2);
		const satelliteMass = diskMass * 10 ** prng.range(-3, -0.5);
		const innerMass = satelliteMass * prng.range(0.15, 0.85);
		return { lightDisk, moonMasses: [innerMass, satelliteMass - innerMass] };
	});

	// The aggregate impact count is a proxy for later disruption.
	const moonLossChance = 1 - Math.exp(-0.5 * (planet.genData.impacts - 1));
	const candidates = [];
	let ringMass = 0;
	let ringIceMass = 0;
	let ringOuter = outerLimit_REarth;
	for (const [index, mass] of moonMasses.entries()) {
		const fate = prng.scope(['fate', index], () => {
			if (prng() >= moonLossChance)
				return 'survives';
			return prng() < 0.75 ? 'ejected' : 'disrupted';
		});
		if (fate === 'ejected')
			continue;

		// Properties at a provisional orbit give the density and eccentricity needed for placement.
		const moonSeed = index === 0 ? `${hostSeed}:impact-moon` : `${hostSeed}:impact-moon:${index}`;
		const moon = prng.scope(moonSeed, () =>
			planetGen.generatePlanet(settings, planet, new T.Value(3 * planetRadius, T.units.Dist.R_Earth), {
				seed: moonSeed,
				isMoon: true,
				mass: new T.Value(mass, T.units.Mass.M_Earth),
				retrograde: false,
				moonType: T.moonTypes.Impact,
			})
		);
		const rocheLimit = getRocheLimit(planet, moon).as(T.units.Dist.R_Earth);
		const minPeriapsis = Math.max(1.03 * rocheLimit, planetRadius + moon.radius.as(T.units.Dist.R_Earth));
		const smaMin = minPeriapsis / (1 - moon.eccentricity);
		const smaMax = outerLimit_REarth / (1 + moon.eccentricity);
		if (fate === 'disrupted' || smaMax < minSmaRangeRatio * smaMin) {
			ringMass += mass;
			ringIceMass += mass * moon.core.composition.ice;
			ringOuter = Math.min(ringOuter, rocheLimit);
		}
		else {
			candidates.push({ moon, smaMin, smaMax });
		}
	}

	if (candidates.length === 2) {
		const [inner, outer] = candidates;
		const pairMass = inner.moon.mass.as(T.units.Mass.M_Earth) + outer.moon.mass.as(T.units.Mass.M_Earth);
		// Leave five mutual Hill radii between the inner apoapsis and outer periapsis.
		const halfHillGap = 2.5 * Math.cbrt(pairMass / (3 * planetMass));
		const hillRatio = (1 + inner.moon.eccentricity + halfHillGap) / (1 - outer.moon.eccentricity - halfHillGap);
		const orbitRatio = Math.max(1.25, hillRatio);
		const innerMax = Math.min(inner.smaMax, outer.smaMax / orbitRatio);
		if (innerMax > inner.smaMin) {
			inner.smaMax = innerMax;
			outer.minOrbitRatio = orbitRatio;
		}
		else {
			candidates.pop();
		}
	}

	let previousSma = 0;
	for (const { moon, smaMin, smaMax, minOrbitRatio = 1 } of candidates) {
		const min = Math.max(smaMin, previousSma * minOrbitRatio);
		// Keep light-disk moons close rather than spreading them across the entire Hill region.
		const sma = prng.scope([moon.genData.seed, 'placement'], () => lightDisk
			? min * prng.range(1, Math.min(2, smaMax / min))
			: utils.randomRangeGaussian(min, smaMax));
		moon.sma = new T.Value(sma, T.units.Dist.R_Earth);
		prng.scope(moon.genData.seed, () => planetGen.planetGeneration_Stage2(moon));
		planet.bodies.push(moon);
		ringOuter = Math.min(ringOuter, sma * (1 - moon.eccentricity));
		previousSma = sma;
	}

	const ringInner = 1.2 * planetRadius;
	if (ringMass > 0 && ringOuter > ringInner) {
		planet.rings.push(new T.RingSystem(
			new T.Value(ringInner, T.units.Dist.R_Earth),
			new T.Value(ringOuter, T.units.Dist.R_Earth),
			new T.Value(ringMass, T.units.Mass.M_Earth),
			ringIceMass / ringMass
		));
	}
}
