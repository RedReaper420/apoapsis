
import "../dependencies/cycle.js";

import eventBus from "../dependencies/event-bus.js";
import events from "../data/events.js";

import prng from "../utils/prng.js";
import * as utils from "../utils/utils.js";
import * as T from "../data/types.js";
import consts from "../data/consts.js";
import { compileBuilderFilter } from "../data/filter-builder.js";
import { readBuilderFilter } from "../ui/filter-builder.js";

import * as starSystemGen from "./star-system-gen.js";
import * as planetSystemGen from "./planet-system-gen.js";
import * as migrationSim from "./migration-sim.js";
import * as planetGen from "./planet-gen.js";
import * as moonSystemGen from "./moon-system-gen.js";
import { getEyeballOcean } from "./terrestrial/ocean.js";

const seedInput = document.getElementById('gen_seed');

class SystemGenerator {
	constructor(
		settings = new T.GeneratorSettings()
	) {
		this.settings = settings;

		// Fallback seed generation setup
		this.fallbackSeed = typeof window.crypto?.randomUUID !== 'function';
		if (this.fallbackSeed)
			console.warn('Unable to generate seeds normally, switching to fallback method.');

		// Cycling symbols in the UI after each generation for feedback
		this.feedback = ['🔺', '🟡', '🔷'];
		this.feedbackId = 0;

		this.#subscribe();
	}

	generate(seedOverride = undefined) {
		this.system = this.#generateSystem(this.settings, seedOverride);
	}

	#generateSystem(settings, seedOverride) {
		const generateSeed = () => { 
			return !this.fallbackSeed 
				? window.crypto.randomUUID() 
				: utils.generateFallbackSeed();
		}

		settings.seed = seedOverride ?? (settings.seed_user || generateSeed());
		prng.seed(settings.seed);
		const system = new T.System(settings);

		/** @type {Array<T.Star|T.BinaryStar>} */
		const stars = []; // Single stars and binary stars list

		// Generating the primary single/binary star
		starSystemGen.generateStarFormation(system, null, stars, 'star:primary');

		// Generating the secondary single/binary star on a wide orbit
		const hasWideBinary = prng.scope('star:wide-binary-decision', () =>
			starSystemGen.decideStarBinary(settings.star_binary_chance)
		);
		if (hasWideBinary)
			starSystemGen.generateStarFormation(system, system.bodies[0], stars, 'star:secondary');

		// Planets generation around single stars and binaries
		stars.forEach(star => {
			planetSystemGen.generatePlanets(star, settings);
		});

		// Making the star list correctly include binary components after generating planets
		stars.forEach(star => {
			if (star instanceof T.BinaryStar) {
				stars.push(star.primary);
				stars.push(star.secondary);
			}
		});

		// Assigning a system type
		let starsCount = 0;
		stars.forEach(star => {
			starsCount += star instanceof T.Star ? 1 : 0;
		})
		switch (starsCount) {
			case 1: system.type = T.systemTypes.Single; break;
			case 2: system.type = T.systemTypes.Binary; break;
			case 3: system.type = T.systemTypes.Triple; break;
			case 4: system.type = T.systemTypes.Quadruple; break;
		}

		// Migration simulation
		migrationSim.simulateMigration(settings, stars);

		// Performing stage 2 generation for main planets and generating moons for them
		stars.forEach(star => {
			for (let i = star.bodies.length-1; i >= 0; i--) {
				const body = star.bodies[i]
				if ((body instanceof T.Star) || (body instanceof T.Binary))
					continue;

				planetGen.planetGeneration_Stage2(body);
				moonSystemGen.generateMoons(settings, body);
			}
		});

		// Resorting bodies after adding binary planets
		stars.forEach(star => {
			star.bodies.sort((bodyA, bodyB) => {
				const distanceA = bodyA.sma.as(T.units.Dist.m);
				const distanceB = bodyB.sma.as(T.units.Dist.m);
				return distanceA - distanceB;
			}); 
		});

		const getBodySeed = (body) => body?.genData?.seed || body?.genId || body?.name || 'body';

