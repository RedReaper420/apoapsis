import * as T from './types.js';
import { getBinaryCompanion } from './body-role.js';
import { calculateOrbitalPeriod } from '../generators/planet-gen.js';

export function getOrbitalPeriod(body) {
	return body.orbitalPeriod?.value > 0 ? body.orbitalPeriod : calculateOrbitalPeriod(body);
}

export function getOrbitalSemiMajorAxis(body) {
	const companion = getBinaryCompanion(body);
	if (!companion) return body.sma;
	if (Number.isFinite(body.orbit.a) && body.orbit.a > 0)
		return new T.Value(body.orbit.a, T.units.Dist.m);

	// Older saves may only have the relative semi-major axis of the pair.
	const companionFraction = companion.mass.as(T.units.Mass.kg) / body.parentBody.mass.as(T.units.Mass.kg);
	return new T.Value(body.sma.value * companionFraction, body.sma.unit);
}
