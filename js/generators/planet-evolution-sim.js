
import * as utils from "../utils/utils.js";
import * as T from "../data/types.js";
import consts from "../data/consts.js";
import * as atmosphere from "./terrestrial/atmosphere.js";
import { createWaterPartition, initializeSurfaceWater } from "./terrestrial/ocean.js";
import { calculateSurfaceClimate } from "./terrestrial/terrestrial.js";
import {
	getRockOxygenCapacity, getWaterColumnAbsorption, getWaterEscapeRates,
	HYDROGEN_MASS_FRACTION, HYDROGEN_MOLAR_MASS, WATER_MOLECULE_MASS,
} from "./terrestrial/water-escape.js";

const SECONDS_PER_YEAR = new T.Value(1, T.units.Time.y).as(T.units.Time.s);
const SECONDS_PER_GIGAYEAR = new T.Value(1, T.units.Time.Gy).as(T.units.Time.s);

export class PlanetEvolution {
	/**
	 * An integrator object that partially models evolution of the planet. Modeled properties:
	 * - Rotation (tidal locking with the parent body)
	 * - Magnetosphere (modeled from planet's composition and internal heat)
	 * - Atmosphere (dissipation by solar wind and radiation)
	 * 
	 * @param {T.GeneratorSettings} settings 
	 * @param {T.Planet} planet 
	 */
	constructor (settings, planet) {
		this.settings = settings;
		this.planet = planet;

		this.rotationManager = new RotationManager(this);
		this.solarManager = new SolarManager(this);
		this.magnetManager = new MagnetManager(this);
		this.dissipationManager = new DissipationManager(this);
	}

	/** Fraction of the accessible rock's oxygen uptake capacity used during water loss. */
	get rockOxidationFraction() {
		const { remainingOxygenCapacity, waterLoss } = this.dissipationManager;
		const absorbed = waterLoss?.oxygenAbsorbed ?? 0;
		return absorbed > 0 ? absorbed / (absorbed + remainingOxygenCapacity) : 0;
	}

	doTheEvolution() {
		let d_t = 1e4;
		let t = 0;
		const t_target = this.planet.age.as(T.units.Time.y);

		while (t < t_target) {
			const nextTime = Math.min(t + d_t, t_target);
			const interval = nextTime - t;
			// The final partial interval uses the last magnetic sample shared with moons.
			const magneticTime = nextTime < t_target || t === 0 ? nextTime : t;
			this.solarManager.calculateSolarActivity(nextTime);
			if (magneticTime === nextTime) {
				this.rotationManager.setRotationTime(nextTime);
				this.magnetManager.setMagneticField(nextTime);
			}
			this.dissipationManager.dissipateAtmosphere(interval, magneticTime);
			t = nextTime;
			
			// Floating (increasing) timestep
			d_t *= 1.05; 
			d_t = Math.round(d_t);
		}

		this.dissipationManager.applyStripping();
	}
}

class RotationManager {
	/**
	 * Module that calculates tidal locking.
	 * 
	 * @param {PlanetEvolution} evo
	 */
	constructor (evo) {
		this.evo = evo;

		this.planet = evo.planet;

		let parent = this.planet.parentBody;
		if (parent instanceof T.BinaryPlanet) {
			if (this.planet.companion)
				parent = this.planet.companion;
		}

		this.tidalLockTime_s = getTidalLockTime(this.planet, parent).as(T.units.Time.s);
		const sign = this.planet.genData.retrograde ? -1 : 1;
		this.targetRotationPeriod_s = sign * getTidalLockRotationPeriod(this.planet, parent).as(T.units.Time.s);
		this.targetOmega = 2 * Math.PI / this.targetRotationPeriod_s;

		this.planet.tidalLockIn = new T.Value(0, T.units.Time.s);
	}

