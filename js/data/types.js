
import consts from "./consts.js";
import * as utils from "../utils/utils.js";

//#region | Units

/**
 * Enum for available units.
 * 
 * @readonly
 * @enum {string}
 * 
 * @see {@link Value}
 */
export const units = Object.freeze({
	Dist: Object.freeze({
		m: 'dist_m',
		km: 'dist_km',
		AU: 'dist_au',
		ly: 'dist_ly',
		R_Sun: 'dist_R_sun',
		R_Jupiter: 'dist_R_jupiter',
		R_Earth: 'dist_R_earth',
		R_Moon: 'dist_R_moon'
	}),

	Mass: Object.freeze({
		kg: 'mass_kg',
		M_Sun: 'mass_M_sun',
		M_Jupiter: 'mass_M_jupiter',
		M_Earth: 'mass_M_earth',
		M_Moon: 'mass_M_moon',
		M_Earth_atm: 'mass_M_Earth_atm',
	}),

	Dens: Object.freeze({
		g_cm3: 'dens_g_cm3',
		kg_m3: 'dens_kg_m3',
	}),

	Press: Object.freeze({
		Pa: 'press_Pa',
		atm: 'press_atm',
		bar: 'press_bar',
	}),

	Time: Object.freeze({
		s: 'time_s',
		h: 'time_h',
		d: 'time_d',
		mo: 'time_mo',
		y: 'time_y',
		My: 'time_My',
		Gy: 'time_Gy',
		Ty: 'time_Ty'
	}),

	Spd: Object.freeze({
		m_s: 'spd_m_s',
		km_s: 'spd_km_s',
		km_h: 'spd_km_h',
		c: 'spd_c'
	}),

	Acc: Object.freeze({
		m_s2: 'acc_m_s2',
		g: 'acc_g'
	}),

	Temp: Object.freeze({
		K: 'temp_k',
		C: 'temp_c'
	}),

	GROUPS: Object.freeze({
		Dist: 'dist',
		Mass: 'mass',
		Dens: 'dens',
		Press: 'press',
		Time: 'time',
		Spd: 'spd',
		Acc: 'acc',
		Temp: 'temp'
	})
});

const unitTypes = Object.values(units.GROUPS);
const unitGroups = new Map(
	Object.entries(units.GROUPS).flatMap(([name, group]) =>
		Object.values(units[name]).map(unit => [unit, group])
	)
);

const siUnits = new Map([
	[units.GROUPS.Dist, units.Dist.m],
	[units.GROUPS.Mass, units.Mass.kg],
	[units.GROUPS.Time, units.Time.s],
	[units.GROUPS.Spd, units.Spd.m_s],
]);

const unitValues = new Map([
	// Distance
	[units.Dist.m,         1],
	[units.Dist.km,        1000],
	[units.Dist.AU,        149597870700],
	[units.Dist.ly,        9460730472580800.0],
	[units.Dist.R_Sun,     695700e3],
	[units.Dist.R_Jupiter, 69886e3],
	[units.Dist.R_Earth,   6371e3],
	[units.Dist.R_Moon,    1737.4e3],

	// Mass
	[units.Mass.kg,          1],
	[units.Mass.M_Sun,       1.988475e30],
	[units.Mass.M_Jupiter,   1.898125e27],
	[units.Mass.M_Earth,     5.97217e24],
	[units.Mass.M_Moon,      7.346e22],
	[units.Mass.M_Earth_atm, 5.15e18],

	// Density
	[units.Dens.kg_m3, 1],
	[units.Dens.g_cm3, 1000],

	// Pressure
	[units.Press.Pa,  1],
	[units.Press.bar, 1e5],
	[units.Press.atm, 101325],

	// Time
	[units.Time.s,  1],
	[units.Time.h,  1*60*60],
	[units.Time.d,  1*60*60*24],
	[units.Time.mo, 1*60*60*24*30],
	[units.Time.y,  1*60*60*24*365],
	[units.Time.My, 1*60*60*24*365*1e6],
	[units.Time.Gy, 1*60*60*24*365*1e9],
	[units.Time.Ty, 1*60*60*24*365*1e12],

	// Speed
	[units.Spd.m_s,  1],
	[units.Spd.km_s, 1000],
	[units.Spd.km_h, 1/3.6],
	[units.Spd.c,    299792458],

	// Acceleration
	[units.Acc.m_s2, 1],
	[units.Acc.g,	 9.80665],
]);

