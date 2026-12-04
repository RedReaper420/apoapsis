import * as T from "../data/types.js";
import * as utils from "../utils/utils.js";
import { WATER_ICE_COLOR } from "../generators/terrestrial/ocean.js";
import { getAtmosphereTint, MIN_VISIBLE_ATMOSPHERE_PRESSURE } from "./body-drawers/atmosphere.js";
import { getMergedRingVisual } from "./body-drawers/rings.js";

function createElement(tag, className, text) {
	const element = document.createElement(tag);
	element.className = className;
	if (text !== undefined) element.textContent = text;
	return element;
}

function orbitalDistance(body) {
	const distance = body.sma?.as(T.units.Dist.m);
	return Number.isFinite(distance) && distance > 0 ? distance : 0;
}

function componentDistance(body) {
	const distance = body.orbit?.a;
	return Number.isFinite(distance) && distance > 0 ? distance : 0;
}

function markerDistance(body) {
	const host = body.parentBody;
	if (host instanceof T.Binary && (host.primary === body || host.secondary === body)) {
		return componentDistance(body);
	}
	return orbitalDistance(body);
}

function formatDistance(distance) {
	const au = new T.Value(distance, T.units.Dist.m).as(T.units.Dist.AU);
	const [value, unit] = au >= 0.05 ? [au, 'AU'] : [distance / 1000, 'km'];
	return `${value.toLocaleString('en', { maximumSignificantDigits: 3 })} ${unit}`;
}

function isStellar(body) {
	return body instanceof T.Star || body instanceof T.BinaryStar;
}

function orbitersOf(body) {
	return body.bodies.slice().sort((a, b) => orbitalDistance(a) - orbitalDistance(b));
}

function iconDiameter(body, compact) {
	if (body instanceof T.Star) {
		return utils.clamp(48 + 24 * Math.log10(body.radius.as(T.units.Dist.R_Sun)), 30, 72);
	}
	const radius = body.radius.as(T.units.Dist.R_Earth);
	const diameter = compact ? 12 + 6 * Math.log10(radius) : 20 + 16 * Math.log10(radius);
	return utils.clamp(diameter, 6, compact ? 20 : 48);
}

function blendSurface(pixels, offset, color, factor, brightness = 1) {
	const remaining = 1 - factor;
	const tint = factor * brightness;
	pixels[offset] = pixels[offset] * remaining + color.r * tint;
	pixels[offset + 1] = pixels[offset + 1] * remaining + color.g * tint;
	pixels[offset + 2] = pixels[offset + 2] * remaining + color.b * tint;
}

function smoothstep(start, end, value) {
	const t = utils.clamp((value - start) / (end - start), 0, 1);
	return t * t * (3 - 2 * t);
}

function substellarRegion(cosZenith, line, detail) {
	if (line < 0) return 1;
	if (line >= 1) return 0;
	const variation = Math.min(0.05, 0.75 * Math.min(line, 1 - line));
	const cutoff = line + (detail - 0.5) * variation;
	const transition = Math.max(0.00001, 0.3 * variation);
	return smoothstep(cutoff - transition, cutoff + transition, cosZenith);
}