	/**
	 * Calculates and sets the rotation of a planet at the specified age.
	 * 
	 * @param {number} t - Planet's age in years.
	 */
	setRotationTime(t) {
		const age_s = t * SECONDS_PER_YEAR;
		const ageToTLRatio = Math.min(1, age_s / this.tidalLockTime_s);
		const interpolationFactor = 1 - Math.pow(1 - ageToTLRatio, 2);
		
		const currentRotationPeriod_s = this.planet.rotationPeriod.as(T.units.Time.s);
		let currentOmega = 2 * Math.PI / currentRotationPeriod_s;

		const adjustedOmega = currentOmega * (1 - interpolationFactor) + this.targetOmega * interpolationFactor;

		if (ageToTLRatio === 1.0) {
			this.planet.isTidallyLocked = true;
			this.planet.rotationPeriod = new T.Value(this.targetRotationPeriod_s, T.units.Time.s);
		}
		else {
			this.planet.isTidallyLocked = false;

			if (adjustedOmega === 0) {
				this.planet.rotationPeriod = new T.Value(Infinity, T.units.Time.s);
			}
			else {
				const newPeriod_s = 2 * Math.PI / adjustedOmega;
				this.planet.rotationPeriod = new T.Value(newPeriod_s, T.units.Time.s);
			}
		}

		this.planet.tidalLockIn.value = this.tidalLockTime_s * (1 - ageToTLRatio);
		
		if (ageToTLRatio > 0.99)
			this.planet.isTidallyLocked = true;

		// Keep axial tilt hemisphere consistent with rotation direction if tidal braking reversed spin
		if (typeof this.planet.axialTilt === 'number' && Number.isFinite(this.planet.rotationPeriod.value)) {
			const isRetrogradeSpin = this.planet.rotationPeriod.value < 0;
			const isTiltRetrograde = this.planet.axialTilt > Math.PI / 2;
			if (isRetrogradeSpin !== isTiltRetrograde) {
				this.planet.axialTilt = Math.PI - this.planet.axialTilt;
				this.planet.rotationAxis = utils.calculateRotationAxis(this.planet.axialTilt, this.planet.axialTiltAzimuth ?? 0);
			}
		}
	}
}

/**
 * Calculates planet's tidal lock time.
 * 
 * @param {T.Planet} planet - Current planet
 * @param {T.Planet|T.BinaryPlanet|T.Star|T.BinaryStar} parent - Planet's parent body (star or binary companion)
 * 
 * @returns {T.Value} Approximate tidal lock time (unit: Time)
 */
function getTidalLockTime(planet, parent) {
	const m_s = planet.mass.as(T.units.Mass.kg); // Satellite's mass
	const m_p = parent.mass.as(T.units.Mass.kg); // Parent body's mass
	const R = planet.radius.as(T.units.Dist.m); // Satellite's radius

	const w = 2 * Math.PI / Math.abs(planet.rotationPeriod.as(T.units.Time.s)); // Satellite's spin rate, rad/s
	const a = planet.sma.as(T.units.Dist.m); // Satellite's SMA

	const I_factor = calculateMomentOfInertiaFactor(planet);
	const I = I_factor * m_s * (R**2); // Satellite's moment of inertia

	const Q = calculateTidalQ(planet); // Satellite's dissipation function value
	const k2 = calculateLoveNumber(planet); // Satellite's tidal Love number 

	const t = (w * (a ** 6) * I * Q) / (3 * consts.PHY_G * (m_p ** 2) * k2 * (R ** 5)); // Approximate satellite's tidal locking time
	return new T.Value(t, T.units.Time.s);
}

/**
 * Calculates planet's moment of inertia factor.
 * 
 * @param {T.Planet} planet - Current planet
 * 
 * @returns {number} Moment of inertia factor (0.205-0.38)
 */
function calculateMomentOfInertiaFactor(planet) {
	const m_core = planet.core.mass.as(T.units.Mass.kg);
	const m_env = planet.envelope.mass.as(T.units.Mass.kg);
	const m_total = m_core + m_env;

	const f_env = m_env / m_total;
	
	const ironFraction = planet.core.composition.iron;
	const baseCoreFactor = 0.38 - (ironFraction * 0.07);

	if (f_env === 0) {
		return baseCoreFactor;
	}

	const targetGasFactor = 0.21;

	const i_factor = baseCoreFactor * (1 - f_env) + targetGasFactor * f_env;

	return Math.max(0.205, i_factor);
}

/**
 * Calculates planet's approximate dissipation function value (Q).
 * 
 * @param {T.Planet} planet - Current planet
 * 
 * @returns {number} Q value (\~50...\~100,000).
 */
