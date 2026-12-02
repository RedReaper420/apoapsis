
import prng from "../utils/prng.js";
import * as utils from "../utils/utils.js";
import * as T from "../data/types.js";
import consts from "../data/consts.js";

const GIANT_MASS = 60; // M⊕, mass threshold above which a planet is being accounted for activating the Grand Tack.

/**
 * Simulates multi-body planetary migration and dynamic scattering within a decaying protoplanetary gas disk.
 * Modifies orbits, handles planetary collisions, and ejects unstable bodies.
 * 
 * @param {T.GeneratorSettings} settings - Generation settings configuration.
 * @param {Array<T.Star|T.BinaryStar>} starsArray - List of tracking stars in the generated cluster.
 */
export function simulateMigration(settings, starsArray) {
	// --- 1. Unit standardization ---
	starsArray.forEach(star => { 
		star.bodies.forEach(body => { 
			if (body instanceof T.Planet) {
				body.sma.convertTo(T.units.Dist.AU);
				body.mass.convertTo(T.units.Mass.M_Earth);
			}
		}); 
	});

	// --- 2. Protoplanetary disk parameters configuration ---
	const TIME_STEP_YEARS = 10000; // Δt step size
	const diskLifetimeYears = new T.Value(5, T.units.Time.My).as(T.units.Time.y); // 5 Myr lifespan
	
	// --- 3. Discrete migration simulation engine ---
	starsArray.forEach(star => {
		const starId = star.genId || 'star:primary:A';

		prng.scope([starId, 'migration'], () => {
			// Base disk gas density scaled by metallicity and natural variance
			const { initialDiskDensity, canActivateGrandTack } = prng.scope('disk-init', () => ({
				initialDiskDensity: 1 * Math.pow(10, star.metallicity * 0.2) * Math.pow(10, utils.randomRangeGaussian(-0.5, 0.5)),
				canActivateGrandTack: prng() < settings.planet_orbit_migration_grand_tack_chance,
			}));
			
			// Dedicated per-planet step PRNGs so adding/removing a planet does not shift migration jitter of other planets
			const planetRngMap = new WeakMap();
			star.bodies.forEach((body, idx) => {
				if (body instanceof T.Planet) {
					const pSeed = body.genData?.seed || `${starId}:planet:${idx}`;
					planetRngMap.set(body, prng.fork(pSeed, 'mig-step'));
				}
			});

			let activeGiantsCount = 0;
			let isGrandTackTriggered = false;
			
			const starAgeYears = star.age.as(T.units.Time.y);
			const totalDiscreteSteps = Math.round(Math.min(diskLifetimeYears, starAgeYears) / TIME_STEP_YEARS);

			for (let step = 0; step < totalDiscreteSteps; step++) {
				// Exponential gas dispersion over time
				const currentDiskDensity = initialDiskDensity * Math.exp(-5 * step / totalDiscreteSteps);
				activeGiantsCount = 0; 

				for (let i = 0; i < star.bodies.length; i++) {
					const planet = star.bodies[i];

					if (!(planet instanceof T.Planet))
						continue;

					if ((planet.genData.status === T.migrationStatus.Ejected) ||
						(planet.genData.status === T.migrationStatus.Merged))
						continue;

					// 3.1. Compute and apply disk forces
					applyMigration(
						settings,
						planet,
						currentDiskDensity,
						TIME_STEP_YEARS,
						isGrandTackTriggered,
						planetRngMap.get(planet) || prng
					);

					// 3.2. Proximity encounters validation & resolution
					if (i !== (star.bodies.length - 1)) {
						let validNextPlanet = null;
						
						for (let n = i + 1; n < star.bodies.length; n++) {
							const candidatePlanet = star.bodies[n];

							if (!(candidatePlanet instanceof T.Planet))
								continue;

							if ((candidatePlanet.genData.status === T.migrationStatus.Ejected) ||
								(candidatePlanet.genData.status === T.migrationStatus.Merged))
								continue;

							validNextPlanet = candidatePlanet;
							break;
						}

						if (validNextPlanet !== null) {
							const isLastSimulationStep = step === (totalDiscreteSteps - 1);
							resolveCloseEncounter(
								settings,
								planet,
								validNextPlanet,
								star,
								isLastSimulationStep,
								step,
								planetRngMap
							);
						}
					}
					
					// 3.3. Track active giant planets (>= 60 Earth masses)
					if ( (planet.genData.status === T.migrationStatus.Still) && (planet.mass.value >= GIANT_MASS) ) {
						activeGiantsCount++;
					}
				}

				// 3.4. Evaluate the Grand Tack
				if (canActivateGrandTack && !isGrandTackTriggered) {
					if (activeGiantsCount >= 2 && step >= (totalDiscreteSteps / 2)) {
						isGrandTackTriggered = true;
					}
				}

				// 3.5. Re-index bodies by orbits distance Post-Step
				star.bodies.sort((bodyA, bodyB) => {
					const distanceA = bodyA.sma.as(T.units.Dist.m);
					const distanceB = bodyB.sma.as(T.units.Dist.m);
					return distanceA - distanceB;
				}); 
			}
		});
	});

	// --- 4. Post-simulation pipeline & data refactoring ---
	starsArray.forEach(star => {
		// 4.1. Purge Discarded/Ejected bodies from arrays
		for (let i = star.bodies.length - 1; i >= 0; i--) {
			if (!(star.bodies[i] instanceof T.Planet))
				continue;

			if (star.bodies[i].genData.status !== T.migrationStatus.Still) {
				star.bodies.splice(i, 1);
				continue;
			}

			const rocheLimit = getRocheLimit(star, star.bodies[i]).as(T.units.Dist.AU);
			if (star.bodies[i].sma.as(T.units.Dist.AU) <= rocheLimit) {
				star.bodies.splice(i, 1);
				continue;
			}
		}

		// 4.2. Recalculate relative orbital neighbors
		for (let i = 0; i < star.bodies.length; i++) {
			if (!(star.bodies[i] instanceof T.Planet))
				continue;

			star.bodies[i].genData.neighborPrev = i > 0 ? star.bodies[i - 1] : null;
			star.bodies[i].genData.neighborNext = i < (star.bodies.length - 1) ? star.bodies[i + 1] : null;
		}
	});
}

