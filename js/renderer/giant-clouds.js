import aleaPRNG from "../dependencies/aleaPRNG-1.1-mod.js";
import { planetTypes, units } from "../data/types.js";
import consts from "../data/consts.js";
import { getGiantBaseColor } from "../generators/giants/giants.js";
import { clamp, parseColor } from "../utils/utils.js";
import { createSimplexNoise } from "./islands-gen.js";

const TAU = Math.PI * 2;

// Zone, middle clouds, belt, storm and upper haze, in display RGB.
const gasQuiet = ['#F3E2BE', '#C9AD7C', '#AB8C61', '#F3DFB9', '#D9C9A4'];
const gasBanded = ['#F1E6D0', '#CFA982', '#986346', '#AD5239', '#DFD0BA'];
const iceQuiet = ['#BBD9D2', '#8FB8B6', '#789FA0', '#D4E5DF', '#BEDAD6'];
const iceBanded = ['#AFD1D1', '#79A5AD', '#587E8B', '#4D7384', '#A9CAD2'];

function mix(from, to, weight) {
	return from + (to - from) * weight;
}

function smoothstep(low, high, value) {
	const t = clamp((value - low) / (high - low), 0, 1);
	return t * t * (3 - 2 * t);
}

function rgb(hex) {
	const { r, g, b } = parseColor(hex);
	return [r, g, b];
}

function mixRgb(from, to, weight) {
	return from.map((channel, index) => mix(channel, to[index], weight));
}

function getCloudProfile(planet, rng) {
	const icy = planet.type === planetTypes.IceGiant || planet.type === planetTypes.MiniNeptune;
	const dwarf = planet.type === planetTypes.BrownDwarf;
	const baseTemperature = planet.temperature?.as(units.Temp.K);
	const temperature = planet.temperature_eff?.as(units.Temp.K) ?? baseTemperature ?? 100;
	const radius = planet.radius.as(units.Dist.m);
	const gravity = consts.PHY_G * planet.mass.as(units.Mass.kg) / (radius * radius);
	// These are visual proxies for the range of cloud structures, including in older saves.
	const activity = icy
		? smoothstep(0.08, 0.50, planet.F_intrinsic ?? 0.22)
		: smoothstep(11, 26, gravity);
	const variety = clamp(activity * 0.84 + rng.range(0.02, 0.16), 0, 1);
	const cold = 1 - smoothstep(icy ? 100 : 140, icy ? 245 : 230, temperature);
	const baseColor = getGiantBaseColor(planet.type, baseTemperature ?? temperature) ?? '#C7AB86';
	const base = rgb(planet.color ?? baseColor);
	const defaultRgb = rgb(baseColor);
	const customColor = base.some((channel, index) => channel !== defaultRgb[index]);
	const highlight = mixRgb(base, [245, 241, 238], dwarf ? 0.15 : 0.28);
	const deep = base.map(channel => channel * 0.70);
	const warmPalette = [highlight, base, deep, mixRgb(base, highlight, 0.55), mixRgb(base, highlight, 0.32)];
	const quietPalette = icy ? iceQuiet : gasQuiet;
	const bandedPalette = icy ? iceBanded : gasBanded;
	const coldPaletteWeight = dwarf || customColor ? 0 : cold * 0.95;
	const [zone, middle, belt, storm, haze] = warmPalette.map((warm, index) =>
		mixRgb(warm, mixRgb(rgb(quietPalette[index]), rgb(bandedPalette[index]), variety), coldPaletteWeight)
	);

	const bandCount = Math.round(icy ? rng.range(6, 11) : rng.range(12, 19));
	const bandContrast = icy ? mix(0.38, 0.73, variety) : mix(0.58, 1, variety);
	const cloudContrast = dwarf ? 0.53 : mix(0.60, bandContrast, cold);
	const pressure = planet.atmosphere?.pressure?.as(units.Press.atm) ?? 0;
	const hazeDepth = dwarf ? 0.15 : mix(0.27, icy ? mix(0.55, 0.26, variety) : mix(0.58, 0.29, variety), cold);
	const opacity = 1 - Math.exp(-hazeDepth * pressure);
	return {
		zone, middle, belt, storm, bandCount, cloudContrast,
		haze: { r: haze[0], g: haze[1], b: haze[2], opacity },
		stormChance: dwarf ? 0.14 : mix(0.23, mix(0.08, icy ? 0.55 : 0.78, variety), cold),
		polarHood: icy ? cold * mix(0.33, 0.10, variety) : 0,
	};
}