export function calculateTidalQ(planet) {
	const m_core = planet.core.mass.as(T.units.Mass.kg);
	const m_env = planet.envelope.mass.as(T.units.Mass.kg);
	const m_total = m_core + m_env;
	
	const f_env = m_env / m_total;

	// 1. Bodies w/o envelope
	if (f_env === 0) {
		const iceFraction = planet.core.composition.ice;
		// Ice is more flexible under pressure than rock and dissipates energy more effectively (lower Q).
		return 100 * (1 - iceFraction) + 25 * iceFraction;
	}

	// 2. Mini-Neptunes / Puffy Super-Earths
	// Q starts to increase since the gas envelope partially absorbs the tidal wave.
	if (f_env < 0.5) {
		// A smooth transition from the Q of a rigid body (about 100) to that of a gaseous (about 10,000)
		return 100 * Math.pow(100, f_env / 0.5);
	}

	// 3. Ice Giants, Gas Giants, Brown Dwarfs
	// Jupiter's Q is estimated to be 10^5 - 10^6. Saturn's is even larger.
	// Brown dwarfs must have a huge Q value.
	const mass_M_Earth = planet.mass.as(T.units.Mass.M_Earth);
	
	if (mass_M_Earth > 400) { 
		// Super-Jupiters and Brown Dwarfs
		return 1e6 * (mass_M_Earth / 400); 
	} else {
		// Classic giant planets
		// Ice giants dissipate better than gas giants.
		const envIceFraction = planet.envelope.composition.ice;
		const baseGiantQ = 1e5;

		// Expected Q values for ice giants are ~30,000, for gas giants - ~100,000
		return baseGiantQ * (1 - envIceFraction * 0.7); 
	}
}

/**
 * Calculates planet's approximate Love number (k2).
 * 
 * @param {T.Planet} planet - Current planet
 * 
 * @returns {number} k2 value (<< 1).
 */
export function calculateLoveNumber(planet) {
	const totalMass = planet.mass.as(T.units.Mass.kg);
	const R = planet.radius.as(T.units.Dist.m); // Planets's radius

	const rho = planet.density.as(T.units.Dens.kg_m3); // Planets's density, kg/m^3
	const g = consts.PHY_G * totalMass / (R**2); // Planets's surface gravity

	const coreIce = planet.core.composition.ice * planet.core.mass.as(T.units.Mass.kg);
	const envIce = planet.envelope.composition.ice * planet.envelope.mass.as(T.units.Mass.kg);
	const totalIceFraction = (coreIce + envIce) / totalMass;
	const mu = 3e10 * (1 - totalIceFraction) + 4e9 * totalIceFraction; // Linear interpolation of satellite's rigidity ("rocky" and "icy" regimes)
	
	const k2 = 1.5 / (1 + ((19 * mu) / (2 * rho * g * R))); // Tidal Love number of the planet

	return k2;
}

/**
 * Calculates planet's rotation period at tidal lock.
 * 
 * @param {T.Planet} planet - Current planet
 * @param {T.Planet|T.BinaryPlanet|T.Star|T.BinaryStar} parent - Planet's parent body (star or binary companion)
 * 
 * @returns {T.Value} Rotation period at tidal lock (unit: Time)
 */
function getTidalLockRotationPeriod(planet, parent) {
	const m1 = planet.mass.as(T.units.Mass.kg);
	const m2 = parent.mass.as(T.units.Mass.kg);
	const a = planet.sma.as(T.units.Dist.m);

	// Rotation period = Orbital period
	const t = Math.sqrt( ((4 * (Math.PI ** 2)) / (consts.PHY_G * (m1 + m2))) * (a ** 3) );

	return new T.Value(t, T.units.Time.s);
}

class SolarManager {
	/**
	 * Module that calculates solar activity. Used for magnetosphere and atmosphere calculation.
	 * 
	 * @param {PlanetEvolution} evo 
	 */
	constructor (evo) {
		this.evo = evo;
		
		this.planet = evo.planet;

		this.distance_AU = this.planet.genData.sma_norm * Math.sqrt(this.planet.genData.parentStar.luminosity);

		this.star = this.planet.genData.parentStar;
		this.starTemperature = this.star.temperature.as(T.units.Temp.K);

		this.saturation = true;
		this.saturationTime_Gy = 0.01 + (5000 / Math.pow(this.starTemperature, 1.2));

		this.p_sw = 0;
		this.rho_sw = 1;
		this.L_XUV = 0;
	}

