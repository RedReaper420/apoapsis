
import * as T from "../../data/types.js";
import consts from "../../data/consts.js";
import aleaPRNG from "../../dependencies/aleaPRNG-1.1-mod.js";
import { clamp } from "../../utils/utils.js";

import * as ocean from "./ocean.js";
import * as atmosphere from "./atmosphere.js";

const GAS_ALBEDO = {
	H2O: 0.65,
	CH4: 0.35,
	NH3: 0.55,
	SO2: 0.85,
	SiO2: 0.5,
};

/**
 * Calculates maximal mountain height for a planet.
 * @param {T.Planet} planet 
 * @returns {T.Value} (unit: `Dist`)
 */
export function calculateMountainHeight(planet) {
	if (planet.type !== T.planetTypes.Terrestrial)
		return new T.Value(0, T.units.Dist.m);

	const f_iron = planet.core.composition.iron;
	const f_rock = planet.core.composition.rock;
	const f_ice = planet.core.composition.ice;

	// Total non-iron surface-forming materials
	const f_crust = f_rock + f_ice;

	// If, somehow, we've got a sphere of pure iron
	if (f_crust <= 0.001)
		return new T.Value(0, T.units.Dist.m);

	// Normalize crust composition (rock vs ice ratio on the surface)
	const rock_ratio = f_rock / f_crust;
	const ice_ratio = f_ice / f_crust;

	/** Crust material yield strength, Pa */
	const mat_yield = (2e8 * rock_ratio) + (1e7 * ice_ratio);

	/** Crust material density, kg/m³ (density of the mountain itself) */
	const rho_mat = (3000 * rock_ratio) + (920 * ice_ratio);
	
	const R = planet.radius.as(T.units.Dist.m);
	const g = planet.g.as(T.units.Acc.m_s2);

	/**
	 * Hydrostatic unconstrained height (m) taken by this formula:
	 * 
	 * `h_max ~= σ_yield / (ρ_rock * g)`, where:
	 * 
	 * - `σ_yield` - rock compressive strength (yield strength), Pa
	 * - `ρ_rock` - rock density, kg/m³
	 * - `g` - gravitational acceleration, m/s²
	 */
	const h_0 = mat_yield / (rho_mat * g);

	/**
	 * Geometrically corrected height for small bodies.
	 * `h_geo = h_0 / (1 - (h_0 / R))`
	 */
	const h_geo = (h_0 / R) < 0.7
		? h_0 / (1 - (h_0 / R))
		: 0.3 * R; // Smooth cap for small bodies where gravity drops off significantly with altitude

	// Estimating litosphere thickness
	const R_Earth = planet.radius.as(T.units.Dist.R_Earth);

	// Base lithosphere fraction for silicate body (smaller bodies cool deeper)
	const lithoFraction = Math.min(0.8, 0.03 * Math.pow(R_Earth, -0.8));

	/*
	Mercury-like planets correction.
	High iron content means a massive metal core and a thin silicate mantle/crust.
	The thickness of the silicate mantle scales roughly as (1 - f_iron)^(1/3).
	Heavy iron cores also accelerate cooling (iron conducts heat faster than rock).
	*/
	const mantleVolumeFactor = Math.pow(Math.max(0.01, 1.0 - f_iron), 1/3);
	
	// Ice lithospheres deform/relax much faster under lower temperatures 
	const compositionSoftening = 1.0 - (0.7 * ice_ratio); 

	// Younger planets have thinner lithospheres
	const age_Gy = planet.age.as(T.units.Time.Gy);
	const ageFactor = Math.min(1.5, Math.sqrt(age_Gy / 4.5));

	// Litosphere thickness is capped by the actual physical thickness of the mantle shell
	const maxPossibleMantleThickness = R * mantleVolumeFactor;
	const T_c_estimated = R * lithoFraction * compositionSoftening * ageFactor;

	const T_c = Math.min(T_c_estimated, maxPossibleMantleThickness * 0.8);
	
	// Elastic support limit: mountains rarely exceed ~25% of effective lithosphere thickness
	const h_max = Math.min(h_geo, T_c * 0.25);

	return new T.Value(h_max, T.units.Dist.m);
}

/**
 * Assumes the planet's albedo based on the planet's composition and blackbody temperature.
 * @param {T.Planet} planet 
 * @returns
 */
export function assumeAlbedo(planet) {
	const temp = planet.temperature_bb.as(T.units.Temp.K);
	
	const f_iron = planet.core.composition.iron;
	const f_rock = planet.core.composition.rock;
	const f_mat = f_iron + f_rock;
	
	const rockAlbedo = 0.1 * (f_iron / f_mat) + 0.2 * (f_rock / f_mat);

	const f_ice = planet.core.composition.ice;
	const iceToWaterRegime = 1 / (1 + Math.exp(0.2 * (temp - 130)));
	const iceAlbedo = (f_ice ** (1/6)) * ( (0.7 * iceToWaterRegime) + (0.3 * (1 - iceToWaterRegime)) );

	return rockAlbedo + iceAlbedo;
}


