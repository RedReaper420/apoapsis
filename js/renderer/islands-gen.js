
import aleaPRNG from "../dependencies/aleaPRNG-1.1-mod.js";
import prng from "../utils/prng.js";
import * as utils from "../utils/utils.js";

// The default kernel gives continuous 3D slopes for displaced geometry.
export function createSimplexNoise(rng = Math.random, radiusSq3D = 0.5) {
	const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
	const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

	const p = new Uint8Array(256);
	for (let i = 0; i < 256; i++)
		p[i] = Math.floor(rng() * 256);
	
	const perm = new Uint8Array(512);
	const permMod12 = new Uint8Array(512);
	for (let i = 0; i < 512; i++) {
		perm[i] = p[i & 255];
		permMod12[i] = (perm[i] % 12);
	}

	const grad3 = new Float32Array([
		1,1, -1,1, 1,-1, -1,-1,
		1,0, -1,0, 1,0, -1,0,
		0,1, 0,-1, 0,1, 0,-1
	]);

	const grad3d = new Float32Array([
		 1, 1, 0,  -1, 1, 0,   1,-1, 0,  -1,-1, 0,
		 1, 0, 1,  -1, 0, 1,   1, 0,-1,  -1, 0,-1,
		 0, 1, 1,   0,-1, 1,   0, 1,-1,   0,-1,-1
	]);

	const F3 = 1.0 / 3.0;
	const G3 = 1.0 / 6.0;
	const scale3D = 32.0 * (0.6 / radiusSq3D) ** 4;

	return {
		reseed(rng = Math.random) {
			for (let i = 0; i < 256; i++)
				p[i] = Math.floor(rng() * 256);
			for (let i = 0; i < 512; i++) {
				perm[i] = p[i & 255];
				permMod12[i] = (perm[i] % 12);
			}
		},
		noise2D(xin, yin) {
			let n0, n1, n2;
			let s = (xin + yin) * F2;
			let i = Math.floor(xin + s);
			let j = Math.floor(yin + s);
			let t = (i + j) * G2;
			let X0 = i - t;
			let Y0 = j - t;
			let x0 = xin - X0;
			let y0 = yin - Y0;
			let i1, j1;
			if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
			let x1 = x0 - i1 + G2;
			let y1 = y0 - j1 + G2;
			let x2 = x0 - 1.0 + 2.0 * G2;
			let y2 = y0 - 1.0 + 2.0 * G2;
			let ii = i & 255;
			let jj = j & 255;
			let gi0 = permMod12[ii + perm[jj]];
			let gi1 = permMod12[ii + i1 + perm[jj + j1]];
			let gi2 = permMod12[ii + 1 + perm[jj + 1]];
			let t0 = 0.5 - x0 * x0 - y0 * y0;
			if (t0 < 0) n0 = 0.0;
			else { t0 *= t0; n0 = t0 * t0 * (grad3[gi0*2] * x0 + grad3[gi0*2+1] * y0); }
			let t1 = 0.5 - x1 * x1 - y1 * y1;
			if (t1 < 0) n1 = 0.0;
			else { t1 *= t1; n1 = t1 * t1 * (grad3[gi1*2] * x1 + grad3[gi1*2+1] * y1); }
			let t2 = 0.5 - x2 * x2 - y2 * y2;
			if (t2 < 0) n2 = 0.0;
			else { t2 *= t2; n2 = t2 * t2 * (grad3[gi2*2] * x2 + grad3[gi2*2+1] * y2); }
			return 70.0 * (n0 + n1 + n2); // [-1, 1]
		},
		noise3D(xin, yin, zin) {
			let n0, n1, n2, n3;
			const s = (xin + yin + zin) * F3;
			const i = Math.floor(xin + s);
			const j = Math.floor(yin + s);
			const k = Math.floor(zin + s);
			const t = (i + j + k) * G3;
			const X0 = i - t;
			const Y0 = j - t;
			const Z0 = k - t;
			const x0 = xin - X0;
			const y0 = yin - Y0;
			const z0 = zin - Z0;
			let i1, j1, k1, i2, j2, k2;
			if (x0 >= y0) {
				if (y0 >= z0) { i1=1; j1=0; k1=0; i2=1; j2=1; k2=0; }
				else if (x0 >= z0) { i1=1; j1=0; k1=0; i2=1; j2=0; k2=1; }
				else { i1=0; j1=0; k1=1; i2=1; j2=0; k2=1; }
			} else {
				if (y0 < z0) { i1=0; j1=0; k1=1; i2=0; j2=1; k2=1; }
				else if (x0 < z0) { i1=0; j1=1; k1=0; i2=0; j2=1; k2=1; }
				else { i1=0; j1=1; k1=0; i2=1; j2=1; k2=0; }
			}
			const x1 = x0 - i1 + G3;
			const y1 = y0 - j1 + G3;
			const z1 = z0 - k1 + G3;
			const x2 = x0 - i2 + 2.0 * G3;
			const y2 = y0 - j2 + 2.0 * G3;
			const z2 = z0 - k2 + 2.0 * G3;
			const x3 = x0 - 1.0 + 3.0 * G3;
			const y3 = y0 - 1.0 + 3.0 * G3;
			const z3 = z0 - 1.0 + 3.0 * G3;
			const ii = i & 255;
			const jj = j & 255;
			const kk = k & 255;
			const gi0 = permMod12[ii + perm[jj + perm[kk]]] * 3;
			const gi1 = permMod12[ii + i1 + perm[jj + j1 + perm[kk + k1]]] * 3;
			const gi2 = permMod12[ii + i2 + perm[jj + j2 + perm[kk + k2]]] * 3;
			const gi3 = permMod12[ii + 1 + perm[jj + 1 + perm[kk + 1]]] * 3;
			let t0 = radiusSq3D - x0*x0 - y0*y0 - z0*z0;
			if (t0 < 0) n0 = 0.0;
			else { t0 *= t0; n0 = t0 * t0 * (grad3d[gi0]*x0 + grad3d[gi0+1]*y0 + grad3d[gi0+2]*z0); }
			let t1 = radiusSq3D - x1*x1 - y1*y1 - z1*z1;
			if (t1 < 0) n1 = 0.0;
			else { t1 *= t1; n1 = t1 * t1 * (grad3d[gi1]*x1 + grad3d[gi1+1]*y1 + grad3d[gi1+2]*z1); }
			let t2 = radiusSq3D - x2*x2 - y2*y2 - z2*z2;
			if (t2 < 0) n2 = 0.0;
			else { t2 *= t2; n2 = t2 * t2 * (grad3d[gi2]*x2 + grad3d[gi2+1]*y2 + grad3d[gi2+2]*z2); }
			let t3 = radiusSq3D - x3*x3 - y3*y3 - z3*z3;
			if (t3 < 0) n3 = 0.0;
			else { t3 *= t3; n3 = t3 * t3 * (grad3d[gi3]*x3 + grad3d[gi3+1]*y3 + grad3d[gi3+2]*z3); }
			return scale3D * (n0 + n1 + n2 + n3);
		}
	};
}