	calculateSolarActivity(t) {
		const starAge_Gy = t * SECONDS_PER_YEAR / SECONDS_PER_GIGAYEAR;

		this.saturation = starAge_Gy <= this.saturationTime_Gy;
		const activityDecay = Math.pow(starAge_Gy / this.saturationTime_Gy, -1.1);

		// Star luminosity is stored in solar units; energy-limited escape needs watts.
		const L_XUV_sun = this.star.luminosity * 1e-3;
		this.L_XUV = L_XUV_sun * consts.PHY_SUN_LUMINOSITY * (this.saturation ? 1 : activityDecay);

		const base_density = 8.4e-21; // Base stellar wind density at 1 AU
		const v_sw = 400e3; // Stellar wind velocity
		const solarActivity = Math.min(10000, 1 + activityDecay);

		this.rho_sw = (base_density * solarActivity) / (this.distance_AU**2); // Stellar wind density

		this.p_sw = this.rho_sw * (v_sw**2); // Stellar wind pressure
	}
}

import {getMaterialRadius} from './planet-gen.js';

class MagnetManager {
	/**
	 * Module that calculates magnetosphere.
	 * 
	 * @param {PlanetEvolution} evo 
	 */
	constructor (evo) {
		this.evo = evo;

		this.planet = evo.planet;

		this.mass_MEarth = this.planet.mass.as(T.units.Mass.M_Earth);
		this.mass_MJupiter = this.planet.mass.as(T.units.Mass.M_Jupiter);

		this.radius_m = this.planet.radius.as(T.units.Dist.m);
		this.planet.magnetosphereHistory = new Map();
		this.planet.magnetosphereLost = new T.Value(Infinity, T.units.Time.y);

		/*
		r_core		- Conducting core radius
		rho_core	- Core density
		f_ad		- Adiabatic flow
		k_tectonics - Core's thermal flow fraction (depends on the planet's geology)
		c			- Calibrating coefficient
		*/
		switch (this.planet.type) {
			case T.planetTypes.Terrestrial: {
				const coreMass_MEarth = this.planet.core.mass.as(T.units.Mass.M_Earth);
				const r_core_iron_REarth = getMaterialRadius(coreMass_MEarth * this.planet.core.composition.iron, 'iron');
				this.r_core = new T.Value(r_core_iron_REarth, T.units.Dist.R_Earth).as(T.units.Dist.m);
				this.rho_core = 7500 * (this.planet.density.as(T.units.Dens.g_cm3) / consts.PHY_EARTH_DENSITY);
				
				// No plate tectonics assumed (stagnant lid)
				this.k_tectonics = 0.1; 
				
				this.f_ad = 0.04;
				this.c = 50;
				
				break;
			}
			case T.planetTypes.MiniNeptune:
			case T.planetTypes.IceGiant:
			case T.planetTypes.GasDwarf: {
				// Rocky core radius to entire planet radius ratio is around 0.6 
				this.r_core = this.planet.core.radius.as(T.units.Dist.m);
				this.rho_core = 3500;

				// The dynamo occurs in the thin outer layer of the ionosphere
				this.k_tectonics = 0.3;

				this.f_ad = 0.06;
				this.c = 30;
				
				break;
			}
			case T.planetTypes.GasGiant:
			case T.planetTypes.BrownDwarf: {
				this.r_core = this.radius_m * Math.min(0.9, 0.7 + 0.15 * Math.log10(3 * this.mass_MJupiter + 1));
				this.rho_core = 4500;

				// Huge regions of metallic hydrogen, a powerful convective flow
				this.k_tectonics = 1.0;

				// Adiabatic flow is significantly higher due to the immense pressure
				// and high thermal conductivity of hydrogen.
				this.f_ad = 0.6;
				this.c = 35;
				
				break;
			}
		}

		// Distance from the star
		this.distance_AU = this.planet.genData.sma_norm * Math.sqrt(this.planet.genData.parentStar.luminosity);

		// Individual planetary dynamo efficiency factor (sampled once per planet instead of every evolution time step)
		this.dynamoScatter = utils.randomRangeGaussian(0.8, 1.2);
	}

	setMagneticField(t) {
		this.planet.magneticField = this.calculatePlanetMagneticField(t);
		this.planet.magnetosphereRadius = this.calculateMagnetosphereRadius();
		this.planet.magnetosphereHistory.set(t, this.planet.magnetosphereRadius);
	}
	
