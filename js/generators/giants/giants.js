
import prng from "../../utils/prng.js";
import * as utils from "../../utils/utils.js";
import * as T from "../../data/types.js";
import consts from "../../data/consts.js";

/**
 * Attempts to generate a thick gas envelope for a planet, subsequently turning it into some type of a giant.
 * 
 * Outcomes:
 * - No gas envelope (an empty envelope is assigned). Planet type is left as `Terrestrial`.
 * - Relatively thin gas envelope is set. Total planet mass < 15 M⊕. Planet type is set as `Mini-Neptune` or `Gas Dwarf`.
 * - Thick gas envelope is set. Total planet mass >= 15 M⊕. Planet type is set as `Ice Giant` or `Gas Giant`.
 * - Extremely thick gas envelope is set. Total planet mass >= 4100 M⊕. Planet type is set as `Brown Dwarf`.
 * 
 * @param {T.Planet} planet - A planet being transformed.
 */
export function makeGasGiant(planet) {
	const sma_norm = planet.genData.sma_init_norm;
	const star = planet.genData.parentStar;
	const starMass = star.mass.as(T.units.Mass.M_Sun);

	const critBaseMin = 5.0;
	const critBaseMax = 20.0;
	const criticalMass = critBaseMin * Math.exp(-0.05 * Math.sqrt(sma_norm)) + (critBaseMax - critBaseMin) * Math.exp(-0.7 * Math.sqrt(sma_norm));

	const coreMass = planet.core.mass.as(T.units.Mass.M_Earth);
	const coreToCritRatio = coreMass / criticalMass;

	let envelopeMass = 0;
	
	const critRatioFactor = Math.pow(coreToCritRatio, 2);
	const metallicityFactor = Math.max(1, 1 + star.metallicity * 0.4);
	const giantProbability = 0.4 * critRatioFactor * metallicityFactor;
	
	const iceGiantProbability = Math.pow(1 + Math.pow(0.3 * sma_norm, -2), -4);
	let isIceGiant = (prng() < iceGiantProbability) && (sma_norm > consts.PHY_DIST_SNOW_LINE);
	
	if (coreToCritRatio >= 0.5) {
		if (prng() < giantProbability) {
			if (planet.genData.isMoon) {
				const parentType = planet.genData.moonType === T.moonTypes.Binary
					? planet.genData.companion.type
					: planet.parentBody.type;
				if (isIceGiant !== (parentType === T.planetTypes.IceGiant)) {
					// Converting a binary companion to the same giant type as the host with a 50% chance.
					if (prng() < 0.5) isIceGiant = !isIceGiant;
				}
			}

			let envelopeMult = 0;
			if (isIceGiant) {
				// Ice Giant
				envelopeMult = prng.range(0.5, 2);
				const dampeningThreshold = 0.9;
				if (envelopeMult > dampeningThreshold) {
					envelopeMult = dampeningThreshold + (envelopeMult - dampeningThreshold) * (1 - Math.exp(-5 * starMass));
				}

				envelopeMult *= utils.randomRangeGaussian(0.8, 1.2);

				envelopeMass = coreMass * envelopeMult;
			}
			else {
				// True Gas Giant

				if (coreToCritRatio > 1.8) // Very massive core - very big chance for a large gas giant
					envelopeMult = prng.range(15, 64);
				else if (coreToCritRatio > 1.1)
					envelopeMult = prng.range(7, 32);
				else 
					envelopeMult = prng.range(3, 16);

				envelopeMult *= utils.randomRangeGaussian(0.9, 1.1);

				// Additional "luck" for enlarged gas giants (enabling super-Jupiters and brown dwarfs)
				if (prng() < (0.05 + star.metallicity * 0.2))
					envelopeMult *= utils.randomRangeGaussian(1.5, 4.5);

				const dampeningThreshold = 4;
				if (envelopeMult > dampeningThreshold) {
					envelopeMult = dampeningThreshold + (envelopeMult - dampeningThreshold) * (1 - Math.exp(-5 * starMass));
				}

				envelopeMass = coreMass * envelopeMult * Math.pow(sma_norm / 6, -0.15);
			}
		}
		else {
			const subNeptuneChance = 0.25 + 0.75 * ( 1 / (1 + Math.exp(-0.50 * (sma_norm - consts.PHY_DIST_SNOW_LINE))) );
			if (prng() < subNeptuneChance) {
				if (isIceGiant) {
					// Mini-Neptune
					envelopeMass = coreMass * prng.range(0.05, 0.5);
				}
				else {
					// Gas Dwarf
					let gasDwarfAllowanceChance = 1 / (1 + Math.exp(-5 * (sma_norm - consts.PHY_DIST_SNOW_LINE * 0.7)));
					if (sma_norm < consts.PHY_DIST_SNOW_LINE * 0.25)
						gasDwarfAllowanceChance = 0;

					if (prng() < gasDwarfAllowanceChance) {
						envelopeMass = coreMass * prng.range(0.05, Math.max(0.10, 1.0 * gasDwarfAllowanceChance));
					}
				}
			}
		}
	}
	
	const totalMass = coreMass + envelopeMass;
	let envelopeIceFraction = isIceGiant
		? prng.range(0.65, 0.85)
		: prng.range(0.05, 0.15) * (0.25 + 0.75 * Math.exp(-0.4 * (totalMass / 300))) * Math.pow(Math.min(sma_norm, consts.PHY_DIST_SNOW_LINE) / consts.PHY_DIST_SNOW_LINE, 3);
	
	if (envelopeMass > 0) {
		if (totalMass >= consts.DEF_BROWN_DWARF_MASS_THRESHOLD) {
			planet.type = T.planetTypes.BrownDwarf;
		}
		else if (totalMass < consts.DEF_SUB_NEPTUNE_MASS_THRESHOLD) {
			planet.type = isIceGiant
				? T.planetTypes.MiniNeptune
				: T.planetTypes.GasDwarf;
		}
		else {
			planet.type = isIceGiant
				? T.planetTypes.IceGiant
				: T.planetTypes.GasGiant;
		}
	}
	
	/*
	// Transfering ices from the core to the envelope
	let envelopeIceMass = envelopeMass * envelopeIceFraction;
	if (envelopeMass > 0) {
		// Core mass subtraction
		const coreIceMass = planet.core.mass * planet.core.composition.ice;
		const coreMassIceless = planet.core.mass - coreIceMass;
		
		// Core fractions corrections
		planet.core.composition.iron /= coreMassIceless / planet.core.mass;
		planet.core.composition.rock /= coreMassIceless / planet.core.mass;
		planet.core.composition.ice = 0;

		// Transfer to the envelope
		envelopeMass += coreIceMass;
		envelopeIceMass += coreIceMass;
		envelopeIceFraction = envelopeIceMass / envelopeMass;
	}
	*/

	return new T.Envelope(
		new T.Value(envelopeMass, T.units.Mass.M_Earth), 
		1.0 - envelopeIceFraction, 
		envelopeIceFraction
	);
}