/**
 * Applies orbital migration forces (Type I / Type II) to a single planet over a time step.
 * 
 * @param {T.GeneratorSettings} settings - Generation configuration settings.
 * @param {T.Planet} planet - The target planet undergoing migration.
 * @param {number} diskDensity - The current density of the protoplanetary gas disk.
 * @param {number} timeStepYears - Time step duration in years (Δt).
 * @param {boolean} isGrandTackActive - Flag indicating if Jupiter/Saturn-like outward migration is triggered.
 */
function applyMigration(settings, planet, diskDensity, timeStepYears, isGrandTackActive, planetRng = prng) {
	// Scaled migration constants
	const TYPE_1_COEFF = settings.planet_orbit_migration_type_1_coeff * 1e-7;
	const TYPE_2_COEFF = settings.planet_orbit_migration_type_2_coeff * 1e-7;
	const INNER_DISK_EDGE_AU = 0.04; // Inside boundary normalized to Solar units (AU☉)
	
	let migrationRate = 0;

	// Calculate base rates (negative indicates inward migration toward the star)
	const type1Rate = settings.planet_orbit_migration_type_1_enabled 
		? -TYPE_1_COEFF * diskDensity * planet.mass.value * timeStepYears 
		: 0;
		
	const type2Rate = settings.planet_orbit_migration_type_2_enabled 
		? -TYPE_2_COEFF * diskDensity * timeStepYears 
		: 0;

	if ( (planet.mass.value >= GIANT_MASS) && isGrandTackActive ) {
		// Outward hydrodynamic resonance movement for gas giants during Grand Tack phase
		migrationRate = -0.75 * type2Rate;
	}
	else {
		const MASS_THRESHOLD_TYPE_1 = 15; // Planets under 15 M⊕ are strictly Type I

		if (settings.planet_orbit_migration_interpolated) {
			const MASS_THRESHOLD_TYPE_2 = 120; // Planets over 120 M⊕ (~0.4 M♃) are strictly Type II
			
			const migrationTypeRatio = utils.clamp(
				planet.mass.value - MASS_THRESHOLD_TYPE_1, 
				0, 
				MASS_THRESHOLD_TYPE_2 - MASS_THRESHOLD_TYPE_1
			) / (MASS_THRESHOLD_TYPE_2 - MASS_THRESHOLD_TYPE_1);
			
			// Linear interpolation between migration regimes
			migrationRate = type1Rate * (1 - migrationTypeRatio) + type2Rate * migrationTypeRatio;
		}
		else {
			// Abrupt migration regime switch if interpolation is disabled
			migrationRate = planet.mass.value <= MASS_THRESHOLD_TYPE_1 ? type1Rate : type2Rate;
		}
	}
	
	// Apply random physical perturbation and scale with stellar luminosity factor
	const stellarLuminosityFactor = Math.sqrt(planet.parentBody.luminosity);
	const distanceFactor = 1 - Math.exp(-5 * planet.sma.value / stellarLuminosityFactor);
	migrationRate *= planetRng.range(0.8, 1.2) * stellarLuminosityFactor * distanceFactor;
	
	planet.sma.value += migrationRate;
	
	// Establish structural inner boundary check to halt extreme inward migration
	// Inner edge being randomly wobbly enables the existance of super hot planets (reaching 1400K)
	const dynamicInnerEdge = planet.genData.sma_min + (INNER_DISK_EDGE_AU * stellarLuminosityFactor * utils.randomRangeGaussian(0.85, 1.15, planetRng));
	planet.sma.value = utils.clamp(planet.sma.value, dynamicInnerEdge, planet.genData.sma_max);
}