/**
 * Calculates planet's albedo based on its surface and atmosphere properties.
 * @param {T.Planet} planet 
 */
export function calculateAlbedo(planet, surface = planet) {
	if (planet.type !== T.planetTypes.Terrestrial)
		return planet.albedo;

	const f_iron = planet.core.composition.iron;
	const f_rock = planet.core.composition.rock;
	const f_mat = f_iron + f_rock;

	const albedo_land = f_mat > 0 ? (0.1 * f_iron + 0.2 * f_rock) / f_mat : 0.2;
	
	let albedo_ocean = surface.oceanAlbedo;
	if (albedo_ocean === undefined) {
		const liqConfig = { lava: 0.04, water: 0.06, methane: 0.02, ammonia: 0.05 };
		const ocean = surface.ocean.toLowerCase();
		albedo_ocean = 0;
		for (const liq in liqConfig) {
			if (ocean.includes(liq)) {
				albedo_ocean = ocean.includes('frozen') ? 0.7 : liqConfig[liq];
				break;
			}
		}
	}

	const iceCover = surface.surfaceIceCover ?? 0;
	const albedo_surface = albedo_land * (1 - surface.oceanCover - iceCover)
		+ albedo_ocean * surface.oceanCover + 0.7 * iceCover;

	const pressure = surface.atmosphere.pressure.as(T.units.Press.atm);
	let albedo_atmosphere_comp = 0;
	for (const [gas, fraction] of Object.entries(surface.atmosphere.composition)) {
		const albedo = GAS_ALBEDO[gas];
		if (!albedo || fraction <= 0) continue;
		
		// Scale each contribution by its own column, using the existing 0.01 atm optical depth scale.
		const partialPressure = pressure * fraction;
		const reflectanceFactor = -Math.expm1(-partialPressure / 0.01);
		albedo_atmosphere_comp += albedo * Math.pow(fraction, 1/3) * reflectanceFactor;
	}
	albedo_atmosphere_comp = Math.min(0.8, albedo_atmosphere_comp) + Math.pow(Math.max(0, albedo_atmosphere_comp - 0.8), 3);
	const albedo_atmosphere_press = 0.5 * (1 - Math.exp(-0.05 * pressure));
	const albedo_atmosphere = Math.max(albedo_atmosphere_comp, albedo_atmosphere_press);

	return Math.min(0.95, albedo_atmosphere + (1 - albedo_atmosphere) ** 2 * albedo_surface);
}

const COOL_SILICATE = [137, 145, 153];
const WARM_SILICATE = [181, 157, 121];
const BASALT = [72, 76, 84];
const OXIDIZED_ROCK = [176, 97, 56];

/**
 * Gets the base color of exposed rock using composition and surface history.
 * @param {T.Planet} planet
 * @returns {string} Hex color `#RRGGBB`
 */
export function getColor(planet) {
	const { iron = 0, rock = 0 } = planet.core?.composition ?? {};
	const dryFraction = iron + rock;
	if (!Number.isFinite(dryFraction) || dryFraction <= 0) return '#8d8a84';

	const dryIronShare = clamp(iron / dryFraction, 0, 1);
	const rng = aleaPRNG(planet.genData?.seed ?? planet.name ?? 'planet', 'land-color');
	const warmth = rng();
	const hasLava = planet.ocean === 'Lava';
	const basaltShare = clamp(0.08 + 0.55 * rng() + 0.40 * dryIronShare + (hasLava ? 0.48 : 0), 0, 1);
	const brightness = (0.94 + 0.12 * rng()) * (1 - 0.20 * dryIronShare);
	const oxidation = planet.planetEvolution?.rockOxidationFraction ?? 0;
	const ochreShare = Math.sqrt(oxidation) * (hasLava ? 0.14 : 0.72);
	const rgb = COOL_SILICATE.map((coolChannel, i) => {
		const silicate = coolChannel + (WARM_SILICATE[i] - coolChannel) * warmth;
		const rockColor = silicate + (BASALT[i] - silicate) * basaltShare;
		const weathered = rockColor + (OXIDIZED_ROCK[i] - rockColor) * ochreShare;
		return Math.round(weathered * brightness).toString(16).padStart(2, '0');
	});
	return '#' + rgb.join('');
}

/** Sets the rock and dry basin colors after the climate and life simulation. */
export function setLandColors(planet) {
	planet.color = getColor(planet);
	const oxidation = planet.planetEvolution?.rockOxidationFraction ?? 0;
	planet.landColorVariation = 0.65 + 0.35 * oxidation;
	if (planet.ocean === 'Dry') ocean.setDryBasinColor(planet);
}