function getEyeballShading(body, map) {
	const ocean = body.sim.eyeballOcean;
	if (!ocean) return null;
	const liquid = utils.parseColor(ocean.liquidColor);
	const { lavaClimate } = ocean;
	if (lavaClimate) {
		const { coldFourth, hotFourth, solidus, flowTemperature } = lavaClimate;
		const terrain = map.volcanicMap?.data;
		return (pixels, to, from, cosZenith) => {
			const temperature = (coldFourth + (hotFourth - coldFourth) * Math.max(0, cosZenith)) ** 0.25;
			const detail = (terrain?.[from] ?? 128) / 255;
			const shore = utils.clamp(flowTemperature - 32 + (detail - 0.5) * 410, solidus + 8, hotFourth ** 0.25 - 12);
			const melt = smoothstep(shore - 35, shore + 35, temperature);
			const heat = smoothstep(solidus, flowTemperature + 850, temperature);
			blendSurface(pixels, to, liquid, melt * (0.8 + 0.2 * detail), 0.65 + 0.55 * heat);
		};
	}

	const land = utils.parseColor(body.color);
	const ice = utils.parseColor(ocean.iceColor);
	const waterIce = utils.parseColor(WATER_ICE_COLOR);
	const waterIceMask = map.waterIceMap?.data;
	const material = map.materialMap.data;
	return (pixels, to, from, cosZenith) => {
		const detail = material[from + 2] / 255;
		const wet = material[from + 3] / 255;
		const thaw = substellarRegion(cosZenith, ocean.meltLine, detail);
		const vapor = substellarRegion(cosZenith, ocean.vaporLine, detail);
		const basin = (1 - wet) * thaw * substellarRegion(cosZenith, ocean.basinEdge, detail);
		const liquidOcean = wet * thaw * (1 - vapor);
		const brightness = 0.82 + 0.34 * detail;
		pixels[to] *= 1 + (liquid.r / Math.max(1, ice.r) - 1) * liquidOcean;
		pixels[to + 1] *= 1 + (liquid.g / Math.max(1, ice.g) - 1) * liquidOcean;
		pixels[to + 2] *= 1 + (liquid.b / Math.max(1, ice.b) - 1) * liquidOcean;
		blendSurface(pixels, to, land, wet * vapor, brightness);
		blendSurface(pixels, to, liquid, basin * (1 - vapor), brightness);
		if (waterIceMask) {
			const exposed = waterIceMask[from / 4] / 255 * (1 - (wet + basin) * (1 - vapor));
			blendSurface(pixels, to, waterIce, exposed, brightness);
		}
	};
}

function drawSurface(disc, body) {
	const map = body.sim.islandMap;
	const shadeEyeball = getEyeballShading(body, map);
	const size = 48;
	const canvas = createElement('canvas', 'schematic-surface');
	canvas.width = canvas.height = size;
	const source = map.getContext('2d').getImageData(0, 0, map.width, map.height).data;
	const ctx = canvas.getContext('2d');
	const image = ctx.createImageData(size, size);

	for (let row = 0; row < size; row++) {
		const y = (row + 0.5) * 2 / size - 1;
		const v = Math.floor(Math.acos(-y) / Math.PI * map.height);
		for (let col = 0; col < size; col++) {
			const x = (col + 0.5) * 2 / size - 1;
			const zSquared = 1 - x * x - y * y;
			if (zSquared < 0) continue;
			const z = Math.sqrt(zSquared);
			const u = Math.floor((0.5 + Math.atan2(x, z) / (2 * Math.PI)) * map.width);
			const from = (v * map.width + u) * 4;
			const to = (row * size + col) * 4;
			image.data[to] = source[from];
			image.data[to + 1] = source[from + 1];
			image.data[to + 2] = source[from + 2];
			image.data[to + 3] = 255;
			// Show the dayside at a slight angle so both the hot center and cold rim are visible.
			shadeEyeball?.(image.data, to, from, z * 0.9 - x * 0.4 - y * Math.sqrt(0.03));
		}
	}
	ctx.putImageData(image, 0, 0);
	disc.appendChild(canvas);
}

function addAtmosphere(icon, body, diameter, compact) {
	const pressure = body.atmosphere?.pressure?.as(T.units.Press.atm) ?? 0;
	if (pressure < MIN_VISIBLE_ATMOSPHERE_PRESSURE) return 0;
	const { r, g, b, opacity } = getAtmosphereTint(body.atmosphere.composition, pressure);
	const relativeHeight = body.sim.radius_atm / body.sim.radius - 1;
	const width = diameter + utils.clamp(diameter * relativeHeight, compact ? 3 : 5, diameter * 0.4 + 4);
	const atmosphere = createElement('span', 'schematic-atmosphere');
	atmosphere.style.setProperty('--atmosphere-width', `${width}px`);
	atmosphere.style.setProperty('--atmosphere-color', `rgb(${r} ${g} ${b} / ${0.35 + 0.55 * opacity})`);
	icon.appendChild(atmosphere);
	return width;
}