export const unitNames = new Map([
	// Distance
	[units.Dist.m,         'm'],
	[units.Dist.km,        'km'],
	[units.Dist.AU,        'AU'],
	[units.Dist.ly,        'ly'],
	[units.Dist.R_Sun,     'R☉'],
	[units.Dist.R_Jupiter, 'R♃'],
	[units.Dist.R_Earth,   'R⊕'],
	[units.Dist.R_Moon,    'R☾'],

	// Mass
	[units.Mass.kg,          'kg'],
	[units.Mass.M_Sun,       'M☉'],
	[units.Mass.M_Jupiter,   'M♃'],
	[units.Mass.M_Earth,     'M⊕'],
	[units.Mass.M_Moon,      'M☾'],
	[units.Mass.M_Earth_atm, 'Matm⊕'],

	// Density
	[units.Dens.g_cm3, 'g/cm³'],
	[units.Dens.kg_m3, 'kg/m³'],

	// Pressure
	[units.Press.Pa,  'Pa'],
	[units.Press.bar, 'bar'],
	[units.Press.atm, 'atm'],

	// Time
	[units.Time.s,  's'],
	[units.Time.h,  'h'],
	[units.Time.d,  'd'],
	[units.Time.mo, 'mo'],
	[units.Time.y,  'y'],
	[units.Time.My, 'My'],
	[units.Time.Gy, 'Gy'],
	[units.Time.Ty, 'Ty'],

	// Speed
	[units.Spd.m_s,  'm/s'],
	[units.Spd.km_s, 'km/s'],
	[units.Spd.km_h, 'km/h'],
	[units.Spd.c,    'c'],

	// Acceleration
	[units.Acc.m_s2, 'm/s²'],
	[units.Acc.g,	 'g'],

	// Temperature
	[units.Temp.K,  'K'],
	[units.Temp.C,  '°C'],
]);

export class Value {
	/**
	 * A value with assigned unit (convertable).
	 * @param {number} value - Numeric value.
	 * @param {string} unit - Unit name. Use `units` enum to assign (`T.units.GROUP.UNIT`).
	 */
	constructor (value, unit) {
		this.$type = 'Value';

		/** @type {number} */ this.value = value;
		/** @type {string} */ this.unit = unit;
	}

	/**
	 * Gets a number value converted into a specified unit.
	 * @param {string} targetUnit - Unit enum (`T.units.GROUP.UNIT`).
	 * @returns {number}
	 */
	as(targetUnit) {
		if (targetUnit === undefined) return this.value;
		if (targetUnit === this.unit) return this.value;

		let unitType = unitGroups.get(this.unit);
		let tarUnitType = unitGroups.get(targetUnit);
		if (unitType === undefined || tarUnitType === undefined) {
			// Keep prefix-based handling for units outside the current enum.
			unitType = '';
			tarUnitType = '';
			for (const type of unitTypes) {
				if (this.unit.startsWith(type)) unitType = type;
				if (targetUnit.startsWith(type)) tarUnitType = type;
			}
		}
		if (unitType !== tarUnitType)
			throw new Error(`Incompatable unit types. (Initial: '${unitType}', Target: '${tarUnitType}')`);

		// Conversion
		if (unitType === units.GROUPS.Temp) {
			// Temperature conversion
			if (targetUnit == units.Temp.K)
				return this.value + (consts.PHY_TEMP_ABSOLUTE_ZERO * -1); // C -> K
			else
				return this.value - (consts.PHY_TEMP_ABSOLUTE_ZERO * -1); // K -> C
		}
		else {
			// Other types conversion
			let convertedValue = this.value;
			if (this.unit !== siUnits.get(unitType))
				convertedValue *= unitValues.get(this.unit); // From original unit to SI unit
			convertedValue /= unitValues.get(targetUnit); // From SI unit to target unit
			return convertedValue;
		}
	}