	calculatePlanetMagneticField(t) {
		const planetAge_Gy = t * SECONDS_PER_YEAR / SECONDS_PER_GIGAYEAR;

		let q_total = 0; // Total thermal output of the planet
		if (this.mass_MEarth < 15) {
			// Earth-like heat (scaled from 4.6*10^13 Wt) 
			q_total = 4.6e13 * this.mass_MEarth * Math.pow(4.5 / planetAge_Gy, 0.5);
		}
		else if (this.mass_MEarth < 45) {
			// Average between Earth-like and Jupter-like thermal output
			q_total = ((4.6e13 * this.mass_MEarth * Math.pow(4.5 / planetAge_Gy, 0.5)) + 
					   (4.0e17 * Math.pow(this.mass_MJupiter, 1.5) * Math.pow(4.5 / planetAge_Gy, 0.5))) / 2;
		}
		else if (this.mass_MEarth < consts.DEF_BROWN_DWARF_MASS_THRESHOLD) {
			// Gas giant-like heat (Jupiter's is 4*10^17 Wt)
			q_total = 4.0e17 * Math.pow(this.mass_MJupiter, 1.5) * Math.pow(4.5 / planetAge_Gy, 0.5);
		}
		else {
			// Great primordial heat + deuterium fusion 
			q_total = 4.0e17 * Math.pow(this.mass_MJupiter, 2.5) * Math.pow(1.0 / planetAge_Gy, 0.4);
		}

		const q_core = q_total * this.k_tectonics; // Core's thermal output
		const area_core = 4 * Math.PI * (this.r_core**2);
		const f_total_core = q_core / area_core; // Core's total thermal flow

		const f_c = f_total_core - this.f_ad; // Convective thermal flow

		// Magnetic field generates if theres is a convective flow
		if (f_c <= 0) {
			// Fixating the moment of loss of the magnetic field
			if (this.planet.magnetosphereLost.value === Infinity)
				this.planet.magnetosphereLost.value = t;
			
			return 0; // 0 T
		}
		
		// Christensen formula for a magnetic field inside the core
		let b_core = this.c * Math.sqrt(consts.PHY_MU_0) * Math.pow(this.rho_core, 1/6) * Math.pow(f_c / this.r_core, 1/3);
		
		const rotationPeriod_h = Math.min(1000, Math.abs(this.planet.rotationPeriod.as(T.units.Time.h)));
		b_core *= 1 + 1 / (0.2 * rotationPeriod_h);

		// Magnetic field scaled at planet's surface level
		const b_surf = b_core * Math.pow(this.r_core / this.radius_m, 3) * this.dynamoScatter;

		return b_surf; // T
	}
	
	calculateMagnetosphereRadius() {
		if (this.planet.magneticField === 0) {
			return new T.Value(this.planet.radius.value, this.planet.radius.unit);
		}

		const B_surf = this.planet.magneticField;
		
		const p_sw = this.evo.solarManager.p_sw; // Stellar wind pressure

		const f = 2.0; // Magnetic field compression coefficient
		
		const r_p_m = this.radius_m; // Planet radius
		const r_mp_m = Math.pow( ((f**2) * (B_surf**2)) / (2 * consts.PHY_MU_0 * p_sw) , 1/6) * r_p_m; // Magnetopause radius

		return new T.Value(Math.max(r_p_m, r_mp_m), T.units.Dist.m);
	}
}

class DissipationManager {
	/**
	 * Integrates atmospheric escape and replenishment of water vapor.
	 * 
	 * @param {PlanetEvolution} evo 
	 */
	constructor (evo) {
		this.evo = evo;

		this.planet = evo.planet;
		
		if (this.planet.type !== T.planetTypes.Terrestrial)
			return;
		
		this.planetMass_kg = this.planet.mass.as(T.units.Mass.kg);
		this.planetRadius_m = this.planet.radius.as(T.units.Dist.m);
		
		const massEarth = this.planet.mass.as(T.units.Mass.M_Earth);
		const radiusEarth = this.planet.radius.as(T.units.Dist.R_Earth);
		this.v_esc = consts.PHY_EARTH_ESCAPE_VELOCITY * Math.sqrt(massEarth / radiusEarth);

		if (this.planet.surfaceWaterMass === undefined) initializeSurfaceWater(this.planet);
		const gasState = this.planet.atmosphere;
		this.atmosphere = atmosphere.getGasMasses(gasState.composition, gasState.mass.as(T.units.Mass.kg));
		this.surfaceWaterMass = this.planet.surfaceWaterMass;
		this.pressurePerMass = atmosphere.getPressurePerMass(this.planet);
		this.area = 4 * Math.PI * this.planetRadius_m ** 2;
		this.gravity = this.planet.g.as(T.units.Acc.m_s2);
		this.remainingOxygenCapacity = getRockOxygenCapacity(
			this.planet.core.mass.as(T.units.Mass.kg) * this.planet.core.composition.rock
		);
		this.waterLoss = { photolyzed: 0, stripped: 0, hydrogenEscaped: 0, oxygenDragged: 0, oxygenAbsorbed: 0 };
		this.atmosphericOxygenEscaped = 0;

		this.distance_AU = this.planet.genData.sma_norm * Math.sqrt(this.planet.genData.parentStar.luminosity);
		this.distance_m = new T.Value(this.distance_AU, T.units.Dist.AU).as(T.units.Dist.m);
	}