function generateBandProfile(count, rng) {
	const widths = Array.from({ length: count }, () => rng.range(0.62, 1.48));
	const total = widths.reduce((sum, width) => sum + width, 0);
	let edge = 0;
	const bands = widths.map((width, index) => {
		const fraction = width / total;
		const center = edge + fraction * 0.5;
		edge += fraction;
		return { center, density: index % 2 === 0 ? rng.range(0.08, 0.36) : rng.range(0.64, 0.97) };
	});

	const profile = new Float32Array(512);
	let band = 0;
	for (let sample = 0; sample < profile.length; sample++) {
		const latitude = sample / (profile.length - 1);
		while (band < bands.length - 2 && latitude > bands[band + 1].center) band++;
		const from = bands[band];
		const to = bands[band + 1];
		const fraction = (latitude - from.center) / (to.center - from.center);
		profile[sample] = mix(from.density, to.density, smoothstep(0.18, 0.82, fraction));
	}
	return profile;
}

function createStorm(rng, major) {
	const longitude = rng.range(0, TAU);
	const latitude = rng.range(0.14, 0.88) * (rng() < 0.5 ? -1 : 1);
	const halfHeight = major ? rng.range(0.087, 0.14) : rng.range(0.029, 0.056);
	return {
		longitude, latitude, halfHeight,
		halfWidth: halfHeight * (major ? rng.range(1.7, 2.8) : rng.range(1.25, 2.15)) / Math.cos(latitude),
		spin: rng() < 0.5 ? -1 : 1,
		strength: major ? rng.range(0.82, 1) : rng.range(0.29, 0.55),
	};
}

/**
 * Creates a seamless RGB cloud map and an RGBA material map containing two
 * cloud-height gradients, cloud density and storm intensity, respectively.
 */