	/**
	 * Converts value object's unit to a new specified one (of the same unit type).
	 * @param {string} targetUnit - Unit enum (`T.units.GROUP.UNIT`).
	 * @returns {Value}
	 */
	convertTo(targetUnit) {
		if (targetUnit !== this.unit) {
			this.value = this.as(targetUnit);
			this.unit = targetUnit;
		}
		return this;
	}

	/**
	 * Sets the value in specified units.
	 * 
	 * First it converts the type, then assigns the value.
	 * 
	 * @param {number} value - Numeric value.
	 * @param {string} unit - Unit enum (`T.units.GROUP.UNIT`).
	 */
	set(value, unit) {
		this.convertTo(unit);
		this.value = value;
	}
}

//#endregion

export class System {
	constructor(
		settings = new GeneratorSettings()
	) {
		/** @type {GeneratorSettings} */
		this.settings = settings;

		/** @type {Array<BinaryPlanet|BinaryStar|Planet|Star>} */
		this.bodies = [];

		/** @type {string} */
		this.type = systemTypes.Single;
	}
}

//#region | Generator settings

export class GeneratorSettings {
    constructor(
		seed_user = '',
		seed = '',

		// Stars settings

		star_binary_chance = consts.UI_STAR_BINARY_CHANCE_VAL_DEF,

		star_mass_use_imf = consts.UI_STAR_MASS_USE_IMF_VAL_DEF,
		star_mass_min = consts.UI_STAR_MASS_MIN_VAL_DEF,
		star_mass_max = consts.UI_STAR_MASS_MAX_VAL_DEF,

		star_metallicity_min = consts.UI_STAR_METALLICITY_MIN_VAL_DEF,
		star_metallicity_max = consts.UI_STAR_METALLICITY_MAX_VAL_DEF,
		star_metallicity_use_gaussian = consts.UI_STAR_METALLICITY_USE_GAUSSIAN_VAL_DEF,
		star_metallicity_mean = consts.UI_STAR_METALLICITY_MEAN_VAL_DEF,
		star_metallicity_std = consts.UI_STAR_METALLICITY_STD_VAL_DEF,

		star_age_unbound = consts.UI_STAR_AGE_UNBOUND_VAL_DEF,

		// Planets orbits settings

		planet_orbit_s_type_safety_factor = consts.UI_PLANET_S_TYPE_SAFETY_FACTOR_VAL_DEF,
		planet_orbit_p_type_enabled = consts.UI_PLANET_P_TYPE_ENABLED_VAL_DEF,
		planet_orbit_p_type_safety_factor = consts.UI_PLANET_P_TYPE_SAFETY_FACTOR_VAL_DEF,

		planet_orbit_migration_type_1_enabled = consts.UI_PLANET_MIGRATION_TYPE_1_ENABLED_VAL_DEF,
		planet_orbit_migration_type_1_coeff = consts.UI_PLANET_MIGRATION_TYPE_1_COEFF_VAL_DEF,
		planet_orbit_migration_type_2_enabled = consts.UI_PLANET_MIGRATION_TYPE_2_ENABLED_VAL_DEF,
		planet_orbit_migration_type_2_coeff = consts.UI_PLANET_MIGRATION_TYPE_2_COEFF_VAL_DEF,
		planet_orbit_migration_interpolated = consts.UI_PLANET_MIGRATION_INTERPOLATED_VAL_DEF,
		planet_orbit_migration_grand_tack_chance = consts.UI_PLANET_MIGRATION_GRAND_TACK_CHANCE_VAL_DEF,
		planet_orbit_migration_hill_safety_factor = consts.UI_PLANET_MIGRATION_HILL_SAFETY_FACTOR_VAL_DEF,

		// Planets settings
		planet_amount_multiplier = consts.UI_PLANET_AMOUNT_MULT_VAL_DEF,
		planet_bonus_giant_impact_chance = consts.UI_PLANET_BONUS_GIANT_IMPACT_CHANCE_VAL_DEF,
		planet_max_bonus_giant_impacts = consts.UI_PLANET_MAX_BONUS_GIANT_IMPACTS_VAL_DEF,
		planet_binary_chance = consts.UI_PLANET_BINARY_CHANCE_VAL_DEF,
		planet_life_chance = consts.UI_PLANET_LIFE_CHANCE_DEF,
		planet_disk_solid_mass_multiplier = consts.UI_PLANET_DISK_MULT_VAL_DEF,
		planet_disk_water_ice_multiplier = consts.UI_PLANET_DISK_MULT_VAL_DEF,
	) {
		this.version = window.apoapsis_version();
		
		this.seed_user = seed_user;
		this.seed = seed;

		// Stars settings

		this.star_binary_chance = star_binary_chance;

		this.star_mass_use_imf = star_mass_use_imf;
		this.star_mass_min = star_mass_min;
		this.star_mass_max = star_mass_max;

		this.star_metallicity_min = star_metallicity_min;
		this.star_metallicity_max = star_metallicity_max;
		this.star_metallicity_use_gaussian = star_metallicity_use_gaussian;
		this.star_metallicity_mean = star_metallicity_mean;
		this.star_metallicity_std = star_metallicity_std;

		this.star_age_unbound = star_age_unbound;

		// Planets orbits settings

		this.planet_orbit_s_type_safety_factor = planet_orbit_s_type_safety_factor;
		this.planet_orbit_p_type_enabled = planet_orbit_p_type_enabled;
		this.planet_orbit_p_type_safety_factor = planet_orbit_p_type_safety_factor;

		this.planet_orbit_migration_type_1_enabled = planet_orbit_migration_type_1_enabled;
		this.planet_orbit_migration_type_1_coeff = planet_orbit_migration_type_1_coeff;
		this.planet_orbit_migration_type_2_enabled = planet_orbit_migration_type_2_enabled;
		this.planet_orbit_migration_type_2_coeff = planet_orbit_migration_type_2_coeff;
		this.planet_orbit_migration_interpolated = planet_orbit_migration_interpolated;
		this.planet_orbit_migration_grand_tack_chance = planet_orbit_migration_grand_tack_chance;
		this.planet_orbit_migration_hill_safety_factor = planet_orbit_migration_hill_safety_factor;

		// Planets settings

		this.planet_amount_multiplier = planet_amount_multiplier;
		this.planet_bonus_giant_impact_chance = planet_bonus_giant_impact_chance;
		this.planet_max_bonus_giant_impacts = planet_max_bonus_giant_impacts;
		this.planet_binary_chance = planet_binary_chance;
		this.planet_life_chance = planet_life_chance;
		this.planet_disk_solid_mass_multiplier = planet_disk_solid_mass_multiplier;
		this.planet_disk_water_ice_multiplier = planet_disk_water_ice_multiplier;
	}
}