		// Finalize stellar eccentricities before planets use them for orbital irradiation.
		for (const star of stars) {
			const host = star.parentBody;
			if (host instanceof T.BinaryStar && (star === host.primary || star === host.secondary)) continue;
			const seed = getBodySeed(star);
			prng.scope([seed, 'eccentricity'], () => planetGen.setEccentricity(star));
			if (star instanceof T.BinaryStar) {
				const eccentricity = prng.scope([seed, 'binary-eccentricity'], () => 0.15 * prng());
				star.primary.eccentricity = eccentricity;
				star.secondary.eccentricity = eccentricity;
			}
		}

		// Performing stage 3 generation for all planetary bodies
		const finishGeneration = (/** @type {T.BinaryPlanet|T.BinaryStar|T.Planet|T.Star} */ body) => {
			// Generation order "Binary components -> Children" is deliberate.
			// Reason: children are taking magnetosphere values of their parents.

			// Recursive calls
			if (body instanceof T.Binary) {
				finishGeneration(body.primary);
				finishGeneration(body.secondary);
			}

			// ---
			const bodySeed = getBodySeed(body);

			body.orbit.a = body.sma.as(T.units.Dist.m);
			body.orbit.calculateMeanMotion(body);
			prng.scope([bodySeed, 'orbit-angles'], () => {
				body.orbit.w = 2 * Math.PI * prng();
				body.orbit.M0 = 2 * Math.PI * prng();
			});
			
			if (body instanceof T.Planet) {
				planetGen.planetGeneration_Stage3(settings, body);
				
				if (body.genData.retrograde === true) {
					body.orbit.i = (body.orbit.i + Math.PI) % (2 * Math.PI);
				}
			}

			body.orbit.e = body.eccentricity;

			if (body instanceof T.Binary) {
				// Setting correct distances for binary components from its barycenter.
				// For other bodies that detail is ignored.
				const mass1 = body.primary.mass.as(T.units.Mass.kg);
				const mass2 = body.secondary.mass.as(T.units.Mass.kg);

				const primary = mass1 >= mass2 ? body.primary : body.secondary;
				const secondary = mass1 < mass2 ? body.primary : body.secondary;
				
				const r1 = primary.orbit.a / (1 + mass1 / mass2);
				const r2 = secondary.orbit.a - r1;

				primary.orbit.a = r1;
				secondary.orbit.a = r2;

				// Setting the correct orbits for binary components.
				secondary.orbit.w = (primary.orbit.w + Math.PI) % (2 * Math.PI);
				secondary.orbit.M0 = primary.orbit.M0;
			}

			// ---

			// Recursive calls
			body.bodies.forEach(child => { 
				finishGeneration(child) 
			});
		};
		system.bodies.forEach(body => { finishGeneration(body) });

		const calculateOrbitalPeriodAndSpeed = (/** @type {T.BinaryPlanet|T.BinaryStar|T.Planet|T.Star} */ body) => {
			if (body.parentBody !== null) {
				const a = body.sma.as(T.units.Dist.m);
				body.orbitalPeriod = planetGen.calculateOrbitalPeriod(body);
				const orbitalSpeed = (2 * Math.PI * a) / body.orbitalPeriod.as(T.units.Time.s);
				body.orbitalSpeed = new T.Value(orbitalSpeed, T.units.Spd.m_s);
			}

			if (body instanceof T.Binary) {
				calculateOrbitalPeriodAndSpeed(body.primary);
				calculateOrbitalPeriodAndSpeed(body.secondary);
			}
			body.bodies.forEach(child => { 
				calculateOrbitalPeriodAndSpeed(child) 
			});
		}
		system.bodies.forEach(body => { calculateOrbitalPeriodAndSpeed(body) });

		const calculateSynodicDaysAndMinMaxTemps = (/** @type {T.BinaryPlanet|T.BinaryStar|T.Planet|T.Star} */ body) => {
			if (!(body instanceof T.Binary)) {
				if (body instanceof T.Planet) {
					body.synodicDay = planetGen.calculateSynodicDay(body);
					planetGen.setMinMaxTemperature(body);
				}
			} 

			if (body instanceof T.Binary) {
				calculateSynodicDaysAndMinMaxTemps(body.primary);
				calculateSynodicDaysAndMinMaxTemps(body.secondary);
			}
			body.bodies.forEach(child => { 
				calculateSynodicDaysAndMinMaxTemps(child) 
			});
		}
		system.bodies.forEach(body => { calculateSynodicDaysAndMinMaxTemps(body) });