export function generateGiantCloudMap(planet, systemSeed, width = 256, height = 128) {
	const bodySeed = planet.genData?.seed || planet.genId || planet.name;
	const rng = aleaPRNG(systemSeed ?? '', bodySeed, 'giant-clouds');
	const profile = getCloudProfile(planet, rng);
	const bands = generateBandProfile(profile.bandCount, rng);
	const largeStorm = rng() < profile.stormChance ? createStorm(rng, true) : null;
	const storms = Array.from({ length: Math.floor(rng.range(1, 4)) }, () => createStorm(rng, false));
	if (largeStorm) storms.unshift(largeStorm);
	const { noise3D } = createSimplexNoise(rng, 0.6);

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	const image = ctx.createImageData(width, height);
	const colors = image.data;
	const material = new Uint8Array(width * height * 4);
	const cloudHeights = new Float32Array(width * height);
	const longitudes = Array.from({ length: width }, (_, x) => {
		const angle = (x + 0.5) * TAU / width;
		return { angle, cos: Math.cos(angle), sin: Math.sin(angle) };
	});

	for (let y = 0; y < height; y++) {
		const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
		const cosLat = Math.cos(latitude);
		const sy = Math.sin(latitude);
		const pole = smoothstep(0.79, 0.98, Math.abs(sy));
		const hood = profile.polarHood * pole * (sy < 0 ? 1 : 0.58);
		const nearbyStorms = storms.filter(storm => Math.abs(latitude - storm.latitude) < 1.2 * storm.halfHeight);
		for (let x = 0; x < width; x++) {
			const longitude = longitudes[x];
			const sx = cosLat * longitude.cos;
			const sz = cosLat * longitude.sin;
			const wave = noise3D(sx * 3.2, sy * 8, sz * 3.2);
			const filament = noise3D(sx * 6 + 8.3, sy * 26, sz * 6);
			const detail = noise3D(sx * 17, sy * 51 + 4.2, sz * 17 - 9.5);
			let latitudeOffset = (wave * 0.084 + filament * 0.022) * cosLat;
			let stormTint = 0;
			let stormDensity = 0;
			let stormMask = 0;

			for (const storm of nearbyStorms) {
				const delta = longitude.angle - storm.longitude;
				const dx = (delta - TAU * Math.round(delta / TAU)) / storm.halfWidth;
				const dy = (latitude - storm.latitude) / storm.halfHeight;
				const radius = Math.hypot(dx, dy);
				const envelope = 1 - smoothstep(0.53, 1.16, radius + 0.075 * wave);
				if (envelope <= 0) continue;
				const twist = storm.spin * envelope * 2.1;
				const swirledY = dx * Math.sin(twist) + dy * Math.cos(twist);
				const ribbons = 0.5 + 0.5 * Math.cos(13 * swirledY + radius * 9 + filament * 1.8);
				const strength = envelope * storm.strength;
				latitudeOffset += (swirledY - dy) * storm.halfHeight * strength * 0.55;
				if (strength > stormMask) {
					stormMask = strength;
					stormDensity = mix(0.33, 0.74, ribbons);
					stormTint = strength * mix(0.55, 0.94, ribbons);
				}
			}

			const bandIndex = clamp(((latitude + latitudeOffset) / Math.PI + 0.5) * (bands.length - 1), 0, bands.length - 1);
			const band = Math.floor(bandIndex);
			const bandDensity = mix(bands[band], bands[Math.min(band + 1, bands.length - 1)], bandIndex - band);
			const turbulence = wave * 0.12 + filament * 0.10 + detail * 0.055;
			const zonalDensity = mix(bandDensity, 0.49, pole * 0.69) + turbulence;
			const density = clamp(mix(zonalDensity, stormDensity, stormMask * 0.72), 0, 1);
			const contrast = profile.cloudContrast * (1 - hood * 0.8);
			const colorDensity = clamp((density - 0.5) * contrast + 0.5 + hood, 0, 1);
			const index = y * width + x;
			const offset = index * 4;

			for (let channel = 0; channel < 3; channel++) {
				const cloud = colorDensity < 0.5
					? mix(profile.belt[channel], profile.middle[channel], colorDensity * 2)
					: mix(profile.middle[channel], profile.zone[channel], colorDensity * 2 - 1);
				colors[offset + channel] = mix(cloud, profile.storm[channel], stormTint) * (1 + detail * 0.036);
			}
			colors[offset + 3] = 255;
			cloudHeights[index] = density * 0.78 + turbulence * 0.32;
			material[offset + 2] = Math.round(density * 255);
			material[offset + 3] = Math.round(stormMask * 255);
		}
	}

	for (let y = 0; y < height; y++) {
		const above = Math.max(0, y - 1) * width;
		const below = Math.min(height - 1, y + 1) * width;
		const row = y * width;
		const cosLat = Math.max(0.25, Math.sin(Math.PI * (y + 0.5) / height));
		for (let x = 0; x < width; x++) {
			const left = (x + width - 1) % width;
			const right = (x + 1) % width;
			const gradientU = (cloudHeights[row + right] - cloudHeights[row + left]) * 0.9 / cosLat;
			const gradientV = (cloudHeights[above + x] - cloudHeights[below + x]) * 0.9;
			const offset = (row + x) * 4;
			material[offset] = Math.round(clamp(gradientU * 0.5 + 0.5, 0, 1) * 255);
			material[offset + 1] = Math.round(clamp(gradientV * 0.5 + 0.5, 0, 1) * 255);
		}
	}

	ctx.putImageData(image, 0, 0);
	canvas.materialMap = { data: material, width, height };
	canvas.giantHaze = profile.haze;
	canvas.previewCenterU = largeStorm ? largeStorm.longitude / TAU : 0.5;
	return canvas;
}