//#endregion

//#region | Celestial bodies

export class Body {
	constructor (parentBody = null, name = 'Spaceball') {
		/** @type {BinaryPlanet|BinaryStar|Planet|Star|null} */ this.parentBody = parentBody;
		/** @type {string} */ this.name = name;

		/** @type {Array<BinaryPlanet|BinaryStar|Planet|Star>} */ this.bodies = [];
		/** @type {Value} */ this.sma = new Value(1.26, units.Dist.AU);
		/** @type {number} */ this.eccentricity = -1;
		/** @type {Orbit} */ this.orbit = new Orbit();

		/** @type {Value} */ this.mass = new Value(1.0, units.Mass.kg);
		/** @type {Value} */ this.radius = new Value(1.0, units.Dist.m);
		/** @type {Value} */ this.density = new Value(1.0, units.Dens.g_cm3);
		/** @type {Value} */ this.temperature = new Value(2.73, units.Temp.K);

		/** @type {Value} */ this.rotationPeriod = new Value(24, units.Time.h);
		/** @type {number} */ this.axialTilt = 0;
		/** @type {number} */ this.axialTiltAzimuth = 0;
		/** @type {{ x: number, y: number, z: number }} */ this.rotationAxis = { x: 0, y: 0, z: 1 };
	}
}

export class Orbit {
	constructor() {
		/** @type {number} */ this.a = 0;
		/** @type {number} */ this.e = 0;
		/** @type {number} */ this.i = 0;
		/** @type {number} */ this.Omega = 0;
		/** @type {number} */ this.w = 0;
		/** @type {number} */ this.M0 = 0;
		/** @type {number} */ this.n = 0;
	}

