import consts from "../../data/consts.js";
import * as T from "../../data/types.js";
import { clamp } from "../../utils/utils.js";

const SOLAR_AGE_GYR = 4.56;

// Bond albedo at zero-albedo irradiation temperature, for M4V, G2V and A8V light.
// Cold solar values are anchored to the solar-system giants. Hot cloud and clear
// regimes are approximations based on Sudarsky et al. (2000), tables 1a and 1b.
// https://arxiv.org/abs/astro-ph/9910504
const gasAlbedo = [
	[90,   0.27, 0.41,  0.47],
	[122,  0.34, 0.503, 0.56],
	[185,  0.49, 0.66,  0.72],
	[225,  0.52, 0.70,  0.77],
	[310,  0.02, 0.12,  0.17],
	[650,  0.14, 0.26,  0.31],
	[1000, 0.01, 0.03,  0.04],
	[1200, 0.01, 0.03,  0.04],
	[1850, 0.51, 0.55,  0.57],
];

const iceAlbedo = [
	[51,   0.20, 0.290, 0.34],
	[64,   0.24, 0.349, 0.40],
	[100,  0.28, 0.39,  0.44],
	[240,  0.17, 0.29,  0.34],
	[450,  0.06, 0.12,  0.16],
	[1000, 0.04, 0.09,  0.12],
	[1750, 0.24, 0.32,  0.37],
];

// Solar-metallicity Sonora Bobcat cooling tracks, sampled in Gyr and K.
// Marley et al. (2021), nc+0.0_co1.0_mass, CC BY 4.0, doi:10.5281/zenodo.5063476.
const coolingTracks = [
	[0.012, [[0.004, 2178], [0.02, 1706], [0.1, 1361], [0.4, 865], [1, 597], [3, 409], [6, 336], [15, 265]]],
	[0.015, [[0.004, 2354], [0.02, 2203], [0.1, 1307], [0.4, 808], [1, 609], [3, 447], [6, 364], [15, 296]]],
	[0.020, [[0.02, 2329], [0.1, 1491], [0.4, 986], [1, 735], [3, 537], [6, 438], [15, 343]]],
	[0.030, [[0.04, 2298], [0.1, 1909], [0.4, 1325], [1, 1003], [3, 712], [6, 578], [15, 441]]],
	[0.040, [[0.1, 2242], [0.4, 1624], [1, 1263], [3, 892], [6, 717], [15, 547]]],
	[0.050, [[0.1, 2474], [0.4, 1901], [1, 1498], [3, 1080], [6, 862], [15, 648]]],
	[0.060, [[0.2, 2435], [0.4, 2151], [1, 1738], [3, 1300], [6, 1047], [15, 781]]],
	[0.070, [[0.4, 2369], [1, 2021], [3, 1692], [6, 1536], [15, 1357]]],
	[0.080, [[0.6, 2450], [1, 2352], [3, 2287], [6, 2286], [15, 2286]]],
];

function smoothstep(fraction) {
	return fraction * fraction * (3 - 2 * fraction);
}

function isIceGiant(planet) {
	return planet.type === T.planetTypes.IceGiant || planet.type === T.planetTypes.MiniNeptune;
}

function getAbsorptance(table, temperature, starTemperature) {
	const solarTemperature = consts.PHY_SUN_TEMP;
	const cooler = starTemperature < solarTemperature;
	const spectralWeight = clamp((starTemperature - solarTemperature) / ((cooler ? 3200 : 7500) - solarTemperature), 0, 1);
	const logAbsorptance = ([, cool, solar, hot]) =>
		Math.log1p(-solar) * (1 - spectralWeight) + Math.log1p(-(cooler ? cool : hot)) * spectralWeight;
	const upper = table.findIndex(([limit]) => temperature <= limit);
	if (upper === 0) return Math.exp(logAbsorptance(table[0]));
	if (upper === -1) return Math.exp(logAbsorptance(table.at(-1)));
	const low = table[upper - 1];
	const high = table[upper];
	const start = logAbsorptance(low);
	const end = logAbsorptance(high);
	// Smoothing in log space keeps the derivative of log(T⁴ * absorptance)
	// positive for the chosen intervals, including brightening cloud transitions.
	const blend = smoothstep(Math.log(temperature / low[0]) / Math.log(high[0] / low[0]));
	return Math.exp(start + (end - start) * blend);
}

function interpolateCooling(points, input, getTemperature) {
	// Some of the higher-mass tracks start later. Hold the nearest tabulated
	// temperature outside each track's age range instead of extrapolating.
	const upper = points.findIndex(([limit]) => input <= limit);
	if (upper === 0) return getTemperature(points[0][1]);
	if (upper === -1) return getTemperature(points.at(-1)[1]);
	const [low, from] = points[upper - 1];
	const [high, to] = points[upper];
	const weight = Math.log(input / low) / Math.log(high / low);
	const start = getTemperature(from);
	return start * (getTemperature(to) / start) ** weight;
}