// Astrobiological vegetation palette stops by effective stellar temperature (K)
const VEGETATION_SPECTRUM_STOPS = Object.freeze([
	Object.freeze({ temp: 2300,  r: 30,  g: 18,  b: 36  }), // Late M: near-black deep plum
	Object.freeze({ temp: 3000,  r: 58,  g: 25,  b: 58  }), // Mid M: dark purple-burgundy
	Object.freeze({ temp: 3700,  r: 122, g: 41,  b: 50  }), // M/K boundary: crimson-burgundy
	Object.freeze({ temp: 4400,  r: 168, g: 88,  b: 36  }), // Mid K: autumn amber / burnt orange
	Object.freeze({ temp: 5200,  r: 125, g: 128, b: 38  }), // K/G boundary: olive-chartreuse
	Object.freeze({ temp: 5772,  r: 54,  g: 128, b: 46  }), // Solar G2: Earth chlorophyll green
	Object.freeze({ temp: 6000,  r: 45,  g: 124, b: 72  }), // G/F boundary: emerald green
	Object.freeze({ temp: 6700,  r: 38,  g: 122, b: 108 }), // Mid F: teal-cyan
	Object.freeze({ temp: 7300,  r: 44,  g: 125, b: 140 }), // F/A boundary: blue-teal
	Object.freeze({ temp: 10000, r: 68,  g: 138, b: 172 }), // A/B boundary: glaucous azure
	Object.freeze({ temp: 20000, r: 107, g: 158, b: 194 }), // B/O stars: pale silvery blue
]);

/**
 * Computes luminosity-weighted effective temperature (K) for a Star or BinaryStar.
 * @param {T.Star|T.BinaryStar|null|undefined} starBody
 * @returns {number}
 */
function getStarEffectiveTempK(starBody) {
	if (!starBody) return 5772;

	if (starBody.$type === 'BinaryStar' || (starBody.primary && starBody.secondary)) {
		const lum1 = Math.max(0, Number(starBody.primary?.luminosity) || 0);
		const lum2 = Math.max(0, Number(starBody.secondary?.luminosity) || 0);
		const t1 = getStarEffectiveTempK(starBody.primary);
		const t2 = getStarEffectiveTempK(starBody.secondary);
		const totalLum = lum1 + lum2;
		return totalLum > 0 ? (t1 * lum1 + t2 * lum2) / totalLum : Math.max(t1, t2);
	}

	if (starBody.temperature && typeof starBody.temperature.as === 'function') {
		return starBody.temperature.as(T.units.Temp.K);
	}
	if (typeof starBody.temperature?.value === 'number') {
		return starBody.temperature.value;
	}
	return 5772;
}

/**
 * Gets surface vegetation color for a terrestrial planet with complex life (`life >= 4`)
 * according to the host star's spectrum.
 * @param {T.Planet} planet
 * @returns {string|null} Hex color `#RRGGBB` or `null` if no visible vegetation
 */