	/**
	 * Calculates and sets mean motion value for the body.
	 * 
	 * @param {Star|BinaryStar|Planet|BinaryPlanet} body 
	 * 
	 * @returns {number} mean motion `n`. (rad/s)
	 */
	calculateMeanMotion(body) {
		if (body.parentBody === null) {
			this.n = 0;
			return 0;
		}
		
		let host = body.parentBody;
		if (body.parentBody instanceof Binary) {
			if (body.parentBody.primary === body)
				host = body.parentBody.secondary;
			else if (body.parentBody.secondary === body)
				host = body.parentBody.primary;
		}
		const bodyMass = body.mass.as(units.Mass.kg);
		const hostMass = host.mass.as(units.Mass.kg);

		this.n = Math.sqrt((consts.PHY_G * (hostMass + bodyMass)) / (this.a ** 3));
		return this.n;
	}
}

export class Star extends Body {
	constructor (parentBody = null, name = 'Sol') {
		super(parentBody, name);
		
		this.$type = 'Star';

		/** @type {Value} */ this.mass = new Value(1.0, units.Mass.M_Sun);
		/** @type {Value} */ this.radius = new Value(1.0, units.Dist.R_Sun);
		/** @type {Value} */ this.density = new Value(1.409, units.Dens.g_cm3);
		/** @type {Value} */ this.temperature = new Value(consts.PHY_SUN_TEMP, units.Temp.K);

		/** @type {Value} */ this.lifespan = new Value(consts.PHY_SUN_LIFESPAN, units.Time.Gy);
		/** @type {Value} */ this.age = new Value(consts.PHY_SUN_LIFESPAN * 0.46, units.Time.Gy);
		/** @type {number} */ this.metallicity = 0.0;
		/** @type {number} */ this.luminosity = 1.0;
		/** @type {string} */ this.type = 'G2';
		/** @type {number} */ this.absMag = 4.83;
		/** @type {number} */ this.bv = 0.046;
		/** @type {string} */ this.color = '#FFF5DC';
	}
}

export class Planet extends Body {
	constructor (parentBody = null, name = 'Terra') {
		super(parentBody, name);
		
		this.$type = 'Planet';

		/** @type {Value} */ this.mass = new Value(1.0, units.Mass.M_Earth);
		/** @type {Value} */ this.radius = new Value(1.0, units.Dist.R_Earth);
		/** @type {Value} */ this.density = new Value(consts.PHY_EARTH_DENSITY, units.Dens.g_cm3);
		/** @type {Value} */ this.temperature = new Value(14, units.Temp.C);

		/** @type {Core} */ this.core = new Core();
		/** @type {Envelope} */ this.envelope = new Envelope();

		/** @type {string} */ this.type = planetTypes.Terrestrial;
		/** @type {Array<RingSystem>} */ this.rings = [];

		/** @type {GenData} */ this.genData = {};
		/** @type {boolean} */ this.hasLife = false;
		/** @type {string|undefined} */ this.lifeOriginHabitat = undefined;
	}
}

//#endregion

//#region | Binary containers

export class Binary extends Body {
	constructor (
		/** @type {Planet|Star|BinaryPlanet|BinaryStar} */ primary,
		/** @type {Planet|Star|BinaryPlanet|BinaryStar} */ secondary,
		sma = new Value(1, units.Dist.AU),
	) {
		super(null, `${primary.name}-${secondary.name}`);

		/** @type {Planet|Star|BinaryPlanet|BinaryStar} */
		this.primary = primary;
		this.primary.parentBody = this;
		this.primary.sma = sma;
		this.primary.companion = secondary;
		
		/** @type {Planet|Star|BinaryPlanet|BinaryStar} */
		this.secondary = secondary;
		this.secondary.parentBody = this;
		this.secondary.sma = sma;
		this.secondary.companion = primary;

		/** @type {string} */
		this.color = '#ffffff';
	}
}

export class BinaryStar extends Binary {
	constructor (
		primary = new Star(),
		secondary = new Star(),
		sma = new Value(15, units.Dist.AU),
	) {
		super(primary, secondary, sma);
		
		this.$type = 'BinaryStar';

		this.combineProperties();
	}
	