/**
 * Resolves close gravitational encounters, leading to mergers, ejections, or orbital shifts.
 * 
 * @param {T.GeneratorSettings} settings - Context generation configuration.
 * @param {T.Planet} planet - The primary interacting planet.
 * @param {T.Planet} nextPlanet - The adjacent encountering planet.
 * @param {T.Star|T.BinaryStar} star - Host center of gravity.
 * @param {boolean} isFinalStep - True if this is the final discrete simulation step.
 */
function resolveCloseEncounter(settings, planet, nextPlanet, star, isFinalStep, step = 0, planetRngMap = undefined) {
	const mutualHillSphere = getMutualHillSphere(planet, nextPlanet, star);
	const orbitalDistanceAU = Math.abs(planet.sma.as(T.units.Dist.m) - nextPlanet.sma.as(T.units.Dist.m));
	const k = orbitalDistanceAU / mutualHillSphere.as(T.units.Dist.m);
	
	if (k > settings.planet_orbit_migration_hill_safety_factor)
		return;

	const seedA = planet.genData?.seed || 'pA';
	const seedB = nextPlanet.genData?.seed || 'pB';
	const pairKey = seedA < seedB ? `${seedA}+${seedB}` : `${seedB}+${seedA}`;

	prng.scope(['encounter', pairKey, step], () => {
		const massRatio = planet.mass.as(T.units.Mass.M_Earth) / nextPlanet.mass.as(T.units.Mass.M_Earth);
		
		const outcomeRoll = prng();
		const OUTCOME_MERGE = 'Merge';
		const OUTCOME_EJECT = 'Eject';
		const OUTCOME_SHIFT = 'Shift';
		let determinedOutcome = OUTCOME_SHIFT;

		if (!isFinalStep) {
			if		(outcomeRoll < 0.2)	determinedOutcome = OUTCOME_MERGE; // 20% Merging
			else if (outcomeRoll < 0.5) determinedOutcome = OUTCOME_EJECT; // 30% Ejection
			else						determinedOutcome = OUTCOME_SHIFT; // 50% Scattering
		}
		else {
			// Forced catastrophic finalization on the last step to ensure long-term system stability
			determinedOutcome = outcomeRoll < 0.5 ? OUTCOME_MERGE : OUTCOME_EJECT;
		}

		switch (determinedOutcome) {
			case OUTCOME_MERGE:
				mergePlanets(planet, nextPlanet, planetRngMap);
				break;

			case OUTCOME_EJECT:
				if (massRatio < 1) {
					// Recipient is lighter: 'planet' gets ejected, 'nextPlanet' undergoes a minor compensatory shift
					if (!isFinalStep) {
						nextPlanet.sma.value *= prng.range(Math.pow(0.9, massRatio), Math.pow(1.1, massRatio)); 
					}
					else {
						nextPlanet.sma.value = prng.range(planet.sma.value, nextPlanet.sma.value);
					}
					planet.genData.status = T.migrationStatus.Ejected;
					planet.sma = new T.Value(Infinity, T.units.Dist.AU);
						
				} else {
					// Recipient is heavier: 'nextPlanet' gets ejected, 'planet' shifts
					if (!isFinalStep) {
						planet.sma.value *= prng.range(Math.pow(0.9, 1 / massRatio), Math.pow(1.1, 1 / massRatio)); 
					}
					else {
						planet.sma.value = prng.range(planet.sma.value, nextPlanet.sma.value);
					}
					nextPlanet.genData.status = T.migrationStatus.Ejected;
					nextPlanet.sma = new T.Value(Infinity, T.units.Dist.AU);
				}
				break;

			case OUTCOME_SHIFT:
				// Orbital scattering dynamics based on mass ratios
				if (massRatio < 1) {
					planet.sma.value *= prng.range(Math.pow(0.7, 1 - massRatio), Math.pow(1.3, 1 - massRatio));
					nextPlanet.sma.value *= prng.range(Math.pow(0.7, massRatio), Math.pow(1.3, massRatio));
				}
				else {
					planet.sma.value *= prng.range(Math.pow(0.7, 1 / massRatio), Math.pow(1.3, 1 / massRatio));
					nextPlanet.sma.value *= prng.range(Math.pow(0.7, 1 - (1 / massRatio)), Math.pow(1.3, 1 - (1 / massRatio)));
				}
				break;
		}
	});
}