const FastNoise = createSimplexNoise(Math.random, 0.6);

function hexToRgb(hex) {
	hex = hex.replace('#', '');
	hex = hex.length === 6 ? hex + 'ff' : hex;
	const hex_int = parseInt(hex, 16);

	return [ (hex_int >> 24) & 255, (hex_int >> 16) & 255, (hex_int >> 8) & 255, hex_int & 255 ];
}

export default function generateIslandMap(oceanColor, landColor, oceanCover, landscape = 0.005, size = 128) {
	const width = size;
	const height = size;

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;

	const ctx = canvas.getContext('2d');
	const imgData = ctx.createImageData(width, height);
	const data = imgData.data;

	const rgbOcean = hexToRgb(oceanColor);
	const rgbLand = hexToRgb(landColor);
	
	const heights = new Float32Array(width * height);
	const scale = landscape;

	let index = 0;
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			// Fractal Noise / FBM
			let n = FastNoise.noise2D(x * scale, y * scale) * 1.0 +
					FastNoise.noise2D(x * scale * 2, y * scale * 2) * 0.5 +
					FastNoise.noise2D(x * scale * 4, y * scale * 4) * 0.25;
			
			const dx = (x / width) - 0.5;
			const dy = (y / height) - 0.5;
			const distanceFromCenter = Math.sqrt(dx * dx + dy * dy) * 2; // [0, ~1.41]
			
			n = n - Math.pow(distanceFromCenter, 1.5);

			heights[index++] = n;
		}
	}
	
	const sortedHeights = new Float32Array(heights).sort();
	const oceanThresholdIndex = Math.floor(oceanCover * sortedHeights.length);
	const threshold = sortedHeights[Math.min(oceanThresholdIndex, sortedHeights.length - 1)];
	
	let pixelIndex = 0;
	for (let i = 0; i < heights.length; i++) {
		const isOcean = heights[i] <= threshold;
		const color = isOcean ? rgbOcean : rgbLand;

		const rand = 0.975 + (1.025 - 0.975) * Math.random(); // Noise effect
		data[pixelIndex]     = utils.clamp(Math.floor(color[0] * rand), 0, 255); // R
		data[pixelIndex + 1] = utils.clamp(Math.floor(color[1] * rand), 0, 255); // G
		data[pixelIndex + 2] = utils.clamp(Math.floor(color[2] * rand), 0, 255); // B
		data[pixelIndex + 3] = color[3]; // Alpha

		pixelIndex += 4;
	}

	ctx.putImageData(imgData, 0, 0);

	return canvas;
}

