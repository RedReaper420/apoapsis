import * as T from "../data/types.js";
import consts from "../data/consts.js";

/** Gets the solar day of a planet orbiting a star or stellar barycenter. */
export function getStellarSynodicDay(planet) {
	const host = planet.parentBody;
	if (!(host instanceof T.Star || host instanceof T.BinaryStar)) return undefined;

	const spin = 2 * Math.PI / planet.rotationPeriod?.as(T.units.Time.s);
	if (!Number.isFinite(spin)) return undefined;

	let meanMotion = planet.orbit?.n;
	if (!(Number.isFinite(meanMotion) && meanMotion > 0)) {
		const distance = planet.sma?.as(T.units.Dist.m);
		const mass = host.mass.as(T.units.Mass.kg) + planet.mass.as(T.units.Mass.kg);
		meanMotion = Math.sqrt(consts.PHY_G * mass / distance ** 3);
		if (!(Number.isFinite(meanMotion) && meanMotion > 0)) return undefined;
	}

	const drift = Math.abs(spin - meanMotion);
	const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(spin), meanMotion);
	return new T.Value(drift <= tolerance ? Infinity : 2 * Math.PI / drift, T.units.Time.s);
}

export function getOrbitalTemperatureModel(planet, synodicDay) {
	const temp = planet.temperature?.as(T.units.Temp.K);
	const t_eq = planet.temperature_eq?.as(T.units.Temp.K);
	const t_eff = planet.temperature_eff?.as(T.units.Temp.K);
	const p = planet.atmosphere?.pressure?.as(T.units.Press.bar);
	const P_sol = synodicDay?.as(T.units.Time.d);
	if (!(temp > 0 && t_eq >= 0 && t_eff > 0 && p >= 0 && P_sol > 0) ||
		![temp, t_eq, t_eff, p].every(Number.isFinite))
		return null;

	const t_int = t_eff - t_eq; // Internal heat
	const e_gh = temp / t_eff; // Greenhouse coefficient

	const p0 = 0.75; // bar
	const f_atm_trans = 1 - Math.exp(-1 * p / p0); // Atmosphere heat transfer

	// Getting surface properties
	const { tau_surf, ocean_trans } = getSurfaceThermalProperties(planet);

	// Total heat transfer (atmosphere + ocean)
	const f_trans = 1 - (1 - f_atm_trans) * (1 - ocean_trans);

	// Time for surface to cool down
	const tau_0 = 20; // days
	const tau_rad = tau_surf + tau_0 * Math.pow(p, 0.8);

	// Solar day
	const rot_ratio = tau_rad / P_sol;

	const f_rot = 1 - Math.exp(-0.75 * rot_ratio); // Rotational smoothing coefficient
	const d_phi = Math.atan(2 * Math.PI * rot_ratio); // Phase shift

	// Subsolar point temperature
	const t_sub = t_eq * ( (1 - f_rot) * Math.SQRT2 + f_rot * Math.pow(4 / Math.PI, 1/4) ) * e_gh;

	// Daily temperature amplitude
	const d_t = (t_sub - t_eq) * (1 - f_rot) * (1 - f_trans);

	// Maximal daytime peak w/ phase shift
	const t_max = t_sub + d_t * Math.cos(d_phi);

	// Night temperature floor
	// With very long solar days the nightside approaches the floor set by heat transport.
	const t_night_floor = t_eq * (0.15 + 0.85 * f_trans);
	const cooling_factor = Math.exp(-1 / (2 * rot_ratio));

	// Interpolation between daytime/mean temperature and night floor
	const t_min_base = t_night_floor + (t_eq - t_night_floor) * (1 - (1 - f_trans) * (1 - cooling_factor));
	const t_min = Math.min(t_eq, t_min_base);

	// Orbit eccentricity accounting
	const orbiter = !planet.genData.isMoon && planet.companion === undefined ? planet : planet.parentBody;
	const eccentricity = orbiter.eccentricity ?? orbiter.orbit?.e ?? 0;
	if (!(eccentricity >= 0 && eccentricity < 1)) return null;
	const atDistance = distanceFactor => {
		const fluxFactor = Math.sqrt(1 / distanceFactor);
		return {
			cold: Math.max(t_int + t_min * fluxFactor, consts.PHY_TEMP_COSMIC_BACKGROUND),
			hot: t_int + t_max * fluxFactor,
		};
	};
	return { atDistance, eccentricity, phaseLag: d_phi };
}

/**
 * Gets the thermal properties of planet's surface.
 * @param {T.Planet} planet
 * @returns {{ tau_surf: number, ocean_trans: number }}
 */
function getSurfaceThermalProperties(planet) {
	const ocean = planet.ocean;
	if (ocean === 'Dry') {
		// Basic heat capacity of a dry regolith
		return { tau_surf: 0.08, ocean_trans: 0.0 };
	}

	const coverage = planet.oceanCover ?? 0;
	let tau_surf = 0;
	let ocean_trans = 0;

	switch (ocean) {
		case 'Lava':
			tau_surf = 1.5;
			ocean_trans = 0.4; // Lava convection
			break;
		case 'Water':
			// Gigantic heat capacity, heat convection
			tau_surf = 30.0;
			ocean_trans = 0.75;
			break;
		case 'Water (frozen)':
			// Average heat capacity, no heat conduction via convection
			tau_surf = 1.2;
			break;
		case 'Ammonia water':
			// Similar to pure water
			tau_surf = 25.0;
			ocean_trans = 0.65;
			break;
		case 'Ammonia water (frozen)':
			tau_surf = 1.0;
			break;
		case 'Methane':
			// Lower heat capacity than water's
			tau_surf = 8.0;
			ocean_trans = 0.5;
			break;
	}
	tau_surf *= coverage;
	ocean_trans *= coverage;

	const landFraction = 1 - coverage;
	tau_surf += landFraction * 0.08;

	return {
		tau_surf: tau_surf,
		ocean_trans: ocean_trans
	};
}