	dissipateAtmosphere(d_t, t) {
		if (this.planet.type !== T.planetTypes.Terrestrial)
			return;

		const F_XUV = this.evo.solarManager.L_XUV / (4 * Math.PI * (this.distance_m ** 2));
		// Energy-limited escape in kg/s at unit efficiency.
		const thermalScale = Math.PI * F_XUV * this.planetRadius_m ** 3 / (consts.PHY_G * this.planetMass_kg);
		const windRate = this.calculateWindLoss(t);
		let remainingTime = d_t * 365.25 * 24 * 60 * 60;
		// The atmosphere can take up to 64 substeps between stellar and magnetic updates.
		const minimumStep = remainingTime / 64;

		while (remainingTime > 0) {
			const gasState = this.equilibrateWater();
			const totalMass = Object.values(this.atmosphere).reduce((sum, mass) => sum + mass, 0);
			if (totalMass === 0) return;

			const rates = this.calculateLossRates(gasState, totalMass, F_XUV, thermalScale, windRate);
			const waterMass = this.surfaceWaterMass + (this.atmosphere.H2O ?? 0);
			const step = this.getLossTimeStep(remainingTime, minimumStep, waterMass, totalMass, rates);
			this.applyLossRates(rates, step, waterMass);
			remainingTime -= step;
		}
	}

	equilibrateWater(final = false) {
		const waterMass = this.surfaceWaterMass + (this.atmosphere.H2O ?? 0);
		const previous = this.climate;
		if (waterMass === 0 && (!previous || previous.waterMass === 0)) return;

		// Repartition at every loss step. Recalculate the temperature after significant
		// changes to the water inventory or individual dry gas masses.
		let dryChange = 0;
		if (previous) {
			for (const gas in this.atmosphere) {
				if (gas !== 'H2O') dryChange += Math.abs(this.atmosphere[gas] - (previous.gasMasses[gas] ?? 0));
			}
		}
		let state;
		if (final || !previous || Math.abs(waterMass - previous.waterMass) > 0.02 * previous.waterMass ||
			dryChange > 0.02 * previous.atmosphereMass) {
			state = calculateSurfaceClimate(
				this.planet, this.atmosphere, this.surfaceWaterMass, previous?.temperature, this.pressurePerMass
			);
			this.climate = {
				waterMass,
				atmosphereMass: state.atmosphere.mass.as(T.units.Mass.kg),
				gasMasses: { ...state.gasMasses },
				temperature: state.temperature.as(T.units.Temp.K),
				effectiveTemperature: state.temperature_eff.as(T.units.Temp.K),
			};
			if (final) {
				this.planet.temperature = state.temperature;
				this.planet.temperature_eff = state.temperature_eff;
				this.planet.temperature_eq = state.temperature_eq;
			}
		} else {
			const partition = createWaterPartition(this.planet, this.atmosphere, this.surfaceWaterMass, this.pressurePerMass);
			state = partition(previous.temperature);
		}
		this.atmosphere = state.gasMasses;
		this.surfaceWaterMass = state.surfaceWaterMass;
		return state.atmosphere;
	}