/**
 * Generates seamless equirectangular spherical textures (albedo + material/normal data)
 * for a terrestrial planet.
 */
export function generateSphericalPlanetMap(
	oceanColor,
	landColor,
	oceanCover,
	oceanType = 'Dry',
	scale = 1.8,
	width = 256,
	height = 128,
	seed = undefined,
	vegetationColor = null,
	systemSeed = prng.getBaseSeed(),
	waterIceCover = 0,
	showVolcanicDetail = false
) {
	const texRng = seed !== undefined ? aleaPRNG(systemSeed, seed, 'surface-map') : Math.random;
	FastNoise.reseed(texRng);

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;

	const ctx = canvas.getContext('2d');
	const imgData = ctx.createImageData(width, height);
	const data = imgData.data;

	// Store raw unpremultiplied RGBA bytes so alpha=0 (dry land) never zeroes RGB channels
	const matData = new Uint8Array(width * height * 4);

	const hasOcean = oceanColor !== '#00000000' && oceanCover > 0;
	const isDryBasin = !hasOcean || oceanType === 'Dry';
	const isFrozen = oceanType.includes('frozen');
	const isLava = oceanType === 'Lava';

	const rgbOcean = hasOcean ? hexToRgb(oceanColor) : hexToRgb(landColor);
	const rgbLand = hexToRgb(landColor);
	const hasVegetation = Boolean(vegetationColor) && !isDryBasin && !isFrozen && !isLava;
	const rgbVeg = hasVegetation ? hexToRgb(vegetationColor) : null;

	const totalPixels = width * height;
	const heights = new Float32Array(totalPixels);
	const detailNoise = new Float32Array(totalPixels);
	const biomeNoise = hasVegetation ? new Float32Array(totalPixels) : null;
	const volcanicData = showVolcanicDetail ? new Uint8Array(totalPixels * 4) : null;
	let index = 0;

	for (let y = 0; y < height; y++) {
		const v = (y + 0.5) / height;
		const phi = (v - 0.5) * Math.PI;
		const cosPhi = Math.cos(phi);
		const sinPhi = Math.sin(phi);

		for (let x = 0; x < width; x++) {
			const u = x / width;
			const theta = u * Math.PI * 2;

			const sx = cosPhi * Math.cos(theta) * scale;
			const sy = sinPhi * scale;
			const sz = cosPhi * Math.sin(theta) * scale;

			const n1 = FastNoise.noise3D(sx, sy, sz);
			const n2 = FastNoise.noise3D(sx * 2.1, sy * 2.1, sz * 2.1);
			const n3 = FastNoise.noise3D(sx * 4.3, sy * 4.3, sz * 4.3);
			const n4 = FastNoise.noise3D(sx * 8.7, sy * 8.7, sz * 8.7);
			const n5 = FastNoise.noise3D(sx * 17.3, sy * 17.3, sz * 17.3);

			const ridge = 1.0 - Math.abs(n4);
			heights[index] = n1 + n2 * 0.5 + n3 * 0.25 + n4 * 0.125 + n5 * 0.0625;
			detailNoise[index] = ridge * 0.65 + (n5 * 0.5 + 0.5) * 0.35;
			if (volcanicData) {
				// Coast relief, two signed fissure fields and broad patches of activity.
				const offset = index * 4;
				const coast = 0.5 + 0.36 * n2 + 0.22 * n3 + 0.18 * n4 + 0.11 * n5;
				const majorFissure = 0.5 + 0.40 * n3 + 0.12 * n4 + 0.08 * n5;
				const minorFissure = 0.5 + 0.43 * n4 + 0.10 * n3 + 0.07 * n5;
				const activity = 0.5 + 0.36 * n1 + 0.14 * n2 + 0.12 * n3 + 0.07 * n5;
				volcanicData[offset] = utils.clamp(Math.round(coast * 255), 0, 255);
				volcanicData[offset + 1] = utils.clamp(Math.round(majorFissure * 255), 0, 255);
				volcanicData[offset + 2] = utils.clamp(Math.round(minorFissure * 255), 0, 255);
				volcanicData[offset + 3] = utils.clamp(Math.round(activity * 255), 0, 255);
			}
			if (biomeNoise) {
				// Combine mid-frequency moisture variation with latitude envelope
				const moisture = (n2 * 0.55 + n3 * 0.30 + n4 * 0.15) * 0.5 + 0.5;
				const latFactor = Math.pow(Math.max(0.0, cosPhi), 0.45);
				biomeNoise[index] = utils.clamp(moisture * 0.65 + latFactor * 0.35, 0.0, 1.0);
			}
			index++;
		}
	}

	const sortedHeights = new Float32Array(heights).sort();
	const minH = sortedHeights[0];
	const maxH = sortedHeights[sortedHeights.length - 1] || 1;
	const rangeH = Math.max(0.001, maxH - minH);

	const clampedCover = utils.clamp(oceanCover, 0, 1);
	const oceanThresholdIndex = Math.floor(clampedCover * sortedHeights.length);
	const threshold = sortedHeights[Math.min(oceanThresholdIndex, sortedHeights.length - 1)];
	const shoreTransition = rangeH * 0.025;
	const waterIceData = waterIceCover > 0 ? new Uint8Array(totalPixels) : null;
	const waterIceThreshold = sortedHeights[Math.min(Math.floor(waterIceCover * totalPixels), totalPixels - 1)];

	const normHeights = new Float32Array(totalPixels);
	const oceanMasks = new Float32Array(totalPixels);
	const featureFactors = new Float32Array(totalPixels);

	for (let i = 0; i < totalPixels; i++) {
		const h = heights[i];
		const detail = detailNoise[i];
		const isOcean = hasOcean && (clampedCover >= 1.0 || h <= threshold);

		let mask = 0.0;
		if (hasOcean && !isDryBasin) {
			if (clampedCover >= 1.0) {
				mask = 1.0;
			} else if (shoreTransition > 1e-5) {
				mask = utils.clamp((threshold - h) / shoreTransition + 0.5, 0.0, 1.0);
			} else {
				mask = isOcean ? 1.0 : 0.0;
			}
		}
		oceanMasks[i] = mask;
		if (waterIceData) {
			const iceMask = waterIceCover >= 1.0 ? 1.0 : utils.clamp((waterIceThreshold - h) / shoreTransition + 0.5, 0.0, 1.0);
			waterIceData[i] = Math.round(iceMask * 255);
		}

		let r, g, b;
		let bumpHeight = 0.0;
		let featureVal = 0.5;

		if (isOcean) {
			const depthFactor = threshold > minH ? utils.clamp((h - minH) / (threshold - minH), 0, 1) : 0.5;
			featureVal = depthFactor;

			if (isLava) {
				const heatFactor = utils.clamp((1.0 - depthFactor * 0.45) * 0.55 + Math.pow(detail, 1.6) * 0.65, 0.0, 1.0);
				featureVal = heatFactor;
				const crustShade = 0.18 + 0.85 * Math.pow(heatFactor, 1.4);
				r = rgbOcean[0] * crustShade + 35 * Math.pow(heatFactor, 3.0);
				g = rgbOcean[1] * crustShade * (0.75 + 0.35 * heatFactor);
				b = rgbOcean[2] * crustShade * 0.6;
				bumpHeight = (1.0 - heatFactor) * 0.25;
			} else if (isFrozen) {
				const iceCrack = Math.pow(detail, 1.8);
				featureVal = utils.clamp(depthFactor * 0.5 + iceCrack * 0.5, 0, 1);
				const shade = 0.86 + 0.18 * depthFactor + 0.10 * (iceCrack - 0.5);
				r = rgbOcean[0] * shade;
				g = rgbOcean[1] * shade;
				b = rgbOcean[2] * (shade + 0.03);
				bumpHeight = 0.12 + iceCrack * 0.28;
			} else if (isDryBasin) {
				const depthShade = 0.84 + 0.20 * depthFactor;
				r = rgbOcean[0] * depthShade;
				g = rgbOcean[1] * depthShade;
				b = rgbOcean[2] * depthShade;
				bumpHeight = ((h - minH) / rangeH) * 0.75;
				featureVal = (h - minH) / rangeH;
			} else {
				const shelf = Math.pow(depthFactor, 1.6);
				const shade = 0.74 + 0.34 * shelf;
				r = rgbOcean[0] * shade;
				g = rgbOcean[1] * (shade + 0.04 * shelf);
				b = rgbOcean[2] * (shade + 0.06 * shelf);
				bumpHeight = 0.02 * (detail - 0.5);
			}
		} else {
			const elevFactor = maxH > threshold
				? utils.clamp((h - threshold) / (maxH - threshold), 0, 1)
				: utils.clamp((h - minH) / rangeH, 0, 1);
			featureVal = elevFactor;

			const ridgeAccent = (detail - 0.5) * 0.12;
			const shade = 0.82 + 0.34 * elevFactor + ridgeAccent;
			let baseR = rgbLand[0] * shade;
			let baseG = rgbLand[1] * shade;
			let baseB = rgbLand[2] * shade;

			if (hasVegetation && rgbVeg) {
				// Coastal ramp (beach -> lowland flora) and alpine treeline fade-out at high elevations
				const coastRamp = utils.clamp((elevFactor - 0.015) / 0.07, 0.0, 1.0);
				const alpineFade = 1.0 - utils.clamp((elevFactor - 0.48) / 0.36, 0.0, 1.0);
				const biomeVal = biomeNoise[i];
				const moistureMask = utils.clamp((biomeVal - 0.20) / 0.52, 0.0, 1.0);

				const vegCover = utils.clamp(
					coastRamp * alpineFade * (0.28 + 0.72 * moistureMask),
					0.0,
					0.94
				);

				// Canopy shading: lush low-elevation valleys are deeper/richer, drier uplands slightly lighter
				const canopyShade = 0.84 + 0.26 * (1.0 - elevFactor * 0.5) * (0.7 + 0.3 * biomeVal) + (detail - 0.5) * 0.14;
				const vegR = rgbVeg[0] * canopyShade;
				const vegG = rgbVeg[1] * canopyShade;
				const vegB = rgbVeg[2] * canopyShade;

				baseR = baseR * (1.0 - vegCover) + vegR * vegCover;
				baseG = baseG * (1.0 - vegCover) + vegG * vegCover;
				baseB = baseB * (1.0 - vegCover) + vegB * vegCover;
			}

			r = baseR;
			g = baseG;
			b = baseB;
			bumpHeight = 0.30 + 0.70 * Math.pow(elevFactor, 0.9) + (detail - 0.5) * 0.15;
		}

		normHeights[i] = bumpHeight;
		featureFactors[i] = utils.clamp(featureVal, 0, 1);

		const grain = 0.985 + 0.03 * texRng();
		const px = i * 4;
		data[px]     = utils.clamp(Math.floor(r * grain), 0, 255);
		data[px + 1] = utils.clamp(Math.floor(g * grain), 0, 255);
		data[px + 2] = utils.clamp(Math.floor(b * grain), 0, 255);
		data[px + 3] = 255;
	}

	const gradScale = 3.2;
	for (let y = 0; y < height; y++) {
		const yPrev = Math.max(0, y - 1);
		const yNext = Math.min(height - 1, y + 1);
		const v = (y + 0.5) / height;
		const phi = (v - 0.5) * Math.PI;
		const cosPhi = Math.max(0.22, Math.cos(phi));

		for (let x = 0; x < width; x++) {
			const xPrev = (x - 1 + width) % width;
			const xNext = (x + 1) % width;

			const idx = y * width + x;
			const hL = normHeights[y * width + xPrev];
			const hR = normHeights[y * width + xNext];
			const hU = normHeights[yPrev * width + x];
			const hD = normHeights[yNext * width + x];

			const dHdu = ((hR - hL) * 0.5 * gradScale) / cosPhi;
			const dHdv = (hU - hD) * 0.5 * gradScale;

			const px = idx * 4;
			matData[px]     = utils.clamp(Math.round((dHdu * 0.5 + 0.5) * 255), 0, 255);
			matData[px + 1] = utils.clamp(Math.round((dHdv * 0.5 + 0.5) * 255), 0, 255);
			matData[px + 2] = utils.clamp(Math.round(featureFactors[idx] * 255), 0, 255);
			matData[px + 3] = utils.clamp(Math.round(oceanMasks[idx] * 255), 0, 255);
		}
	}

	ctx.putImageData(imgData, 0, 0);

	canvas.materialMap = { data: matData, width, height };
	if (waterIceData) canvas.waterIceMap = { data: waterIceData, width, height };
	if (volcanicData) canvas.volcanicMap = { data: volcanicData, width, height };
	return canvas;
}

