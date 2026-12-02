
import prng from "../utils/prng.js";
import * as T from "../data/types.js";

/**
 * Returns a value constrained by set minimal and maximal bound values.
 * 
 * @param {number} value 
 * @param {number} min 
 * @param {number} max 
 * 
 * @returns {number}
 */
export function clamp(value, min, max) {
	return Math.max(min, Math.min(max, value));
}

/**
 * Generate a random number following a normal (Gaussian) distribution.
 * 
 * @param {number} mean - *[default: 0]* mean value.
 * @param {number} stdev - *[default: 1]* standard deviation (width of scatter).
 * @param {Function} [rng=prng] - optional PRNG function to sample from.
 * 
 * @returns {number}
 */
export function gaussianRandom(mean = 0, stdev = 1, rng = prng) {
	// Box-Muller transform
	let u = 0, v = 0;
	while (u === 0) u = rng(); // avoiding zero
	while (v === 0) v = rng();

	const z = Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
	return z * stdev + mean;
}

/**
 * Get a random normally distributed number within the specified range.
 * 
 * Uses Box-Muller + clamping to approximate normal distribution in range.
 * 
 * @param {number} min - *[default 0]* minimal range value
 * @param {number} max - *[default 1]* maximal range value
 * @param {Function} [rng=prng] - optional PRNG function to sample from.
 * 
 * @returns {number} [min, max], exp. value (mean) = (min + max) / 2
 */
export function randomRangeGaussian(min = 0, max = 1, rng = prng) {
    const gaussian = gaussianRandom(3, 1, rng); // mean = 3, stdev = 1 -> ~99.73% of values are in [0, 6] range
    const clamped = clamp(gaussian, 0, 6); // truncating the rest of ~0.27% values
    const normalized = clamped / 6; // normalizing to [0, 1]

    return min + (max - min) * normalized;
}

/**
 * Generates a seed string from the current time moment, the CPU performance metric, and a random value.
 * 
 * @returns {string}
 */
export function generateFallbackSeed() {
	const time = Date.now();
	const perf = performance.now();
	const random = Math.random() * 1000000;

	return `${time}-${perf}-${random}`;
}

/**
 * Parses a hex-encoded color string into an object with integer values.
 * 
 * @param {string} colorStr Color string in format `#RGB`, `#RRGGBB`, or #RRGGBBAA
 * 
 * @returns Color values object
 */
export function parseColor(colorStr) {
	if (colorStr.startsWith('#')) {
		let hex = colorStr.slice(1); // Removing # character

		if (hex.length === 3) {
			hex = hex.split('').map(c => c + c).join(''); // Reformatting #rgb to #rrggbb
		}

		if (hex.length === 6) hex += 'ff'; // If the color is w/o alpha, adding it

		const num = parseInt(hex.slice(0, 8), 16);
		return {
			r: (num >> 24) & 255,
			g: (num >> 16) & 255,
			b: (num >> 8) & 255,
			a: num & 255
		};
	}

	return { r: 255, g: 255, b: 255, a: 255 };
}

/**
 * Refits the specified value into a suitable unit from the provided list.
 * 
 * @param {T.Value} value - Value to be refitted
 * @param {string} unitStd - Standard unit (`T.units.GROUP.STD_UNIT`)
 * @param {string[]} allowedUnits - List of allowed units (`T.units.GROUP.STD_UNIT`)
 * @param {number} threshold - Threshold between two neighboring units (`(0..1)`)
 * 
 * @returns Context-appropriate numeric value and unit
 */
export function getFittingValue(value, unitStd, allowedUnits, threshold = 0.1) {
	const inputStd = value.as(unitStd);
	const comparationUnit = new T.Value(threshold, unitStd);

	let lastUnit = allowedUnits[0];
	for (const iterUnit of allowedUnits) {
		comparationUnit.unit = iterUnit;

		if (inputStd > comparationUnit.as(unitStd)) {
			lastUnit = iterUnit;
		}
		else {
			comparationUnit.unit = lastUnit;
			break;
		}
	}

	const fittingUnit = comparationUnit.unit;
	const fittingUnitName = T.unitNames.get(fittingUnit);
	const convertedValue = new T.Value(inputStd, unitStd).as(fittingUnit);

	return { value: convertedValue, unit: fittingUnitName };
}

/**
 * Converts value from radians into degrees.
 * @param {number} rad 
 * @returns 
 */