	calculateLossRates(gasState, totalMass, F_XUV, thermalScale, windRate) {
		// Fraction of strong infrared radiative coolants in the thermosphere (CO2 15 um, SO2, H2O, CO/NO)
		const coolantMass_kg =
			(this.atmosphere.CO2 || 0) +
			(this.atmosphere.SO2 || 0) +
			0.5 * (this.atmosphere.H2O || 0) +
			0.25 * (this.atmosphere.CO || 0);
		const f_cool = coolantMass_kg / totalMass;

		// Effective XUV heating efficiency and exobase temperatures (Earth today: F_XUV ~ 0.00464 W/m^2 -> T_exo ~ 1000 K).
		// Under extreme XUV flux CO2 photodissociates, weakening IR line cooling.
		const T_eff = this.climate?.effectiveTemperature ?? this.planet.temperature_eff.as(T.units.Temp.K);
		const xuvRatio = F_XUV / 0.00464;
		const coolEff = f_cool / (1 + xuvRatio / 2500);
		const eps_heavy = 0.005 + 0.095 * Math.exp(-8 * coolEff);
		const eps_light = 0.10;

		const xuvHeating = 800 * Math.pow(xuvRatio, 0.38);
		const T_exo_heavy = utils.clamp(T_eff + xuvHeating / (1 + 8 * coolEff), T_eff, 15000);
		// Light gases (H/He) diffuse above the homopause where heavy IR coolants are depleted
		const T_exo_light = utils.clamp(T_eff + xuvHeating / (1 + 1.5 * coolEff), T_eff, 15000);

		const dryLosses = {};
		let dryThermal = 0;
		let dryLossRate = 0;
		for (const [gas, mass] of Object.entries(this.atmosphere)) {
			if (gas === 'H2O' || mass <= 0) continue;
			const fraction = mass / totalMass;
			const isLight = gas === 'H2' || gas === 'He';
			const molarMass = gas === 'H2' ? HYDROGEN_MOLAR_MASS : atmosphere.getMolarMass(gas) / 1000;
			const efficiency = isLight ? eps_light : eps_heavy;
			const jeansFactor = this.getJeansFactor(molarMass, isLight ? T_exo_light : T_exo_heavy);
			const thermalLoss = efficiency * thermalScale * jeansFactor * fraction;
			dryThermal += thermalLoss;
			dryLosses[gas] = thermalLoss + windRate * fraction;
			dryLossRate += dryLosses[gas];
		}

		let hydrogen = 0;
		let oxygen = 0;
		let waterWind = 0;
		const vaporMass = this.atmosphere.H2O ?? 0;
		if (gasState && vaporMass > 0) {
			// A thin water column intercepts only part of the incident radiation.
			const absorption = getWaterColumnAbsorption(vaporMass, this.area);
			const thermalBudget = Math.max(0, eps_light * thermalScale - dryThermal);
			const hydrogenBudget = absorption * thermalBudget * this.getJeansFactor(HYDROGEN_MOLAR_MASS, T_exo_light);
			({ hydrogen, oxygen } = getWaterEscapeRates(gasState, this.climate, this.gravity, this.area, hydrogenBudget));
			// Use the same characteristic column to limit wind coupling in a near vacuum.
			waterWind = windRate * vaporMass / totalMass * getWaterColumnAbsorption(totalMass, this.area);
		}
		return {
			dryLosses,
			dryLossRate,
			waterWind,
			waterPhotolyzed: hydrogen / HYDROGEN_MASS_FRACTION,
			oxygenDragged: oxygen,
		};
	}

	getJeansFactor(molarMass, temperature) {
		const lambda = consts.PHY_G * this.planetMass_kg * molarMass / (this.planetRadius_m * consts.PHY_R_GAS * temperature);
		const criticalLambda = 2.8;
		return lambda <= criticalLambda ? 1 : (1 + lambda) / (1 + criticalLambda) * Math.exp(criticalLambda - lambda);
	}

	getLossTimeStep(remaining, minimum, waterMass, atmosphereMass, rates) {
		if (waterMass === 0) return remaining;

		const waterRate = rates.waterWind + rates.waterPhotolyzed;
		const retainedOxygenRate = Math.max(0, rates.waterPhotolyzed * (1 - HYDROGEN_MASS_FRACTION) - rates.oxygenDragged);
		const timeToOxidize = this.remainingOxygenCapacity > 0 && retainedOxygenRate > 0
			? this.remainingOxygenCapacity / retainedOxygenRate
			: Infinity;
		const oxygenAccumulation = this.remainingOxygenCapacity === 0 ? retainedOxygenRate : 0;
		const atmosphereRate = rates.dryLossRate + oxygenAccumulation + waterRate * (this.atmosphere.H2O ?? 0) / waterMass;
		const waterStep = waterRate > 0 ? 0.05 * waterMass / waterRate : Infinity;
		const atmosphereStep = atmosphereRate > 0 ? 0.05 * atmosphereMass / atmosphereRate : Infinity;
		return Math.min(remaining, Math.max(minimum, Math.min(waterStep, atmosphereStep, timeToOxidize)));
	}

