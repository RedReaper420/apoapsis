
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { computeShadowData, applyShadowUniforms } from "./shadows.js";

/**
 * Calculates 3D lighting sources (up to 4 stars) for a planet and updates its shader uniforms
 * and average illumination (sim.lum_avg).
 */
export default function drawLighting() {
	if (!(this instanceof T.Planet))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	// Getting the list of stars (light sources)
	const stars = [];
	const addStar = (s) => {
		if (s && !stars.includes(s)) stars.push(s);
	};
	const parentStar = this.genData.parentStar;
	if (parentStar instanceof T.BinaryStar) {
		addStar(parentStar.primary);
		addStar(parentStar.secondary);
	}
	else if (parentStar) {
		if (parentStar.parentBody instanceof T.BinaryStar) {
			addStar(parentStar);
			addStar(parentStar.parentBody.primary);
			addStar(parentStar.parentBody.secondary);
		}
		else {
			addStar(parentStar);
		}
	}

	let lum_avg = 0;
	const starData = [];

	for (let i = 0; i < stars.length && i < 4; i++) {
		const star = stars[i];
		if (!star || !star.position?.absolute) continue;

		const illum = calculateStarIllumination(star, this);
		lum_avg += illum.visualIntensity;

		const dx = star.position.absolute.x - this.position.absolute.x;
		const dy = star.position.absolute.y - this.position.absolute.y;
		const dz = (star.position.absolute.z ?? 0) - (this.position.absolute.z ?? 0);
		const len = Math.hypot(dx, dy, dz) || 1;

		const sc = utils.parseColor(star.color);
		starData.push({
			star,
			distMeters: len,
			dirX: dx / len,
			dirY: dy / len,
			dirZ: dz / len,
			r: sc.r / 255,
			g: sc.g / 255,
			b: sc.b / 255,
			intensity: illum.visualIntensity
		});
	}

	if (stars.length > 0) {
		lum_avg /= stars.length;
	} else {
		lum_avg = 1.0;
	}
	this.sim.lum_avg = lum_avg;
	b3d.starLights = starData;
	b3d.shadowData = rend.setting_enableLighting
		? computeShadowData(this, starData, rend)
		: null;

	// Update planet shader uniforms if planet mesh exists
	if (b3d.planetMat) {
		const uniforms = b3d.planetMat.uniforms;
		uniforms.uEnableLighting.value = Boolean(rend.setting_enableLighting);
		uniforms.uStarCount.value = starData.length;

		if (this.sim.eyeballOcean && this.parentBody.position?.absolute) {
			// For planets around a stellar pair, use the host barycenter as the heating axis.
			const host = this.parentBody.position.absolute;
			const planet = this.position.absolute;
			uniforms.uEyeballStarDir.value.set(host.x - planet.x, host.y - planet.y, host.z - planet.z).normalize();
		}

		for (let i = 0; i < 4; i++) {
			if (i < starData.length) {
				const s = starData[i];
				uniforms.uStarDirs.value[i].set(s.dirX, s.dirY, s.dirZ);
				uniforms.uStarColors.value[i].set(s.r, s.g, s.b);
				uniforms.uStarIntensities.value[i] = s.intensity;
			} else {
				uniforms.uStarIntensities.value[i] = 0;
			}
		}

		applyShadowUniforms(uniforms, b3d.shadowData, false, true);

		if (this.glowColor && !this.glowColor.endsWith('00')) {
			const gc = utils.parseColor(this.glowColor);
			uniforms.uGlowColor.value.set(gc.r / 255, gc.g / 255, gc.b / 255, gc.a / 255);
		} else {
			uniforms.uGlowColor.value.set(0, 0, 0, 0);
		}
	}
}

/**
 * @param {T.Star} star
 * @param {T.Planet} planet
 */
export function calculateStarIllumination(star, planet) {
	const dx = planet.position.absolute.x - star.position.absolute.x;
	const dy = planet.position.absolute.y - star.position.absolute.y;
	const dz = (planet.position.absolute.z ?? 0) - (star.position.absolute.z ?? 0);
	const distanceMeters = Math.hypot(dx, dy, dz);

	const AU_IN_METERS = 149597870700;
	const distAU = Math.max(0.01, distanceMeters / AU_IN_METERS);

	const hdr = planet.renderer.setting_applyHDR;
	const rawIntensity = star.luminosity / (distAU ** 2);
	const visualIntensity = Math.min(1.0, hdr ? Math.pow(rawIntensity, 1 / 5) : rawIntensity);

	return {
		visualIntensity,
		rawIntensity
	};
}