export default class SideView {
	constructor(element, onSelect) {
		this.element = element;
		this.main = element.closest('main');
		this.scroll = element.querySelector('.schematic-scroll');
		this.chart = element.querySelector('.schematic-chart');
		this.onSelect = onSelect;
		this.system = null;
		this.rows = [];
		this.markers = new Map();
		this.selected = null;
		this.rendered = false;
		new ResizeObserver(() => this.layout()).observe(this.scroll);
		document.fonts.ready.then(() => this.layout());
	}

	get active() {
		return !this.element.hidden;
	}

	setActive(active) {
		this.element.hidden = !active;
		this.main.classList.toggle('side-view-active', active);
		if (active) this.render();
	}

	setEffects(showAtmospheres, showCorona) {
		this.element.classList.toggle('hide-schematic-atmospheres', !showAtmospheres);
		this.element.classList.toggle('hide-schematic-coronas', !showCorona);
	}

	setSystem(system) {
		this.system = system;
		this.markers.clear();
		this.selected = null;
		this.rows = [];
		this.chart.replaceChildren();
		this.scroll.scrollTop = 0;
		this.scroll.scrollLeft = 0;
		this.rendered = false;
		if (this.active) this.render();
	}

	select(body) {
		for (const marker of this.markers.get(this.selected) ?? []) {
			marker.setAttribute('aria-pressed', 'false');
		}
		this.selected = body;
		for (const marker of this.markers.get(body) ?? []) {
			marker.setAttribute('aria-pressed', 'true');
		}
	}