export function getVegetationColor(planet) {
	if (!planet || planet.type !== T.planetTypes.Terrestrial || (planet.life ?? 0) < 4) {
		return null;
	}

	const parentStar = planet.genData?.parentStar;
	let tempK = getStarEffectiveTempK(parentStar);

	const secondStar = planet.genData?.secondStar;
	const smaNorm1 = Number(planet.genData?.sma_norm);
	const smaNorm2 = Number(planet.genData?.secondStarSmaNorm);
	if (secondStar && Number.isFinite(smaNorm1) && smaNorm1 > 0 && Number.isFinite(smaNorm2) && smaNorm2 > 0) {
		const flux1 = 1 / (smaNorm1 * smaNorm1);
		const flux2 = 1 / (smaNorm2 * smaNorm2);
		const temp2 = getStarEffectiveTempK(secondStar);
		tempK = (tempK * flux1 + temp2 * flux2) / (flux1 + flux2);
	}

	const stops = VEGETATION_SPECTRUM_STOPS;
	let r = stops[0].r;
	let g = stops[0].g;
	let b = stops[0].b;

	if (tempK <= stops[0].temp) {
		r = stops[0].r;
		g = stops[0].g;
		b = stops[0].b;
	} else if (tempK >= stops[stops.length - 1].temp) {
		const last = stops[stops.length - 1];
		r = last.r;
		g = last.g;
		b = last.b;
	} else {
		for (let i = 0; i < stops.length - 1; i++) {
			const s0 = stops[i];
			const s1 = stops[i + 1];
			if (tempK >= s0.temp && tempK <= s1.temp) {
				const t = (tempK - s0.temp) / (s1.temp - s0.temp);
				const smoothT = t * t * (3 - 2 * t);
				r = Math.round(s0.r + (s1.r - s0.r) * smoothT);
				g = Math.round(s0.g + (s1.g - s0.g) * smoothT);
				b = Math.round(s0.b + (s1.b - s0.b) * smoothT);
				break;
			}
		}
	}

	const toHex = (val) => Math.max(0, Math.min(255, val)).toString(16).padStart(2, '0');
	return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * @see {@link atmosphere.generateAtmosphere}
 * @param {T.Planet} planet 
 */
export function generateAtmosphere(planet) {
	atmosphere.generateAtmosphere(planet);
	ocean.initializeSurfaceWater(planet);
}

/**
 * @see {@link atmosphere.setSurfaceTemperature}
 * @param {T.Planet} planet 
 */
export function setSurfaceTemperature(planet) {
	return atmosphere.setSurfaceTemperature(planet);
}

/**
 * Recalculates ocean, atmospheric water and surface temperature together.
 * @param {T.Planet} planet 
 */
export function setOcean(planet, previousTemperature) {
	if (planet.type !== T.planetTypes.Terrestrial) return;

	const { atmosphere: gasState, gasMasses, ...surface } = calculateSurfaceClimate(planet, undefined, undefined, previousTemperature);
	const previousOcean = planet.ocean;
	Object.assign(planet, surface);
	Object.assign(planet.atmosphere, gasState);
	ocean.setOceanAppearance(planet, previousOcean);
}

export function calculateSurfaceClimate(planet, gasMasses, surfaceWaterMass, previousTemperature, pressurePerMass) {
	const calculateOcean = ocean.createOceanModel(planet, gasMasses, surfaceWaterMass, pressurePerMass);
	const blackBodyTemperature = planet.temperature_bb?.as(T.units.Temp.K);
	const tidalFlux = planet.F_tidal?.total ?? 0;
	const initialTemperature = blackBodyTemperature === undefined
		? planet.temperature_eff.as(T.units.Temp.K)
		: calculateEffectiveTemperature(blackBodyTemperature, tidalFlux);
	const evaluateClimate = trialTemperature => {
		const surface = calculateOcean(trialTemperature);
		const albedo = calculateAlbedo(planet, surface);
		const equilibriumTemperature = blackBodyTemperature === undefined
			? undefined
			: blackBodyTemperature * (1 - albedo) ** 0.25;
		const effectiveTemperature = equilibriumTemperature === undefined
			? initialTemperature
			: calculateEffectiveTemperature(equilibriumTemperature, tidalFlux);
		const temperature = atmosphere.calculateSurfaceTemperature(effectiveTemperature, surface.atmosphere);
		return {
			surface, albedo, equilibriumTemperature, effectiveTemperature, temperature,
			residual: temperature - trialTemperature,
		};
	};

	const result = solveClimate(evaluateClimate, previousTemperature ?? initialTemperature);
	return {
		...result.surface,
		albedo: result.albedo,
		temperature_eq: result.equilibriumTemperature === undefined
			? planet.temperature_eq
			: new T.Value(result.equilibriumTemperature, T.units.Temp.K),
		temperature_eff: new T.Value(result.effectiveTemperature, T.units.Temp.K),
		temperature: new T.Value(result.temperature, T.units.Temp.K),
	};
}

export function calculateEffectiveTemperature(equilibriumTemperature, tidalFlux) {
	return (equilibriumTemperature ** 4 + tidalFlux / consts.PHY_SIGMA) ** 0.25;
}

function solveClimate(evaluateClimate, initialTemperature) {
	const tolerance = 0.001; // K
	let temperature = initialTemperature;
	let best = evaluateClimate(temperature);
	let state = best;

	// Begin from the previous climate during evolution, or from stellar and tidal heating on a new planet.
	for (let i = 0; i < 48; i++) {
		if (Math.abs(state.residual) <= tolerance) return state;
		temperature += state.residual / 2;
		state = evaluateClimate(temperature);
		if (Math.abs(state.residual) < Math.abs(best.residual)) best = state;
	}
	if (Math.abs(best.residual) <= tolerance) return best;

	// Bracket a solution if the damped iteration stalls near a phase boundary.
	let lower = 0;
	let upper = Math.max(1, temperature, initialTemperature);
	for (let i = 0; i < 16 && evaluateClimate(upper).residual > 0; i++) upper *= 2;

	for (let i = 0; i < 40; i++) {
		const trialTemperature = (lower + upper) / 2;
		state = evaluateClimate(trialTemperature);
		if (Math.abs(state.residual) <= tolerance) return state;
		if (Math.abs(state.residual) < Math.abs(best.residual)) best = state;
		if (state.residual > 0) lower = trialTemperature;
		else upper = trialTemperature;
		if (upper - lower <= 1e-8) break;
	}
	return best;
}