	combineProperties() {
		// Combined value
		/** @type {Value} */
		this.mass = new Value(
			this.primary.mass.as(units.Mass.M_Sun) + this.secondary.mass.as(units.Mass.M_Sun), 
			units.Mass.M_Sun);

		// Max value
		/** @type {Value} */
		this.temperature = new Value(Math.max(
			this.primary.temperature.as(units.Temp.K),
			this.secondary.temperature.as(units.Temp.K)
		), units.Temp.K);

		// Equal values, first taken
		/** @type {Value} */
		this.age = this.primary.age;

		// Average value
		/** @type {number} */
		this.metallicity = (this.primary.metallicity + this.secondary.metallicity) / 2;

		// Combined value
		/** @type {number} */
		this.luminosity = this.primary.luminosity + this.secondary.luminosity;
		
		// Weighted average value
		const color_p = utils.parseColor(this.primary.color);
		const color_s = utils.parseColor(this.secondary.color);
		const lumRatio = this.primary.luminosity / this.luminosity;

		const red =   utils.clamp( Math.floor( color_p.r * lumRatio + color_s.r * (1 - lumRatio) ) , 0, 255);
		const green = utils.clamp( Math.floor( color_p.g * lumRatio + color_s.g * (1 - lumRatio) ) , 0, 255);
		const blue =  utils.clamp( Math.floor( color_p.b * lumRatio + color_s.b * (1 - lumRatio) ) , 0, 255);

		const toHex = (colorVal) => colorVal.toString(16).padStart(2, '0');

		/** @type {string} */
		this.color = `#${toHex(red)}${toHex(green)}${toHex(blue)}`;
	}
}

export class BinaryPlanet extends Binary {
	constructor (
		primary = new Planet(),
		secondary = new Planet(),
		sma = new Value(420000, units.Dist.km),
	) {
		super(primary, secondary, sma);
		
		this.$type = 'BinaryPlanet';

		this.combineProperties();
	}

	combineProperties() {
		/** @type {Value} */
		this.mass = new Value(
			this.primary.mass.as(units.Mass.M_Earth) + this.secondary.mass.as(units.Mass.M_Earth), 
			units.Mass.M_Earth); // Combined value
		
		/** @type {GenData} */
		this.genData = {
			seed: this.primary.genData.seed ? `${this.primary.genData.seed}:binary` : undefined,
			impacts: this.primary.genData.impacts,
			sma_init: this.primary.genData.sma_init,
			sma_init_norm: this.primary.genData.sma_init_norm,
			parentStar: this.primary.genData.parentStar,
		};

		/** @type {Value} */ this.radius = this.primary.radius;
		/** @type {Core} */ this.core = this.primary.core;
		/** @type {RingSystem} */ this.rings = [];
	}
}

//#endregion

//#region | Planets components

export class MassComponent {
	/**
	 * @param {Value} mass - Mass component's mass (unit: `Mass`).
	 */
	constructor (mass) {
		/** @type {Value} */ this.mass = mass;
		/** @type {Object} */ this.composition = { };
	}
}

export class Core extends MassComponent {
	/**
	 * @param {Value} mass - Core's mass (unit: `Mass`).
	 * @param {number} f_iron - Iron fraction in the core (0.0-1.0).
	 * @param {number} f_rock - Rock fraction in the core (0.0-1.0).
	 * @param {number} f_ice - Ice fraction in the core (0.0-1.0).
	 */
	constructor (mass=new Value(1.0, units.Mass.M_Earth), f_iron=0.20, f_rock=0.79, f_ice=0.01) {
		super(mass);
		
		/** @type {CoreComposition} */ this.composition = new CoreComposition(f_iron, f_rock, f_ice);
	}
}

export class CoreComposition {
	/**
	 * @param {number} f_iron - Iron fraction in the core (0.0-1.0).
	 * @param {number} f_rock - Rock fraction in the core (0.0-1.0).
	 * @param {number} f_ice - Ice fraction in the core (0.0-1.0).
	 */
	constructor (f_iron, f_rock, f_ice) {
		/** @type {number} */ this.iron = f_iron;
		/** @type {number} */ this.rock = f_rock;
		/** @type {number} */ this.ice = f_ice;
	}
}