	reveal(body) {
		this.markers.get(body)?.[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	render() {
		if (!this.rendered) {
			const root = this.system?.bodies[0];
			if (root) this.appendRow(root);
			else this.chart.appendChild(createElement('p', 'schematic-empty', 'Generate or load a system to see its layout.'));
			this.rendered = true;
		}
		this.layout();
	}

	appendRow(host, heading) {
		const orbiters = orbitersOf(host);
		const planets = orbiters.filter(body => !isStellar(body));
		const row = createElement('section', 'schematic-row');
		row.setAttribute('aria-label', heading ?? `System around ${host.name}`);
		if (heading) row.appendChild(createElement('h2', 'schematic-row-title', heading));

		const orbits = createElement('ul', 'schematic-orbits');
		const bodies = [host, ...planets];
		const columns = bodies.map(body => {
			const column = createElement('li', 'schematic-column');
			this.appendBody(column, body);
			orbits.appendChild(column);
			return column;
		});
		row.appendChild(orbits);
		this.chart.appendChild(row);
		this.rows.push({ orbits, columns, distances: [0, ...planets.map(orbitalDistance)] });

		if (host instanceof T.BinaryStar) {
			for (const component of [host.primary, host.secondary]) {
				if (component.bodies.length > 0) this.appendRow(component, `Orbits around ${component.name}`);
			}
		}
		for (const companion of orbiters.filter(isStellar)) {
			const distance = orbitalDistance(companion);
			const separation = distance > 0 ? ` · ${formatDistance(distance)}` : '';
			this.appendRow(companion, `${companion.name}, companion of ${host.name}${separation}`);
		}
	}

	appendBody(column, body, compact = false) {
		if (body instanceof T.Binary) {
			const pair = createElement('div', 'schematic-pair');
			const primaryDistance = componentDistance(body.primary);
			const secondaryDistance = componentDistance(body.secondary);
			const separation = primaryDistance + secondaryDistance || orbitalDistance(body.primary);
			const unit = body instanceof T.BinaryStar ? T.units.Dist.AU : T.units.Dist.R_Earth;
			const gap = 4 + 8 * Math.log1p(new T.Value(separation, T.units.Dist.m).as(unit));
			pair.style.columnGap = `${Math.min(32, gap)}px`;
			for (const component of [body.primary, body.secondary]) {
				const branch = createElement('div', 'schematic-component');
				this.appendBody(branch, component, compact);
				pair.appendChild(branch);
			}
			column.appendChild(pair);
		}

		const marker = this.createMarker(body, compact);
		column.style.setProperty('--orbit-slot', marker.style.getPropertyValue('--icon-slot'));
		column.appendChild(marker);
		if (isStellar(body) || body.bodies.length === 0) return;

		const children = createElement('ul', 'schematic-children');
		for (const orbiter of orbitersOf(body)) {
			const item = createElement('li', 'schematic-child');
			this.appendBody(item, orbiter, true);
			children.appendChild(item);
		}
		column.appendChild(children);
	}

	createMarker(body, compact) {
		const binary = body instanceof T.Binary;
		const marker = createElement('button', binary ? 'schematic-barycenter' : 'schematic-body');
		marker.type = 'button';
		marker.setAttribute('aria-pressed', String(body === this.selected));
		const name = binary ? `${body.name} barycenter` : body.name;
		const distance = markerDistance(body);
		marker.title = distance > 0 ? `${name} · Semi-major axis ${formatDistance(distance)}` : name;
		marker.addEventListener('click', () => this.onSelect(body));
		if (compact) marker.classList.add('compact');
		if (body instanceof T.Star) marker.classList.add('schematic-star');

		if (!binary) {
			const diameter = iconDiameter(body, compact);
			const icon = createElement('span', 'schematic-icon');
			icon.setAttribute('aria-hidden', 'true');
			icon.style.setProperty('--body-color', body.color || '#a9b7c9');
			icon.style.setProperty('--diameter', `${diameter}px`);
			let atmosphereWidth = 0;
			if (body instanceof T.Star) icon.appendChild(createElement('span', 'schematic-corona'));
			else if (body instanceof T.Planet) atmosphereWidth = addAtmosphere(icon, body, diameter, compact);

			let ringWidth = 0;
			if (body instanceof T.Planet && body.rings?.length) {
				const { outerM, albedo, opacityScale } = getMergedRingVisual(body.rings);
				ringWidth = diameter * utils.clamp(outerM / body.radius.as(T.units.Dist.m), 1.25, 2.1);
				icon.classList.add('ringed');
				icon.style.setProperty('--ring-width', `${ringWidth}px`);
				icon.style.setProperty('--ring-color', `hsl(37 25% ${45 + 40 * albedo}% / ${opacityScale})`);
			}
			marker.style.setProperty('--icon-slot', `${Math.max(compact ? 24 : 32, diameter, ringWidth, atmosphereWidth)}px`);
			const disc = createElement('span', 'schematic-disc');
			if (body.sim?.islandMap) drawSurface(disc, body);
			icon.appendChild(disc);
			marker.appendChild(icon);
		}
		marker.appendChild(createElement('span', 'schematic-label', name));

		const markers = this.markers.get(body) ?? [];
		markers.push(marker);
		this.markers.set(body, markers);
		return marker;
	}

	layout() {
		if (!this.active) return;
		for (const { orbits, columns, distances } of this.rows) {
			if (columns.length < 2) continue;
			const style = getComputedStyle(orbits);
			const insets = parseFloat(style.paddingInlineStart) + parseFloat(style.paddingInlineEnd);
			const gaps = parseFloat(style.columnGap) * (columns.length - 1);
			const occupied = columns.reduce((width, column) => width + column.getBoundingClientRect().width, insets + gaps);
			const available = Math.max(0, this.scroll.clientWidth - occupied);
			// Compress the distance range without collapsing the innermost orbits.
			const innerAxis = distances.find(distance => distance > 0) || 1;
			const axes = distances.map(distance => Math.log1p(distance / innerAxis));
			const outerAxis = axes.at(-1) || 1;
			for (let i = 1; i < columns.length; i++) {
				columns[i].style.marginInlineStart = `${available * (axes[i] - axes[i - 1]) / outerAxis}px`;
			}
		}
	}
}
