
import aleaPRNG from "../dependencies/aleaPRNG-1.1-mod.js";

const prng = aleaPRNG();

let baseSeed = '';
/** @type {string[]} */
let scopePath = [];

const rawSeed = prng.seed.bind(prng);

/**
 * Resolves a hierarchical seed key against the current base seed and scope stack.
 * If a key starts with `@` or equals/prefixes the current baseSeed, it is anchored directly to baseSeed.
 *
 * @param {...(string|number)} keys
 * @returns {string}
 */
function resolveSeedPath(...keys) {
	const cleanKeys = keys
		.filter(k => k !== undefined && k !== null && k !== '')
		.map(k => String(k));

	if (cleanKeys.length === 0) {
		return scopePath.length > 0
			? `${baseSeed}/${scopePath.join('/')}`
			: baseSeed;
	}

	const first = cleanKeys[0];
	if (first.startsWith('@')) {
		const anchored = [first.slice(1), ...cleanKeys.slice(1)].join('/');
		return `${baseSeed}/${anchored}`;
	}

	if (baseSeed && (first === baseSeed || first.startsWith(`${baseSeed}/`))) {
		return cleanKeys.join('/');
	}

	// If the key is already a full entity genId (e.g. "star:primary..." or "system:..."), anchor directly to baseSeed
	if (/^(star|system):/.test(first)) {
		return `${baseSeed}/${cleanKeys.join('/')}`;
	}

	const prefix = scopePath.length > 0 ? `${baseSeed}/${scopePath.join('/')}` : baseSeed;
	return prefix ? `${prefix}/${cleanKeys.join('/')}` : cleanKeys.join('/');
}

/**
 * Sets the root seed for system generation and resets the active scope stack.
 *
 * @param {...any} args
 */
prng.seed = function(...args) {
	baseSeed = args.map(a => String(a ?? '')).join('/');
	scopePath = [];
	rawSeed(...args);
};

/**
 * Returns the current base seed of the generator.
 *
 * @returns {string}
 */
prng.getBaseSeed = function() {
	return baseSeed;
};

/**
 * Builds a deterministic sub-seed path string from the given keys.
 *
 * @param {...(string|number)} keys
 * @returns {string}
 */
prng.sub = function(...keys) {
	return resolveSeedPath(...keys);
};

/**
 * Creates a standalone PRNG instance seeded deterministically from the current base seed / scope and provided keys.
 * Does not mutate the state of the main `prng` singleton.
 *
 * @param {...(string|number)} keys
 * @returns {ReturnType<typeof aleaPRNG>}
 */
prng.fork = function(...keys) {
	return aleaPRNG(resolveSeedPath(...keys));
};

/**
 * Executes `fn` within an isolated deterministic PRNG sub-seed scope.
 * Upon completion (or exception), the previous PRNG internal state and scope path are restored,
 * preventing any changes in the number of PRNG calls inside `fn` from affecting subsequent operations.
 *
 * @template T
 * @param {string|number|Array<string|number>} scopeKey
 * @param {() => T} fn
 * @returns {T}
 */
prng.scope = function(scopeKey, fn) {
	const savedState = prng.getState();
	const savedPath = scopePath.slice();

	const keys = Array.isArray(scopeKey) ? scopeKey : [scopeKey];
	const targetSeed = resolveSeedPath(...keys);

	const first = keys.length > 0 ? String(keys[0]) : '';
	if (first.startsWith('@')) {
		scopePath = [first.slice(1), ...keys.slice(1).map(String)];
	} else if (/^(star|system):/.test(first)) {
		scopePath = keys.map(String);
	} else {
		for (const k of keys) {
			if (k !== undefined && k !== null && k !== '') {
				scopePath.push(String(k));
			}
		}
	}

	rawSeed(targetSeed);
	try {
		return fn();
	} finally {
		scopePath = savedPath;
		prng.setState(savedState);
	}
};

export default prng;