export class Envelope extends MassComponent {
	/**
	 * 
	 * @param {Value} mass - Envelope's mass (unit: `Mass`).
	 * @param {number} f_gas - Gas fraction in the envelope (0.0-1.0).
	 * @param {number} f_ice - Ice fraction in the envelope (0.0-1.0).
	 */
	constructor (mass=new Value(0.0, units.Mass.M_Earth), f_gas=0.9, f_ice=0.1) {
		super(mass);

		/** @type {EnvelopeComposition} */ this.composition = new EnvelopeComposition(f_gas, f_ice);
	}
}

export class EnvelopeComposition {
	/**
	 * 
	 * @param {number} f_gas - Gas fraction in the envelope (0.0-1.0).
	 * @param {number} f_ice - Ice fraction in the envelope (0.0-1.0).
	 */
	constructor (f_gas, f_ice) {
		/** @type {number} */ this.gas = f_gas;
		/** @type {number} */ this.ice = f_ice;
	}
}

export class RingSystem {
	/** @param {number} iceFraction - Ice mass fraction of the ring material (0.0-1.0). */
	constructor (
		innerRadius = new Value(1.5, units.Dist.R_Jupiter), 
		outerRadius = new Value(120000, units.Dist.km), 
		originMass = new Value(1.2, units.Mass.M_Moon), 
		iceFraction = 0.5
	) {
		/** @type {Value} */ this.innerRadius = innerRadius;
		/** @type {Value} */ this.outerRadius = outerRadius;
		/** @type {Value} */ this.originMass = originMass;
		/** @type {number} */ this.iceFraction = iceFraction;
	}

	get albedo() {
		const iceFraction = utils.clamp(this.iceFraction, 0, 1);
		const dryAlbedo = 0.15; // Representative rock and iron mixture.
		const iceAlbedo = 0.7;
		return dryAlbedo * (1 - iceFraction) + iceAlbedo * iceFraction;
	}
}

/**
 * Generation data of a planet.
 * 
 * @typedef {Object} GenData
 * 
 * @property {boolean} isMoon - Is the planet a moon of other planet. Affects interior generation.
 * @property {string} moonType - Moon type (`T.moonTypes`)
 * @property {boolean} retrograde - Retrograde orbit flag, assigned for some regular moons.
 * @property {Value} mass - Moon mass (unit: `Mass`).
 * @property {number} [moonDiskIceFraction] - Initial ice mass fraction formed in a circumplanetary disk.
 * 
 * @property {BinaryStar|Star} parentStar - A star that hosts the planet.
 * @property {string} status - Planet's status that is assigned and used during the migration.
 * @property {number} impacts - Giant impacts counter, incremented during the migration, then used during the moons generation.
 * 
 * @property {number} sma_norm - Distance converted to normalized, solar units (AU☉).
 * 
 * @property {number} sma_init - Initial spawn distance, used during the moons generation (AU).
 * @property {number} sma_init_norm - Initial spawn distance converted to normalized, solar units (AU☉).
 * 
 * @property {number} sma_min - Minimum allowed spawn distance, used during the migration (AU).
 * @property {number} sma_max - Maximum allowed spawn distance, used during the migration (AU).
 */

//#endregion

//#region | Enums

export const systemTypes = Object.freeze({
	Single: 'Single',
	Binary: 'Binary',
	Triple: 'Triple',
	Quadruple: 'Quadruple',
});

export const planetTypes = Object.freeze({
	Terrestrial: 'Terrestrial',

	MiniNeptune: 'Mini-Neptune',
	GasDwarf: 'Gas Dwarf',

	IceGiant: 'Ice Giant',
	GasGiant: 'Gas Giant',
	
	BrownDwarf: 'Brown Dwarf',
});

export const moonTypes = Object.freeze({
	Binary: 'Binary',
	Impact: 'Impact',
	Regular: 'Regular'
});

export const lifeHabitats = Object.freeze({
	SubglacialOcean: 'subglacial-ocean',
	WarmSideWater: 'warm-side-water',
	SurfaceWater: 'surface-water',
	SurfaceAmmoniaWater: 'surface-ammonia-water',
	SurfaceMethane: 'surface-methane'
});

export const migrationStatus = Object.freeze({
	Still: 'Still',
	Ejected: 'Ejected',
	Merged: 'Merged',
});

//#endregion
