
import * as utils from "../utils/utils.js";

// --- Simplex Noise ---
const FastNoise = (() => {
	const F2 = 0.5 * (Math.sqrt(3.0) - 1.0);
	const G2 = (3.0 - Math.sqrt(3.0)) / 6.0;

	const p = new Uint8Array(256);
	for (let i = 0; i < 256; i++)
		p[i] = Math.floor(Math.random() * 256);
	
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

	return {
		reseed() {
			for (let i = 0; i < 256; i++)
				p[i] = Math.floor(Math.random() * 256);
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
			let t0 = 0.6 - x0*x0 - y0*y0 - z0*z0;
			if (t0 < 0) n0 = 0.0;
			else { t0 *= t0; n0 = t0 * t0 * (grad3d[gi0]*x0 + grad3d[gi0+1]*y0 + grad3d[gi0+2]*z0); }
			let t1 = 0.6 - x1*x1 - y1*y1 - z1*z1;
			if (t1 < 0) n1 = 0.0;
			else { t1 *= t1; n1 = t1 * t1 * (grad3d[gi1]*x1 + grad3d[gi1+1]*y1 + grad3d[gi1+2]*z1); }
			let t2 = 0.6 - x2*x2 - y2*y2 - z2*z2;
			if (t2 < 0) n2 = 0.0;
			else { t2 *= t2; n2 = t2 * t2 * (grad3d[gi2]*x2 + grad3d[gi2+1]*y2 + grad3d[gi2+2]*z2); }
			let t3 = 0.6 - x3*x3 - y3*y3 - z3*z3;
			if (t3 < 0) n3 = 0.0;
			else { t3 *= t3; n3 = t3 * t3 * (grad3d[gi3]*x3 + grad3d[gi3+1]*y3 + grad3d[gi3+2]*z3); }
			return 32.0 * (n0 + n1 + n2 + n3);
		}
	};
})();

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
 * Generates a seamless equirectangular spherical texture for a terrestrial planet.
 */
export function generateSphericalPlanetMap(oceanColor, landColor, oceanCover, scale = 1.8, width = 256, height = 128) {
	FastNoise.reseed();

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;

	const ctx = canvas.getContext('2d');
	const imgData = ctx.createImageData(width, height);
	const data = imgData.data;

	const hasOcean = oceanColor !== '#00000000' && oceanCover > 0;
	const rgbOcean = hasOcean ? hexToRgb(oceanColor) : hexToRgb(landColor);
	const rgbLand = hexToRgb(landColor);

	const heights = new Float32Array(width * height);
	let index = 0;

	for (let y = 0; y < height; y++) {
		const v = (y + 0.5) / height;
		const phi = (v - 0.5) * Math.PI; // [-pi/2, pi/2]
		const cosPhi = Math.cos(phi);
		const sinPhi = Math.sin(phi);

		for (let x = 0; x < width; x++) {
			const u = x / width;
			const theta = u * Math.PI * 2; // [0, 2pi]

			const sx = cosPhi * Math.cos(theta) * scale;
			const sy = sinPhi * scale;
			const sz = cosPhi * Math.sin(theta) * scale;

			const n =
				FastNoise.noise3D(sx, sy, sz) * 1.0 +
				FastNoise.noise3D(sx * 2.1, sy * 2.1, sz * 2.1) * 0.5 +
				FastNoise.noise3D(sx * 4.3, sy * 4.3, sz * 4.3) * 0.25 +
				FastNoise.noise3D(sx * 8.7, sy * 8.7, sz * 8.7) * 0.125;

			heights[index++] = n;
		}
	}

	const sortedHeights = new Float32Array(heights).sort();
	const minH = sortedHeights[0];
	const maxH = sortedHeights[sortedHeights.length - 1] || 1;
	const rangeH = Math.max(0.001, maxH - minH);

	const oceanThresholdIndex = Math.floor(utils.clamp(oceanCover, 0, 1) * sortedHeights.length);
	const threshold = sortedHeights[Math.min(oceanThresholdIndex, sortedHeights.length - 1)];

	let pixelIndex = 0;
	for (let i = 0; i < heights.length; i++) {
		const h = heights[i];
		const isOcean = hasOcean && (oceanCover >= 1.0 || h <= threshold);

		let r, g, b;
		if (isOcean) {
			const depthFactor = threshold > minH ? (h - minH) / (threshold - minH) : 0.5;
			const shade = 0.82 + 0.24 * depthFactor;
			r = rgbOcean[0] * shade;
			g = rgbOcean[1] * shade;
			b = rgbOcean[2] * shade;
		} else {
			const elevFactor = maxH > threshold ? (h - threshold) / (maxH - threshold) : (h - minH) / rangeH;
			const shade = 0.86 + 0.28 * elevFactor;
			r = rgbLand[0] * shade;
			g = rgbLand[1] * shade;
			b = rgbLand[2] * shade;
		}

		const grain = 0.98 + 0.04 * Math.random();
		data[pixelIndex]     = utils.clamp(Math.floor(r * grain), 0, 255);
		data[pixelIndex + 1] = utils.clamp(Math.floor(g * grain), 0, 255);
		data[pixelIndex + 2] = utils.clamp(Math.floor(b * grain), 0, 255);
		data[pixelIndex + 3] = 255;

		pixelIndex += 4;
	}

	ctx.putImageData(imgData, 0, 0);
	return canvas;
}

/**
 * Generates a zonal banded cloud texture for gas/ice giants and brown dwarfs.
 */
export function generateGiantBandMap(baseColor, width = 256, height = 128) {
	FastNoise.reseed();

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;

	const ctx = canvas.getContext('2d');
	const imgData = ctx.createImageData(width, height);
	const data = imgData.data;

	const rgb = hexToRgb(baseColor);
	let pixelIndex = 0;

	for (let y = 0; y < height; y++) {
		const v = (y + 0.5) / height;
		const phi = (v - 0.5) * Math.PI;
		const cosPhi = Math.cos(phi);
		const sinPhi = Math.sin(phi);

		const bandBase =
			Math.sin(phi * 14.0) * 0.5 +
			Math.cos(phi * 29.0) * 0.3 +
			FastNoise.noise2D(0.5, sinPhi * 6.0) * 0.4;

		for (let x = 0; x < width; x++) {
			const u = x / width;
			const theta = u * Math.PI * 2;

			const sx = cosPhi * Math.cos(theta);
			const sy = sinPhi;
			const sz = cosPhi * Math.sin(theta);

			const turbulence =
				FastNoise.noise3D(sx * 2.5, sy * 9.0, sz * 2.5) * 0.35 +
				FastNoise.noise3D(sx * 5.0, sy * 16.0, sz * 5.0) * 0.15;

			const mod = 1.0 + (bandBase + turbulence) * 0.14;

			data[pixelIndex]     = utils.clamp(Math.floor(rgb[0] * mod), 0, 255);
			data[pixelIndex + 1] = utils.clamp(Math.floor(rgb[1] * mod), 0, 255);
			data[pixelIndex + 2] = utils.clamp(Math.floor(rgb[2] * mod), 0, 255);
			data[pixelIndex + 3] = 255;

			pixelIndex += 4;
		}
	}

	ctx.putImageData(imgData, 0, 0);
	return canvas;
}
