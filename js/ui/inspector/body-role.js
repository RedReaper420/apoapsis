import * as T from '../../data/types.js';

export function getBinaryCompanion(body) {
	const host = body.parentBody;
	if (!(host instanceof T.Binary)) return null;
	if (host.primary === body) return host.secondary;
	if (host.secondary === body) return host.primary;
	return null;
}

export function isMoon(body) {
	const host = body.parentBody;
	return body instanceof T.Planet && (host instanceof T.Planet ||
		(host instanceof T.BinaryPlanet && !getBinaryCompanion(body)));
}

export function getBodyRole(body) {
	const host = body.parentBody;
	if (host instanceof T.Binary) {
		if (host.primary === body) return 'Primary binary component';
		if (host.secondary === body) return 'Secondary binary component';
	}
	if (body instanceof T.Star) return host ? 'Wide stellar companion' : 'Central star';
	if (body instanceof T.BinaryStar) return host ? 'Wide stellar pair' : 'Central stellar pair';
	if (body instanceof T.BinaryPlanet) {
		return host instanceof T.BinaryStar ? 'Circumbinary planet pair' : 'Planet pair';
	}
	if (isMoon(body)) return host instanceof T.BinaryPlanet ? 'Circumbinary moon' : 'Moon';
	if (body.type === T.planetTypes.BrownDwarf) {
		return host instanceof T.BinaryStar ? 'Circumbinary substellar companion' : 'Substellar companion';
	}
	return host instanceof T.BinaryStar ? 'Circumbinary planet' : 'Planet';
}