export function radToDeg(rad){
	return rad * (180.0 / Math.PI);
}

/**
 * Rotates a 3D vector from a local frame whose reference normal is +Z (0, 0, 1)
 * into the world frame aligned with the given unit normal vector.
 * @param {{ x: number, y: number, z: number }} vec
 * @param {{ x: number, y: number, z: number }} [normal={ x: 0, y: 0, z: 1 }]
 * @returns {{ x: number, y: number, z: number }}
 */
export function rotateFromZAxis(vec, normal = { x: 0, y: 0, z: 1 }) {
	const x = vec?.x ?? 0;
	const y = vec?.y ?? 0;
	const z = vec?.z ?? 0;

	let nx = normal?.x ?? 0;
	let ny = normal?.y ?? 0;
	let nz = normal?.z ?? 1;

	const len = Math.hypot(nx, ny, nz);
	if (len < 1e-12) {
		return { x, y, z };
	}
	nx /= len;
	ny /= len;
	nz /= len;

	if (nz <= -0.999999) {
		return { x: x, y: -y, z: -z };
	}

	const k = 1 / (1 + nz);
	const d = nx * x + ny * y;
	const c = z - k * d;

	return {
		x: x + nx * c,
		y: y + ny * c,
		z: nz * z - d
	};
}

/**
 * Returns the prograde-hemisphere unit normal of a body's equatorial plane in world space.
 * Retrograde spin is encoded by the sign of rotationPeriod (axialTilt > PI / 2), so the
 * geometric equatorial plane normal in the upper orbital hemisphere is negated when retrograde.
 * @param {T.Body|null|undefined} body
 * @returns {{ x: number, y: number, z: number }}
 */
export function getEquatorialNormal(body) {
	if (!body || !body.rotationAxis) {
		return { x: 0, y: 0, z: 1 };
	}

	const isRetrograde = (typeof body.axialTilt === 'number')
		? body.axialTilt > Math.PI / 2
		: (body.rotationPeriod?.value ?? 1) < 0;
	const sign = isRetrograde ? -1 : 1;

	let ax = (body.rotationAxis.x ?? 0) * sign;
	let ay = (body.rotationAxis.y ?? 0) * sign;
	let az = (body.rotationAxis.z ?? 1) * sign;

	const len = Math.hypot(ax, ay, az);
	if (len < 1e-12) {
		return { x: 0, y: 0, z: 1 };
	}

	return {
		x: ax / len,
		y: ay / len,
		z: az / len
	};
}

/**
 * Calculates the unit normal vector of a body's orbital plane in world space,
 * where the orbit's inclination is defined relative to its parent body's equatorial plane.
 * @param {T.Body|null|undefined} body
 * @returns {{ x: number, y: number, z: number }}
 */
export function getOrbitNormal(body) {
	if (!body || !body.parentBody) {
		return { x: 0, y: 0, z: 1 };
	}

	const i = body.orbit?.i ?? 0;
	const Omega = body.orbit?.Omega ?? 0;
	const cosI = Math.cos(i);
	const sinI = Math.sin(i);
	const signI = cosI < 0 ? -1 : 1;

	const localNormal = {
		x: signI * sinI * Math.sin(Omega),
		y: -signI * sinI * Math.cos(Omega),
		z: Math.abs(cosI)
	};

	const parentEqNormal = getEquatorialNormal(body.parentBody);
	return rotateFromZAxis(localNormal, parentEqNormal);
}

/**
 * Calculates a unit 3D rotation axis vector from axial tilt (obliquity) and azimuth angles
 * relative to the body's orbital plane normal (defaults to +Z).
 * @param {number} [axialTilt=0] - Axial tilt in radians [0, PI].
 * @param {number} [azimuth=0] - Tilt azimuth in radians [0, 2*PI).
 * @param {{ x: number, y: number, z: number }} [orbitNormal={ x: 0, y: 0, z: 1 }] - Unit normal of the orbital plane.
 * @returns {{ x: number, y: number, z: number }}
 */
export function calculateRotationAxis(axialTilt = 0, azimuth = 0, orbitNormal = { x: 0, y: 0, z: 1 }) {
	const sinT = Math.sin(axialTilt);
	const cosT = Math.cos(axialTilt);
	const localAxis = {
		x: sinT * Math.cos(azimuth),
		y: sinT * Math.sin(azimuth),
		z: cosT
	};
	return rotateFromZAxis(localAxis, orbitNormal);
}
