
import * as T from "../data/types.js";

import generateBinaryProfile from "./inspector/binary.js";
import generateStarProfile from "./inspector/star.js";
import generatePlanetProfile from "./inspector/planet.js";
import describeBody from "./inspector/description.js";

/**
 * Wrapper function for generation of a body inspector profile.
 * @param {T.BinaryPlanet|T.BinaryStar|T.Planet|T.Star} body 
 */
export function generateProfile(body) {
	const profile = document.createElement('div');
	const description = describeBody(body);
	if (description) {
		const paragraph = document.createElement('p');
		paragraph.className = 'body-description';
		paragraph.textContent = description;
		profile.appendChild(paragraph);
	}

	if (body instanceof T.Binary) {
		const binary = generateBinaryProfile(body);
		profile.appendChild(binary);
	}
	else {
		if (body instanceof T.Star) {
			const star = generateStarProfile(body);
			profile.appendChild(star);
		}
		else {
			const planet = generatePlanetProfile(body);
			profile.appendChild(planet);
		}
	}

	return profile;
}
