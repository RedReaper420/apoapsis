
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";

import { getBodyRole } from "../../data/body-role.js";
import generateOrbitSection, { generateMutualOrbitSection } from "./orbit.js";

/**
 * Generates an inspector profile for a binary system.
 * @param {T.BinaryPlanet|T.BinaryStar} body 
 * @returns
 */
export default function generateBinaryProfile(body) {
	const template_binary = document.getElementById('template_binary');
	/** @type {Node} */
	const binary = document.importNode(template_binary.content, true);

	//#region || GENERAL

		binary.querySelector('#bodyRole').textContent = getBodyRole(body);

		//#region | Bodies names & icons
		const body1 = binary.querySelector('#body1');
		const primaryType = body.primary instanceof T.Binary
			? '♋'
			: body.primary instanceof T.Star
				? '☀️'
				: body.primary.type !== T.planetTypes.Terrestrial
					? '🪐'
					: '🌑';
		body1.innerText = `${primaryType} ${body.primary.name}`;

		const body2 = binary.querySelector('#body2');
		const secondaryType = body.secondary instanceof T.Binary
			? '♋'
			: body.secondary instanceof T.Star
				? '☀️'
				: body.secondary.type !== T.planetTypes.Terrestrial
					? '🪐'
					: '🌑';
		body2.innerText = `${secondaryType} ${body.secondary.name}`;
		//#endregion

		//#region | Total mass
		const bodyMassValue = binary.querySelector('#bodyMassValue');
		const bodyMassUnit = binary.querySelector('#bodyMassUnit');
		const bodyMassFit = utils.getFittingValue(
			body.mass,
			T.units.Mass.kg,
			[
				T.units.Mass.M_Moon, 
				T.units.Mass.M_Earth, 
				T.units.Mass.M_Jupiter, 
				T.units.Mass.M_Sun
			],
			0.1
		);
		bodyMassValue.innerText = bodyMassFit.value.toPrecision(3);
		bodyMassUnit.innerText = bodyMassFit.unit;

		const bodyMassKg = binary.querySelector('#bodyMassKg');
		bodyMassKg.innerText = body.mass.as(T.units.Mass.kg).toExponential(3).replace('+','') + ' kg';
		//#endregion

		//#region | Mass split and ratio
		const primaryMass = body.primary.mass.as(T.units.Mass.kg);
		const secondaryMass = body.secondary.mass.as(T.units.Mass.kg);
		const primaryShare = 100 * primaryMass / (primaryMass + secondaryMass);
		binary.querySelector('#binaryMassSplit').textContent = `${primaryShare.toFixed(1)}% + ${(100 - primaryShare).toFixed(1)}%`;
		binary.querySelector('#binaryMassSplitBar').style.width = `${primaryShare}%`;
		binary.querySelector('#binaryMassRatio').textContent = (secondaryMass / primaryMass).toPrecision(3);
		//#endregion
	
	//#endregion

	//#region || ORBIT

		const orbitPlaceholder = binary.querySelector('#orbitPlaceholder');
		orbitPlaceholder.before(generateMutualOrbitSection(body));
		if (body.parentBody) orbitPlaceholder.replaceWith(generateOrbitSection(body));
		else orbitPlaceholder.remove();

	//#endregion

	// ---

	return binary;
}