/**
 * Generates a zonal banded cloud texture and gas structure data map for gas/ice giants and brown dwarfs.
 *
 * Material data map channels (RGBA):
 * - R: dBand/du cloud gradient encoded in [0..255] (128 = flat)
 * - G: dBand/dv cloud gradient encoded in [0..255] (128 = flat)
 * - B: cloud deck thickness / opacity [0..255] (high = bright dense zone, low = deep warm belt)
 * - A: local vortex / turbulence intensity [0..255]
 */
export function generateGiantBandMap(baseColor, planetType = '', width = 256, height = 128, seed = undefined) {
	const texRng = seed !== undefined ? aleaPRNG(prng.getBaseSeed(), seed, 'giant-band-map') : Math.random;
	FastNoise.reseed(texRng);

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;

	const ctx = canvas.getContext('2d');
	const imgData = ctx.createImageData(width, height);
	const data = imgData.data;

	// Store raw unpremultiplied RGBA bytes so low alpha never corrupts RGB gradient/cloud channels
	const matData = new Uint8Array(width * height * 4);

	const rgb = hexToRgb(baseColor);
	const isIceType = planetType === 'Ice Giant' || planetType === 'Mini-Neptune';
	const isBrownDwarf = planetType === 'Brown Dwarf';

	const bandContrast = isIceType ? 0.09 : isBrownDwarf ? 0.18 : 0.15;
	const bandFreq1 = isIceType ? 9.0 : 14.0;
	const bandFreq2 = isIceType ? 19.0 : 29.0;

	const totalPixels = width * height;
	const cloudHeights = new Float32Array(totalPixels);
	const cloudThickness = new Float32Array(totalPixels);
	const vortexField = new Float32Array(totalPixels);

	let index = 0;

	for (let y = 0; y < height; y++) {
		const v = (y + 0.5) / height;
		const phi = (v - 0.5) * Math.PI;
		const cosPhi = Math.cos(phi);
		const sinPhi = Math.sin(phi);

		const bandBase =
			Math.sin(phi * bandFreq1) * 0.5 +
			Math.cos(phi * bandFreq2) * 0.3 +
			FastNoise.noise2D(0.5, sinPhi * 6.0) * 0.4;

		const jetShear = Math.cos(phi * bandFreq1) * 0.35;

		for (let x = 0; x < width; x++) {
			const u = x / width;
			const theta = u * Math.PI * 2 + jetShear;

			const sx = cosPhi * Math.cos(theta);
			const sy = sinPhi;
			const sz = cosPhi * Math.sin(theta);

			const turb1 = FastNoise.noise3D(sx * 2.5, sy * 9.0, sz * 2.5);
			const turb2 = FastNoise.noise3D(sx * 5.2, sy * 16.0, sz * 5.2);
			const turb3 = FastNoise.noise3D(sx * 10.5, sy * 28.0, sz * 10.5);

			const turbulence = turb1 * 0.35 + turb2 * 0.16 + turb3 * 0.07;

			const latMask = Math.pow(cosPhi, 1.5);
			const stormRaw = FastNoise.noise3D(sx * 3.8 + 7.1, sy * 6.5 - 3.4, sz * 3.8 + 1.9);
			const storm = Math.max(0.0, stormRaw - 0.45) * 1.8 * latMask;

			const combined = bandBase + turbulence + storm * 0.45;
			const mod = 1.0 + combined * bandContrast;

			const beltShift = combined * bandContrast;
			const r = rgb[0] * (mod + beltShift * 0.18);
			const g = rgb[1] * mod;
			const b = rgb[2] * (mod - beltShift * 0.12);

			const px = index * 4;
			data[px]     = utils.clamp(Math.floor(r), 0, 255);
			data[px + 1] = utils.clamp(Math.floor(g), 0, 255);
			data[px + 2] = utils.clamp(Math.floor(b), 0, 255);
			data[px + 3] = 255;

			const normDeck = utils.clamp(0.5 + combined * 0.35, 0.0, 1.0);
			cloudHeights[index] = normDeck;
			cloudThickness[index] = normDeck;
			vortexField[index] = utils.clamp(Math.abs(turbulence) * 1.4 + storm * 0.7, 0.0, 1.0);
			index++;
		}
	}

	const gradScale = 1.8;
	for (let y = 0; y < height; y++) {
		const yPrev = Math.max(0, y - 1);
		const yNext = Math.min(height - 1, y + 1);
		const v = (y + 0.5) / height;
		const phi = (v - 0.5) * Math.PI;
		const cosPhi = Math.max(0.25, Math.cos(phi));

		for (let x = 0; x < width; x++) {
			const xPrev = (x - 1 + width) % width;
			const xNext = (x + 1) % width;

			const idx = y * width + x;
			const hL = cloudHeights[y * width + xPrev];
			const hR = cloudHeights[y * width + xNext];
			const hU = cloudHeights[yPrev * width + x];
			const hD = cloudHeights[yNext * width + x];

			const dHdu = ((hR - hL) * 0.5 * gradScale) / cosPhi;
			const dHdv = (hU - hD) * 0.5 * gradScale;

			const px = idx * 4;
			matData[px]     = utils.clamp(Math.round((dHdu * 0.5 + 0.5) * 255), 0, 255);
			matData[px + 1] = utils.clamp(Math.round((dHdv * 0.5 + 0.5) * 255), 0, 255);
			matData[px + 2] = utils.clamp(Math.round(cloudThickness[idx] * 255), 0, 255);
			matData[px + 3] = utils.clamp(Math.round(vortexField[idx] * 255), 0, 255);
		}
	}

	ctx.putImageData(imgData, 0, 0);

	canvas.materialMap = { data: matData, width, height };
	return canvas;
}