function calculateIntrinsicFlux(planet) {
	const age = planet.age.as(T.units.Time.Gy);
	const mass = planet.mass.as(T.units.Mass.M_Jupiter);
	const radius = planet.radius.as(T.units.Dist.m);
	const ageFactor = (SOLAR_AGE_GYR / Math.max(age, 0.01)) ** 1.2;
	// The reference power is luminosity divided by 4π, so F = power / R².
	let referencePower;
	if (isIceGiant(planet)) {
		// Bulk ice fraction is a proxy for inhibited heat transport, calibrated to
		// the observed 0.10–0.43 W/m² range of Uranus and Neptune at solar age.
		const ice = planet.envelope?.composition?.ice ?? 0.75;
		const inhibition = clamp((ice - 0.65) / 0.2, 0, 1);
		const referenceFlux = 0.43 * (0.10 / 0.43) ** inhibition;
		referencePower = referenceFlux * 24622e3 ** 2 * (mass / 0.054) ** 1.5;
	} else {
		// Jupiter (7.485 W/m²) and Saturn (2.84 W/m²), using mean radii.
		const jupiter = 7.485 * 69886e3 ** 2;
		const saturn = 2.84 * 58232e3 ** 2;
		const massExponent = Math.log(saturn / jupiter) / Math.log(0.299);
		referencePower = jupiter * mass ** massExponent;
	}
	const coolingFlux = referencePower * ageFactor / radius ** 2;
	const trackWeight = smoothstep(clamp((mass - 10) / 6, 0, 1));
	if (trackWeight === 0) return coolingFlux;
	const trackTemperature = interpolateCooling(coolingTracks, planet.mass.as(T.units.Mass.M_Sun),
		track => interpolateCooling(track, age, temperature => temperature));
	return coolingFlux * (1 - trackWeight) + consts.PHY_SIGMA * trackTemperature ** 4 * trackWeight;
}

export function getStellarOrbiter(planet) {
	let orbiter = planet;
	while (orbiter.parentBody instanceof T.Planet || orbiter.parentBody instanceof T.BinaryPlanet) {
		orbiter = orbiter.parentBody;
	}
	return orbiter;
}

function getIrradiation(planet) {
	const sources = [];
	function addFormation(body, distance, eccentricity) {
		if (body instanceof T.BinaryStar) {
			// Use the separation of the two formations for both members of a distant pair.
			addFormation(body.primary, distance, eccentricity);
			addFormation(body.secondary, distance, eccentricity);
		} else if (body instanceof T.Star && distance > 0) {
			const fluxAtSma = body.luminosity * consts.PHY_SUN_LUMINOSITY / (16 * Math.PI * distance ** 2);
			const e = clamp(eccentricity ?? 0, 0, 0.999);
			sources.push({
				starTemperature: body.temperature.as(T.units.Temp.K),
				mean: fluxAtSma / Math.sqrt(1 - e ** 2),
				min: fluxAtSma / (1 + e) ** 2,
				max: fluxAtSma / (1 - e) ** 2,
			});
		}
	}
	let orbiter = getStellarOrbiter(planet);
	for (let host = orbiter.parentBody; host; orbiter = host, host = host.parentBody) {
		// The component's SMA stores the mutual separation of a close stellar pair.
		const source = host instanceof T.BinaryStar && orbiter.companion ? orbiter.companion : host;
		addFormation(source, orbiter.sma.as(T.units.Dist.m), orbiter.eccentricity);
		for (const companion of host.bodies) {
			if (companion instanceof T.Planet || companion instanceof T.BinaryPlanet || companion === orbiter) continue;
			addFormation(companion, companion.sma.as(T.units.Dist.m), companion.eccentricity);
		}
	}
	return sources;
}

function fluxToTemperature(flux) {
	return (flux / consts.PHY_SIGMA) ** 0.25;
}

function absorbedFlux(planet, sources, sample) {
	const incident = sources.reduce((sum, source) => sum + source[sample], 0);
	const irradiationTemperature = fluxToTemperature(incident);
	const table = isIceGiant(planet) ? iceAlbedo : gasAlbedo;
	const absorbed = planet.type === T.planetTypes.BrownDwarf
		? incident * 0.6
		: sources.reduce((sum, source) => sum + source[sample] * getAbsorptance(table, irradiationTemperature, source.starTemperature), 0);
	return { incident, absorbed };
}

export function setThermalState(planet) {
	const sources = getIrradiation(planet);
	const { incident, absorbed } = absorbedFlux(planet, sources, 'mean');
	const intrinsic = calculateIntrinsicFlux(planet);
	const tidal = planet.F_tidal.total;
	const temperature = fluxToTemperature(absorbed + intrinsic + tidal);
	const kelvin = T.units.Temp.K;
	planet.albedo = incident > 0 ? 1 - absorbed / incident : 0;
	planet.F_intrinsic = intrinsic;
	planet.temperature_bb = new T.Value(fluxToTemperature(incident), kelvin);
	planet.temperature_eq = new T.Value(fluxToTemperature(absorbed), kelvin);
	planet.temperature_eff = new T.Value(temperature, kelvin);
	planet.temperature = new T.Value(temperature, kelvin);
	if (planet.type === T.planetTypes.BrownDwarf) {
		planet.spectralClass = getSpectralClass(fluxToTemperature(intrinsic));
	}

	// Orbitally varying effective radiation, with intrinsic and tidal heat held fixed.
	// In multiple systems the simultaneous extremes give bounds over the orbits.
	const low = absorbedFlux(planet, sources, 'min').absorbed;
	const high = absorbedFlux(planet, sources, 'max').absorbed;
	planet.temperature_min = new T.Value(fluxToTemperature(Math.min(low, absorbed, high) + intrinsic + tidal), kelvin);
	planet.temperature_max = new T.Value(fluxToTemperature(Math.max(low, absorbed, high) + intrinsic + tidal), kelvin);
}

function getSpectralClass(temperature) {
	if (temperature >= 2200) return `M${clamp(7 + (2800 - temperature) / 300, 7, 9).toFixed(1)}`;
	if (temperature >= 1300) return `L${clamp((2200 - temperature) / 100, 0, 9).toFixed(1)}`;
	if (temperature >= 600) return `T${clamp((1300 - temperature) / 70, 0, 9).toFixed(1)}`;
	return `Y${clamp((600 - temperature) / 125, 0, 2.5).toFixed(1)}`;
}
