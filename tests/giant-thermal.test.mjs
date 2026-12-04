import assert from 'node:assert/strict';
import test from 'node:test';
import consts from '../js/data/consts.js';
import { BinaryPlanet, BinaryStar, Planet, Star, Value, planetTypes, units } from '../js/data/types.js';
import { setThermalState } from '../js/generators/giants/thermal.js';

const au = distance => new Value(distance, units.Dist.AU);

function makeGiant(type = planetTypes.GasGiant, parent = new Star()) {
	const planet = new Planet(parent);
	planet.type = type;
	planet.sma = au(5.2);
	planet.mass = new Value(1, units.Mass.M_Jupiter);
	planet.radius = new Value(69886e3, units.Dist.m);
	planet.age = new Value(4.56, units.Time.Gy);
	planet.F_tidal = { total: 0 };
	return planet;
}

function near(actual, expected, tolerance, message) {
	assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
}

test('solar-system giant analogues reproduce their observed heat budgets', () => {
	const references = [
		// Name, type, distance (AU), mass (Jupiter), radius (km), ice proxy, albedo, intrinsic flux, Teff.
		['Jupiter', planetTypes.GasGiant, 5.204, 1, 69886, 0.1, 0.503, 7.485, 125.6],
		['Saturn', planetTypes.GasGiant, 9.537, 0.299, 58232, 0.1, 0.41, 2.84, 96.3],
		['Uranus', planetTypes.IceGiant, 19.19, 0.0457, 25362, 0.85, 0.349, 0.10, 59.1],
		['Neptune', planetTypes.IceGiant, 30.07, 0.054, 24622, 0.65, 0.290, 0.43, 59.3],
	];
	for (const [name, type, distance, mass, radius, ice, albedo, intrinsicFlux, temperature] of references) {
		const planet = makeGiant(type);
		planet.sma = au(distance);
		planet.mass = new Value(mass, units.Mass.M_Jupiter);
		planet.radius = new Value(radius * 1e3, units.Dist.m);
		planet.envelope.composition.ice = ice;
		setThermalState(planet);
		near(planet.albedo, albedo, 0.005, `${name} albedo`);
		near(planet.F_intrinsic, intrinsicFlux, 0.04, `${name} intrinsic flux`);
		near(planet.temperature_eff.value, temperature, 1.5, `${name} effective temperature`);
		assert.equal(planet.temperature_min.value, planet.temperature_eff.value);
		assert.equal(planet.temperature_max.value, planet.temperature_eff.value);
	}
});

test('equilibrium temperature rises through all albedo transitions', () => {
	const solarFluxAtOneAU = consts.PHY_SUN_LUMINOSITY / (16 * Math.PI * au(1).as(units.Dist.m) ** 2);
	for (const type of [planetTypes.GasGiant, planetTypes.IceGiant, planetTypes.GasDwarf, planetTypes.MiniNeptune]) {
		for (const starTemperature of [3200, 4200, consts.PHY_SUN_TEMP, 6500, 7500]) {
			const star = new Star();
			star.temperature.value = starTemperature;
			const planet = makeGiant(type, star);
			let previous = 0;
			for (let temperature = 30; temperature <= 2400; temperature++) {
				planet.sma = au(Math.sqrt(solarFluxAtOneAU / consts.PHY_SIGMA / temperature ** 4));
				setThermalState(planet);
				assert.ok(planet.temperature_eq.value > previous, `${type}, star ${starTemperature} K, irradiation ${temperature} K`);
				assert.ok(planet.albedo >= 0 && planet.albedo <= 1);
				near(planet.temperature_eff.value ** 4 * consts.PHY_SIGMA,
					planet.temperature_eq.value ** 4 * consts.PHY_SIGMA + planet.F_intrinsic, 1e-8, 'energy balance');
				previous = planet.temperature_eq.value;
			}
		}
	}
});

test('circumbinary irradiation sums stellar fluxes and uses the planetary barycentre orbit', () => {
	const primary = new Star();
	const secondary = new Star();
	secondary.temperature.value = 3200;
	const hosts = new BinaryStar(primary, secondary, au(0.1));
	const giant = makeGiant(planetTypes.GasGiant, hosts);
	const companion = makeGiant(planetTypes.GasGiant, hosts);
	const pair = new BinaryPlanet(giant, companion, au(0.001));
	pair.parentBody = hosts;
	pair.sma = au(5.2);
	pair.eccentricity = 0.6;
	giant.F_tidal.total = 30;
	setThermalState(giant);
	const expectedFlux = 2 * consts.PHY_SUN_LUMINOSITY / (16 * Math.PI * pair.sma.as(units.Dist.m) ** 2 * 0.8);
	near(giant.temperature_bb.value ** 4 * consts.PHY_SIGMA, expectedFlux, 1e-10, 'average incident flux');
	near(giant.temperature_eff.value ** 4 * consts.PHY_SIGMA,
		giant.temperature_eq.value ** 4 * consts.PHY_SIGMA + giant.F_intrinsic + 30, 1e-10, 'tidal heating');
	assert.ok(giant.temperature_min.value < giant.temperature_eff.value);
	assert.ok(giant.temperature_eff.value < giant.temperature_max.value);
});

test('brown-dwarf cooling has no jump at 100 Myr', () => {
	const planet = makeGiant(planetTypes.BrownDwarf);
	planet.mass = new Value(30, units.Mass.M_Jupiter);
	planet.age = new Value(0.099999, units.Time.Gy);
	setThermalState(planet);
	const before = planet.temperature_eff.value;
	planet.age.value = 0.100001;
	setThermalState(planet);
	assert.ok(planet.temperature_eff.value < before);
	near(planet.temperature_eff.value, before, 0.1, '100 Myr cooling transition');
	assert.match(planet.spectralClass, /^L/);
});
