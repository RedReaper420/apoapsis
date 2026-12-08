import '../dependencies/cycle.js';
import * as T from './types.js';

const savedTypes = new Map([
	['Star', T.Star],
	['Planet', T.Planet],
	['BinaryStar', T.BinaryStar],
	['BinaryPlanet', T.BinaryPlanet],
	['Value', T.Value],
]);

const historyFields = ['lifeHistory', 'magnetosphereHistory'];

export function serializeSystem(system) {
	const bodyCopies = new WeakMap();
	const saved = JSON.decycle(system, value => {
		if (!(value instanceof T.Body)) return value;
		if (bodyCopies.has(value)) return bodyCopies.get(value);

		const { planetEvolution, sim, systemRadius, position, renderer, ...body } = value;
		for (const field of historyFields) {
			if (body[field] instanceof Map) body[field] = Array.from(body[field]);
		}
		bodyCopies.set(value, body);
		return body;
	});

	return JSON.stringify(saved, function (key, value) {
		if (key === 'value' && this.$type === 'Value' && value === Infinity) return 'Infinity';
		return value;
	}, '\t');
}

export function deserializeSystem(data) {
	const system = JSON.retrocycle(JSON.parse(data, (key, value) => {
		const type = savedTypes.get(value?.$type);
		if (type) Object.setPrototypeOf(value, type.prototype);
		if (type === T.Value && value.value === 'Infinity') value.value = Infinity;
		return value;
	}));

	function restoreBody(body) {
		for (const ring of body.rings ?? []) {
			// Older saves stored the ice mass fraction under albedo.
			ring.iceFraction ??= ring.albedo ?? 0.5;
			delete ring.albedo;
			Object.setPrototypeOf(ring, T.RingSystem.prototype);
		}
		if (body instanceof T.Planet) {
			// Resolve references before replacing the serialized history arrays with maps.
			for (const field of historyFields) {
				body[field] = new Map(Array.isArray(body[field]) ? body[field] : []);
			}
			// Older saves serialized these positive infinities as null.
			for (const value of [body.magnetosphereLost, body.synodicDay]) {
				if (value?.value === null) value.value = Infinity;
			}
		}
		if (body instanceof T.Binary) {
			restoreBody(body.primary);
			restoreBody(body.secondary);
		}
		body.bodies.forEach(restoreBody);
	}
	system.bodies.forEach(restoreBody);
	return system;
}