	applyLossRates(rates, duration, waterMass) {
		for (const [gas, rate] of Object.entries(rates.dryLosses)) {
			const loss = Math.min(this.atmosphere[gas], rate * duration);
			this.atmosphere[gas] -= loss;
			if (gas === 'O2') this.atmosphericOxygenEscaped += loss;
		}
		if (waterMass === 0) return;

		// Share the remaining water between the two loss channels at exhaustion.
		const waterRate = rates.waterWind + rates.waterPhotolyzed;
		if (waterRate === 0) return;
		const predictedLoss = waterRate * duration;
		const waterLost = waterMass - predictedLoss < WATER_MOLECULE_MASS ? waterMass : predictedLoss;
		const stripped = waterLost * (rates.waterWind / waterRate);
		const photolyzed = waterLost * (rates.waterPhotolyzed / waterRate);
		const hydrogen = photolyzed * HYDROGEN_MASS_FRACTION;
		const oxygenReleased = photolyzed - hydrogen;
		const oxygenDragged = Math.min(oxygenReleased, waterLost * (rates.oxygenDragged / waterRate));
		const oxygenRetained = oxygenReleased - oxygenDragged;
		const oxygenAbsorbed = Math.min(oxygenRetained, this.remainingOxygenCapacity);
		this.remainingOxygenCapacity -= oxygenAbsorbed;
		if (oxygenRetained > oxygenAbsorbed)
			this.atmosphere.O2 = (this.atmosphere.O2 ?? 0) + (oxygenRetained - oxygenAbsorbed);

		this.atmosphere.H2O = Math.max(0, this.atmosphere.H2O - waterLost);
		this.surfaceWaterMass = Math.max(0, waterMass - waterLost - this.atmosphere.H2O);
		this.waterLoss.stripped += stripped;
		this.waterLoss.photolyzed += photolyzed;
		this.waterLoss.hydrogenEscaped += hydrogen;
		this.waterLoss.oxygenDragged += oxygenDragged;
		this.waterLoss.oxygenAbsorbed += oxygenAbsorbed;
	}

	calculateWindLoss(t) {
		// Solar wind stripping
		const R_p = this.planetRadius_m;
		const eta = 0.005;
		const P_sw = this.evo.solarManager.p_sw;
		const M_wind = eta * ((P_sw * Math.PI * (R_p ** 2)) / (this.v_esc ** 2));

		let parentMagneticField = 0;
		if ((this.planet.parentBody instanceof T.Planet) ||
			(this.planet.parentBody instanceof T.BinaryPlanet)) {
			if (this.planet.parentBody instanceof T.BinaryPlanet) {
				if (this.planet === this.planet.parentBody.primary) {
					//parentMagneticField = this.planet.parentBody.secondary.magnetosphereHistory.get(T).as(T.units.Dist.m) - this.planet.sma.as(T.units.Dist.m);
					parentMagneticField = 0;
				}
				else if (this.planet === this.planet.parentBody.secondary) {
					parentMagneticField = this.getParentMagneticRadius(this.planet.parentBody.primary, t) - this.planet.sma.as(T.units.Dist.m);
				}
				else {
					parentMagneticField = Math.max(
						this.getParentMagneticRadius(this.planet.parentBody.primary, t) - this.planet.sma.as(T.units.Dist.m),
						this.getParentMagneticRadius(this.planet.parentBody.secondary, t) - this.planet.sma.as(T.units.Dist.m)
					);
				}
			}
			else {
				parentMagneticField = this.getParentMagneticRadius(this.planet.parentBody, t) - this.planet.sma.as(T.units.Dist.m);
			}
		}
		parentMagneticField = Math.max(0, parentMagneticField);

		const magnetopauseRatio = Math.max(
			this.planet.magnetosphereRadius.as(T.units.Dist.m) / R_p,
			parentMagneticField / R_p
		);
		return M_wind * utils.clamp(Math.exp(-(magnetopauseRatio - 1.2)), 0.01, 1);
	}

	getParentMagneticRadius(parent, t) {
		const radius = parent.magnetosphereHistory?.get(t) ?? parent.magnetosphereRadius;
		return radius?.as(T.units.Dist.m) ?? 0;
	}

	applyStripping() {
		if (this.planet.type !== T.planetTypes.Terrestrial)
			return;

		this.equilibrateWater(true);
		this.planet.surfaceWaterMass = this.surfaceWaterMass;
		Object.assign(this.planet.atmosphere,
			atmosphere.getAtmosphereFromGasMasses(this.atmosphere, this.pressurePerMass));
	}
}
