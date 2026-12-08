import consts from "../../data/consts.js";
import * as T from "../../data/types.js";
import { clamp } from "../../utils/utils.js";
import { getMolarMass } from "./atmosphere.js";
import { getWaterSaturationPressure } from "./ocean.js";

const WATER_MOLAR_MASS = consts.PHY_MOLAR_MASSES.H2O / 1000;
export const HYDROGEN_MOLAR_MASS = consts.PHY_MOLAR_MASSES.H2 / 2000; // Atomic H, kg/mol
export const HYDROGEN_MASS_FRACTION = 2 * HYDROGEN_MOLAR_MASS / WATER_MOLAR_MASS;
const OXYGEN_PER_HYDROGEN = (1 - HYDROGEN_MASS_FRACTION) / HYDROGEN_MASS_FRACTION;
const AVOGADRO = 6.02214076e23;
export const WATER_MOLECULE_MASS = WATER_MOLAR_MASS / AVOGADRO;
// Approximate Ly-alpha absorption cross section of H2O, m² per molecule.
// https://digital.library.adelaide.edu.au/server/api/core/bitstreams/97b18137-ec90-4227-9063-34a7c5f7fd00/content#page=41
const WATER_UV_CROSS_SECTION = 1.5e-21;

// Reference H–O flow from Luger & Barnes (2015), section 2.4.2. SI units.
// https://doi.org/10.1089/ast.2014.1231
const FLOW_TEMPERATURE = 400;
const BINARY_DIFFUSION_PARAMETER = 4.8e19 * FLOW_TEMPERATURE ** 0.75;

const EMPTY_RATES = Object.freeze({ hydrogen: 0, oxygen: 0 });

export function getWaterColumnAbsorption(mass, area) {
	return -Math.expm1(-WATER_UV_CROSS_SECTION * mass / (WATER_MOLECULE_MASS * area));
}

export function getWaterEscapeRates(atmosphere, climate, gravity, area, thermalBudget) {
	const surfaceWaterFraction = atmosphere.composition.H2O ?? 0;
	if (surfaceWaterFraction === 0 || thermalBudget <= 0) return EMPTY_RATES;

	const pressure = atmosphere.pressure.as(T.units.Press.Pa);
	const upperWaterFraction = getUpperWaterFraction(surfaceWaterFraction, pressure, climate);
	const steamShare = smoothTransition(upperWaterFraction, 0.5, 0.9);
	const diffusion = BINARY_DIFFUSION_PARAMETER * gravity / (consts.PHY_R_GAS * FLOW_TEMPERATURE);
	const particleFluxToMassRate = area * HYDROGEN_MOLAR_MASS / AVOGADRO;
	const dragThreshold = 10 * diffusion * HYDROGEN_MOLAR_MASS * particleFluxToMassRate;

	// In the steam limit, O escape is proportional to the H flux above the crossover threshold.
	// Solve the two rates together so both draw from the same thermal budget.
	const dragRatio = OXYGEN_PER_HYDROGEN * steamShare;
	const hydrogenEnergyLimit = thermalBudget - Math.max(0, thermalBudget - dragThreshold) * dragRatio / (1 + dragRatio);

	let hydrogen = hydrogenEnergyLimit;
	if (steamShare < 1) {
		let dryMolarMass = 0;
		for (const [gas, fraction] of Object.entries(atmosphere.composition)) {
			if (gas === 'H2O') continue;
			dryMolarMass += fraction * getMolarMass(gas) / 1000;
		}
		dryMolarMass /= 1 - surfaceWaterFraction;
		// Dissociation of one H2O molecule adds two H atoms and one O atom.
		const hydrogenFraction = 2 * upperWaterFraction / (1 + 2 * upperWaterFraction);
		const diffusionLimit = diffusion * Math.max(0, dryMolarMass - HYDROGEN_MOLAR_MASS)
			* hydrogenFraction * particleFluxToMassRate / (1 - steamShare);
		hydrogen = Math.min(hydrogen, diffusionLimit);
	}
	const oxygen = dragRatio * Math.max(0, hydrogen - dragThreshold);
	return { hydrogen, oxygen };
}

function getUpperWaterFraction(surfaceWaterFraction, pressure, { temperature, effectiveTemperature }) {
	const dryPressure = pressure * (1 - surfaceWaterFraction);
	if (dryPressure === 0) return surfaceWaterFraction;

	// Moisture number from Wordsworth & Pierrehumbert (2014), with a diatomic heat capacity.
	// https://doi.org/10.1088/2041-8205/785/2/L20
	const moisture = surfaceWaterFraction / (1 - surfaceWaterFraction)
		* WATER_MOLAR_MASS * 2.5e6 / (3.5 * consts.PHY_R_GAS * temperature);
	const moistShare = smoothTransition(moisture, 0.5, 1.5);
	if (moistShare === 1) return surfaceWaterFraction;
	// Use an Earth-like cold trap at low forcing and warm it with the radiating temperature.
	// Allow for cooling below the gray-atmosphere skin temperature.
	const trapTemperature = Math.min(temperature, Math.max(195, 0.75 * effectiveTemperature));
	const trapVaporPressure = getWaterSaturationPressure(trapTemperature);
	if (trapVaporPressure === Infinity) return surfaceWaterFraction;
	const trapFraction = Math.min(surfaceWaterFraction, trapVaporPressure / (0.2 * dryPressure + trapVaporPressure));
	return trapFraction + (surfaceWaterFraction - trapFraction) * moistShare;
}

function smoothTransition(value, lower, upper) {
	const share = clamp((value - lower) / (upper - lower), 0, 1);
	return share ** 2 * (3 - 2 * share);
}

export function getRockOxygenCapacity(rockMass) {
	// Approximate an accessible layer containing 1% of the silicate mass, with 8% FeO.
	// Oxidizing four FeO molecules consumes one O2 molecule.
	return rockMass * 0.01 * 0.08 * consts.PHY_MOLAR_MASSES.O2 / (4 * 71.844);
}