/**
 * Calculates the mutual Hill sphere radius between two adjacent planetary bodies.
 * 
 * @param {T.Planet} planet1 - First planetary body.
 * @param {T.Planet} planet2 - Second planetary body.
 * @param {T.Star|T.BinaryStar} star - The host stellar system gravitational center.
 * 
 * @returns {T.Value} The mutual Hill radius (unit: `Dist`).
 */
function getMutualHillSphere(planet1, planet2, star) {
	const sma1Meters = planet1.sma.as(T.units.Dist.m);
	const sma2Meters = planet2.sma.as(T.units.Dist.m);
	const mass1Kg = planet1.mass.as(T.units.Mass.kg);
	const mass2Kg = planet2.mass.as(T.units.Mass.kg);
	const starMassKg = star.mass.as(T.units.Mass.kg);

	// Mass-weighted average semi-major axis
	//const weightedAverageSma = (sma1Meters * mass1Kg + sma2Meters * mass2Kg) / (mass1Kg + mass2Kg);
	const smaAverage = (sma1Meters + sma2Meters) / 2;
	const hillRadiusMeters = smaAverage * Math.pow((mass1Kg + mass2Kg) / (3 * starMassKg), 1 / 3);
	
	return new T.Value(hillRadiusMeters, T.units.Dist.m);
}

/**
 * Physically merges a companion planet (donor) into a target planet (recipient).
 * 
 * @param {T.Planet} recipient - The surviving planet absorbing the mass.
 * @param {T.Planet} donor - The consumed planet being destroyed.
 */