		// Assigning 3D orbital orientation (inclination & longitude of ascending node)
		// after all physical generation passes so seed determinism of physical properties is preserved.
		const assign3DOrbitalElements = (/** @type {T.BinaryPlanet|T.BinaryStar|T.Planet|T.Star} */ body) => {
			const bodySeed = getBodySeed(body);

			if (body.parentBody !== null) {
				const isBinaryComponent = (body.parentBody instanceof T.Binary) &&
					(body.parentBody.primary === body || body.parentBody.secondary === body);

				if (!isBinaryComponent) {
					const orbitSeed = body.genData?.moonType === T.moonTypes.Impact
						? [getBodySeed(body.parentBody), 'impact-disk-orbit3d']
						: [bodySeed, 'orbit3d'];
					prng.scope(orbitSeed, () => {
						body.orbit.Omega = 2 * Math.PI * prng();

						let incDeg = 0;
						if (body instanceof T.Star || body instanceof T.BinaryStar) {
							// Wide stellar companions can have noticeable mutual inclinations
							incDeg = Math.abs(utils.gaussianRandom(0, 8.0)) + 2.0 * prng();
						}
						else if (body instanceof T.Planet) {
							if (body.genData?.isMoon) {
								if (body.genData.retrograde) {
									// Captured retrograde moons have higher inclinations (relative to 180 deg)
									incDeg = 180 - (Math.abs(utils.gaussianRandom(12, 10)) + 2.0 * prng());
								}
								else {
									incDeg = Math.abs(utils.gaussianRandom(0, 1.2)) + 0.1 * prng();
								}
							}
							else {
								// Planets around stars: small mutual inclination, boosted by eccentricity and impacts
								const impactBoost = (body.genData?.impacts ?? 0) * 1.2;
								const eccBoost = (body.orbit.e ?? 0) * 15.0;
								incDeg = Math.abs(utils.gaussianRandom(0, 1.5 + impactBoost + eccBoost)) + 0.15 * prng();
								if (body.genData?.retrograde) {
									incDeg = 180 - incDeg;
								}
							}
						}
						else if (body instanceof T.BinaryPlanet) {
							const eccBoost = (body.orbit.e ?? 0) * 12.0;
							incDeg = Math.abs(utils.gaussianRandom(0, 1.8 + eccBoost)) + 0.2 * prng();
						}

						body.orbit.i = incDeg * (Math.PI / 180);
					});
				}
			}

			const orbitNormal = utils.getOrbitNormal(body);
			body.rotationAxis = utils.calculateRotationAxis(
				body.axialTilt ?? 0,
				body.axialTiltAzimuth ?? 0,
				orbitNormal
			);

			if (body instanceof T.Binary) {
				prng.scope([bodySeed, 'binary-orbit3d'], () => {
					const binOmega = 2 * Math.PI * prng();
					const binIncDeg = (body instanceof T.BinaryStar)
						? Math.abs(utils.gaussianRandom(0, 3.5))
						: Math.abs(utils.gaussianRandom(0, 2.0));
					const binInc = binIncDeg * (Math.PI / 180);

					body.primary.orbit.Omega = binOmega;
					body.secondary.orbit.Omega = binOmega;
					body.primary.orbit.i = binInc;
					body.secondary.orbit.i = binInc;
				});

				assign3DOrbitalElements(body.primary);
				assign3DOrbitalElements(body.secondary);
			}

			body.bodies.forEach(child => {
				assign3DOrbitalElements(child);
			});
		};
		system.bodies.forEach(body => { assign3DOrbitalElements(body) });
		return system;
	}

	async startGeneration() {
		if (this._generating)
			return;
		this._generating = true;

		const genStatus = document.getElementById('genStatus');
		const generateButton = document.querySelector('button[name=generate]');
		const stopFilterButton = document.querySelector('button[name=stopFiltering]');
		const previousSystem = this.system;
		const previousSeed = this.settings.seed;
		let filterStopped = false;
		let unsubscribeStop;
		let yieldChannel;
		generateButton.disabled = true;

		try {
			const isFilterOn = document.getElementById('enable_filter').checked;
			const builderConfig = isFilterOn ? readBuilderFilter() : undefined;
			const builder = builderConfig && compileBuilderFilter(builderConfig);
			const builderSettings = builder && Object.assign(new T.GeneratorSettings(), this.settings);
			const pregen = document.getElementById('pregen').value;
			const predicate = document.getElementById('predicate').value;
			const postgen = document.getElementById('postgen').value;

			let attemptsLimit = builder?.attempts ?? 1000;
			let gen = true;
			let attempts = isFilterOn ? 0 : attemptsLimit - 1;
			let status = false;
			let matchedBody;

			// A fixed user seed would produce the same system on every filtered attempt,
			// so treat it as a base seed and derive a new seed for each retry.
			const baseSeed = this.settings.seed_user;
			const varySeed = isFilterOn && !!baseSeed;
			const attemptNote = varySeed ? ', seed varied' : '';

			// Used in filtration scripts
			let finish = () => { gen = false; status = true; }

			if (isFilterOn) {
				unsubscribeStop = eventBus.on(events.Generator.Generation.StopFilter, () => {
					filterStopped = true;
				});
				stopFilterButton.hidden = false;
				stopFilterButton.disabled = false;
				if (!builder) eval(pregen);
			}

			let nextYield = performance.now() + 16;
			while (gen && !filterStopped && (attempts < attemptsLimit)) {
				const seedOverride = varySeed
					? (attempts === 0 ? baseSeed : `${baseSeed}#attempt${attempts}`)
					: undefined;

				if (builder) {
					const candidate = this.#generateSystem(builderSettings, seedOverride);
					matchedBody = builder.matchSystem(candidate);
					if (matchedBody) {
						this.system = candidate;
						this.settings.seed = candidate.settings.seed;
						finish();
					}
				} else {
					this.generate(seedOverride);
				}
				attempts++;

				const filter = (/** @type {T.BinaryPlanet|T.BinaryStar|T.Planet|T.Star} */ body) => {
					if (!gen)
						return;

					eval(predicate);

					// ---

					if (body instanceof T.Binary) {
						filter(body.primary);
						filter(body.secondary);
					}
					body.bodies.forEach(child => {
						filter(child);
					});
				}

				if (isFilterOn) {
					if (!builder) this.system.bodies.forEach(body => { filter(body) });

					// Yield to the browser without relying on timers throttled in background tabs.
					if (gen && attempts < attemptsLimit && performance.now() >= nextYield) {
						genStatus.innerText = `⏳ (${attempts}/${attemptsLimit} attempts${attemptNote})`;
						yieldChannel ??= new MessageChannel();
						await new Promise(resolve => {
							yieldChannel.port1.onmessage = () => resolve();
							yieldChannel.port2.postMessage(null);
						});
						nextYield = performance.now() + 16;
					}
				}
			}

			if (filterStopped) {
				this.system = previousSystem;
				this.settings.seed = previousSeed;
				genStatus.innerText = `⏹ Filter stopped (${attempts}/${attemptsLimit} attempts${attemptNote})`;
				return;
			}

			if (isFilterOn) {
				genStatus.innerText = `${status ? '✅' : '❌'} (${attempts}/${attemptsLimit} attempts${attemptNote})`;

				if (!builder) eval(postgen);
			}
			else {
				genStatus.innerText = '✓ (no filter)';
			}

			this.feedbackId++;
			genStatus.innerText += ` | ${this.feedback[this.feedbackId % this.feedback.length]} | ${(new Date()).toISOString()}`;

			const result = builder && !status ? undefined : this.system;
			if (result) seedInput.placeholder = result.settings.seed;

			eventBus.emit(events.Generator.Generation.Completed, {
				data: result,
				matchedBody,
				status: isFilterOn ? (status ? 'found' : 'not_found') : null
			});
		}
		catch (error) {
			console.error('Generation failed:', error);
			genStatus.innerText = `❌ Generation failed: ${error.message}`;
		}
		finally {
			unsubscribeStop?.();
			yieldChannel?.port1.close();
			yieldChannel?.port2.close();
			stopFilterButton.hidden = true;
			stopFilterButton.disabled = true;
			generateButton.disabled = false;
			this._generating = false;
		}
	}

	// -------------------------------------------------

	#subscribe() {
		eventBus.on(events.Generator.Generation.Start, () => {
			this.startGeneration();
		});

		// Settings change subscriptions

		eventBus.on(events.Generator.Settings.Seed, (cb) => {
			this.settings.seed_user = cb.data;
		});

		// Star settings
		
		eventBus.on(events.Generator.Settings.Star.BinaryChance, (cb) => {
			this.settings.star_binary_chance = cb.data;
		});

		eventBus.on(events.Generator.Settings.Star.MassMin, (cb) => {
			this.settings.star_mass_min = cb.data;
		});
		eventBus.on(events.Generator.Settings.Star.MassMax, (cb) => {
			this.settings.star_mass_max = cb.data;
		});
		eventBus.on(events.Generator.Settings.Star.MassUseIMF, (cb) => {
			this.settings.star_mass_use_imf = cb.data;
		});

		eventBus.on(events.Generator.Settings.Star.MetallicityMin, (cb) => {
			this.settings.star_metallicity_min = cb.data;
		});
		eventBus.on(events.Generator.Settings.Star.MetallicityMax, (cb) => {
			this.settings.star_metallicity_max = cb.data;
		});
		eventBus.on(events.Generator.Settings.Star.MetallicityGaussian, (cb) => {
			this.settings.star_metallicity_use_gaussian = cb.data;
		});
		eventBus.on(events.Generator.Settings.Star.MetallicityMean, (cb) => {
			this.settings.star_metallicity_mean = cb.data;
		});
		eventBus.on(events.Generator.Settings.Star.MetallicityStD, (cb) => {
			this.settings.star_metallicity_std = cb.data;
		});

		eventBus.on(events.Generator.Settings.Star.AgeUnbound, (cb) => {
			this.settings.star_age_unbound = cb.data;
		});

		// Planet orbit settings

		eventBus.on(events.Generator.Settings.PlanetOrbit.sTypeSafetyFactor, (cb) => {
			this.settings.planet_orbit_s_type_safety_factor = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.pTypeEnabled, (cb) => {
			this.settings.planet_orbit_p_type_enabled = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.pTypeSafetyFactor, (cb) => {
			this.settings.planet_orbit_p_type_safety_factor = cb.data;
		});

		eventBus.on(events.Generator.Settings.PlanetOrbit.type1MigrationEnabled, (cb) => {
			this.settings.planet_orbit_migration_type_1_enabled = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.type1MigrationCoeff, (cb) => {
			this.settings.planet_orbit_migration_type_1_coeff = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.type2MigrationEnabled, (cb) => {
			this.settings.planet_orbit_migration_type_2_enabled = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.type2MigrationCoeff, (cb) => {
			this.settings.planet_orbit_migration_type_2_coeff = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.migrationInterpolated, (cb) => {
			this.settings.planet_orbit_migration_interpolated = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.grandTackChance, (cb) => {
			this.settings.planet_orbit_migration_grand_tack_chance = cb.data;
		});
		eventBus.on(events.Generator.Settings.PlanetOrbit.hillSafetyFactor, (cb) => {
			this.settings.planet_orbit_migration_hill_safety_factor = cb.data;
		});

		// Planet settings
		
		eventBus.on(events.Generator.Settings.Planet.amountMultiplier, (cb) => {
			this.settings.planet_amount_multiplier = cb.data;
		});
		eventBus.on(events.Generator.Settings.Planet.diskSolidMassMultiplier, (cb) => {
			this.settings.planet_disk_solid_mass_multiplier = cb.data;
		});
		eventBus.on(events.Generator.Settings.Planet.diskWaterIceMultiplier, (cb) => {
			this.settings.planet_disk_water_ice_multiplier = cb.data;
		});
		eventBus.on(events.Generator.Settings.Planet.bonusGiantImpactChance, (cb) => {
			this.settings.planet_bonus_giant_impact_chance = cb.data;
		});
		eventBus.on(events.Generator.Settings.Planet.maxBonusGiantImpacts, (cb) => {
			this.settings.planet_max_bonus_giant_impacts = cb.data;
		});
		eventBus.on(events.Generator.Settings.Planet.binaryChance, (cb) => {
			this.settings.planet_binary_chance = cb.data;
		});
		eventBus.on(events.Generator.Settings.Planet.lifeChance, (cb) => {
			this.settings.planet_life_chance = cb.data;
		});
	}
}

const systemGenerator = new SystemGenerator();
window.apoapsis_generator = systemGenerator;

export default systemGenerator;