/**
 * @param {T.Planet} planet 
 */
export function setDummyAtmosphere(planet) {
	planet.atmosphere = {
		scaleHeight: new T.Value(planet.radius.value * 0.05, planet.radius.unit),
		pressure: new T.Value(1, T.units.Press.atm),
		composition: { }
	}
}

// Sudarsky classes I–V, including the intermediate salt-cloud regime.
const gasGiantPalette = [
	{ color: '#D2B48C' },
	{ threshold: 150, halfWidth: 20, color: '#CFECEC' },
	{ threshold: 250, halfWidth: 25, color: '#4682B4' },
	{ threshold: 350, halfWidth: 30, color: '#258285' },
	{ threshold: 900, halfWidth: 75, color: '#1A1A1A' },
	{ threshold: 1200, halfWidth: 75, color: '#ae9191' },
];

const iceGiantPalette = [
	{ color: '#6ebad5' },
	{ threshold: 100, halfWidth: 20, color: '#3b73a0' },
	{ threshold: 300, halfWidth: 40, color: '#7ab0b2' },
	{ threshold: 900, halfWidth: 75, color: '#4A0000' },
	{ threshold: 1300, halfWidth: 75, color: '#ae9191' },
];

function getPaletteColor(temp, palette) {
	let previousColor = palette[0].color;
	for (const { threshold, halfWidth, color } of palette.slice(1)) {
		const start = threshold - halfWidth;
		if (temp <= start) return previousColor;
		if (temp < threshold + halfWidth) {
			const t = (temp - start) / (2 * halfWidth);
			const blend = t * t * (3 - 2 * t);
			const from = utils.parseColor(previousColor);
			const to = utils.parseColor(color);
			const channels = ['r', 'g', 'b'].map(channel => {
				const value = from[channel] + (to[channel] - from[channel]) * blend;
				return Math.round(value).toString(16).padStart(2, '0');
			});
			return `#${channels.join('')}`;
		}
		previousColor = color;
	}
	return previousColor;
}

export function getGiantBaseColor(type, temperature) {
	switch (type) {
		case T.planetTypes.BrownDwarf:
			return '#43202b';
		case T.planetTypes.GasGiant:
		case T.planetTypes.GasDwarf:
			return getPaletteColor(temperature, gasGiantPalette);
		case T.planetTypes.IceGiant:
		case T.planetTypes.MiniNeptune:
			return getPaletteColor(temperature, iceGiantPalette);
	}
}

/**
 * Gets base color for a giant planet and sets properties for its faux-atmosphere.
 * @param {T.Planet} planet 
 */
export function getColor(planet) {
	const temp = planet.temperature.as(T.units.Temp.K);

	// Atmosphere composition settings are done purely for visuals.

	if (planet.type === T.planetTypes.BrownDwarf) {
		planet.atmosphere.composition = {
			H2: 0.95,
			He: 0.05,
		};
	}
	else {
		if (temp >= 1400) {
			planet.atmosphere.composition = {
				SiO2: 0.70,
				CO: 0.20,
				H2O: 0.10,
			};
			planet.atmosphere.scaleHeight.value *= 3;
			planet.atmosphere.pressure.value *= 0.5;
		}
		else if (temp >= 900) {
			planet.atmosphere.composition = {
				NaK: 0.80,
				CO: 0.10,
				H2O: 0.10,
			};
			planet.atmosphere.scaleHeight.value *= 2;
			planet.atmosphere.pressure.value *= 0.5;
		}
		else if (temp >= 350) {
			planet.atmosphere.composition = {
				NaK: 0.30,
				H2O: 0.60,
				CH4: 0.10,
			};
			planet.atmosphere.scaleHeight.value *= 1.5;
		}
		else if (temp >= 250) {
			planet.atmosphere.composition = {
				H2O: 0.85,
				CH4: 0.10,
				NH3: 0.05,
			};
		}
		else if (temp >= 150) {
			planet.atmosphere.composition = {
				H2O: 0.85,
				CH4: 0.10,
				NH3: 0.05,
			};
		}
		else {
			planet.atmosphere.composition = {
				NH3: 0.65,
				H2O: 0.25,
				CH4: 0.10,
			};
		}
	}
	
	return getGiantBaseColor(planet.type, temp);
}