function mergePlanets(recipient, donor, planetRngMap = undefined) {
	// If donor is more massive than recipient, preserve the dominant body's seed & name identity
	if (donor.mass.value > recipient.mass.value) {
		if (donor.genData?.seed) {
			recipient.genData.seed = donor.genData.seed;
		}
		recipient.name = donor.name;
		if (planetRngMap && planetRngMap.has(donor)) {
			planetRngMap.set(recipient, planetRngMap.get(donor));
		}
	}

	// Conservation of momentum approximation for Semi-Major Axis
	recipient.sma.value = (recipient.sma.value * recipient.mass.value + donor.sma.value * donor.mass.value) / (recipient.mass.value + donor.mass.value);
	recipient.genData.impacts += donor.genData.impacts + 1;

	// --- Core Composition Merge ---
	recipient.core.mass.convertTo(T.units.Mass.M_Earth);
	donor.core.mass.convertTo(T.units.Mass.M_Earth);

	const recipientCoreMass = recipient.core.mass.value;
	const donorCoreMass = donor.core.mass.value;

	const coreCoeff = 0.9; // 90% of core mass will remain
	const combinedCoreMass = recipientCoreMass + donorCoreMass;

	// Composition fractions are mass-weighted using the pre-loss mass so that they still sum to 1.
	recipient.core.composition.iron = (recipient.core.composition.iron * recipientCoreMass + donor.core.composition.iron * donorCoreMass) / combinedCoreMass;
	recipient.core.composition.rock = (recipient.core.composition.rock * recipientCoreMass + donor.core.composition.rock * donorCoreMass) / combinedCoreMass;
	recipient.core.composition.ice = (recipient.core.composition.ice * recipientCoreMass + donor.core.composition.ice * donorCoreMass) / combinedCoreMass;

	recipient.core.mass.value = combinedCoreMass * coreCoeff;

	// --- Volatile Envelope Merge ---
	recipient.envelope.mass.convertTo(T.units.Mass.M_Earth);
	donor.envelope.mass.convertTo(T.units.Mass.M_Earth);

	const recipientEnvMass = recipient.envelope.mass.value;
	const donorEnvMass = donor.envelope.mass.value;
	
	const combinedEnvMass = recipientEnvMass + donorEnvMass;
	recipient.envelope.mass.value = combinedEnvMass;

	if (combinedEnvMass > 0) { // Envelope was there initially or was acquired just now
		const gasCoeff = prng.range(0.65, 0.85); // 65%-85% of gas will remain

		// Calculating new composition fractions before losing any gas
		const gasMass = recipient.envelope.composition.gas * recipientEnvMass + donor.envelope.composition.gas * donorEnvMass;
		const lostGas = gasMass * (1 - gasCoeff);

		recipient.envelope.mass.value = combinedEnvMass - lostGas;
		recipient.envelope.composition.gas = (gasMass - lostGas) / recipient.envelope.mass.value;
		recipient.envelope.composition.ice = 1 - recipient.envelope.composition.gas;
	}
	else { // Both bodies had no envelope
		recipient.envelope.composition.gas = 0;
		recipient.envelope.composition.ice = 0;
	}

	// --- Planet Taxonomy Re-evaluation ---
	recipient.mass.value = recipient.core.mass.value + recipient.envelope.mass.value;

	if (recipient.envelope.mass.value === 0) {
		recipient.type = T.planetTypes.Terrestrial;
	}
	else {
		if (recipient.mass.value >= consts.DEF_BROWN_DWARF_MASS_THRESHOLD) {
			recipient.type = T.planetTypes.BrownDwarf;
		}
		else if (recipient.mass.value < consts.DEF_SUB_NEPTUNE_MASS_THRESHOLD) {
			recipient.type = (recipient.envelope.composition.gas < 0.5)
				? T.planetTypes.MiniNeptune
				: T.planetTypes.GasDwarf;
		}
		else {
			recipient.type = (recipient.envelope.composition.gas < 0.5)
				? T.planetTypes.IceGiant
				: T.planetTypes.GasGiant;
		}
	}

	// --- Setting donor's status to be purged ---
	donor.genData.status = T.migrationStatus.Merged;
	donor.sma = new T.Value(Infinity, T.units.Dist.AU);
}

/**
 * Calculates planet's Roche limit.
 * 
 * @param {T.Planet} star - Current star hosting a planet.
 * @param {T.Planet} planet - Current planet orbiting the star.
 * 
 * @returns {T.Value} Roche limit (unit: `Dist`)
 */
function getRocheLimit(star, planet) {
	const r_s = star.radius.as(T.units.Dist.m);
	const rho_s = star.density.as(T.units.Dens.g_cm3);
	const rho_p = planet.density.as(T.units.Dens.g_cm3);

	const R = 2.44 * r_s * Math.pow(rho_s / rho_p, 1/3);
	return new T.Value(R, T.units.Dist.m);
}
