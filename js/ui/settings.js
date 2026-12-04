
import eventBus from "../dependencies/event-bus.js";
import events from "../data/events.js";

import consts from "../data/consts.js";

function createSettingRow(tab, labelText, id, tooltip) {
	const settingContainer = document.createElement('div');
	settingContainer.classList.add('setting-container');

	// Label & tooltip
	const labelElement = document.createElement('label');
	labelElement.setAttribute('for', id);
	const labelTextElement = document.createElement('span');
	labelTextElement.innerText = labelText + ':';
	if (tooltip) {
		const tooltipContainer = document.createElement('span');
		tooltipContainer.classList.add('tooltip');
		tooltipContainer.appendChild(labelTextElement);

		const tooltipElement = document.createElement('span');
		tooltipElement.classList.add('tooltiptext');
		tooltipElement.innerText = tooltip;
		tooltipContainer.appendChild(tooltipElement);

		labelElement.appendChild(tooltipContainer);
	}
	else {
		labelElement.appendChild(labelTextElement);
	}
	settingContainer.appendChild(labelElement);
	document.getElementById(tab).appendChild(settingContainer);
	return settingContainer;
}

function addResetButton(container, label, reset) {
	const resetButton = document.createElement('button');
	resetButton.type = 'button';
	resetButton.innerText = '↺';
	resetButton.classList.add('reset');
	resetButton.setAttribute('aria-label', `Reset ${label}`);
	resetButton.addEventListener('click', reset);
	container.appendChild(resetButton);
}

function generateSetting(tab, label, id, type, values, options, tooltip) {
	if (type === 'number') {
		generateNumericSetting(tab, label, [{ id, def: values.def, label }], { ...values, ...options }, tooltip);
		return;
	}

	const row = createSettingRow(tab, label, id, tooltip);
	const input = document.createElement('input');
	input.type = 'checkbox';
	input.name = id;
	input.id = id;
	input.checked = values.def;
	input.addEventListener('input', () => eventBus.emit(id, { data: input.checked }));
	row.appendChild(input);

	addResetButton(row, label, () => {
		input.checked = values.def;
		input.dispatchEvent(new Event('input'));
	});
}

const numericSettings = [];

export function loadNumericSettings(settings) {
	const settingsWithDiskDefaults = {
		planet_disk_solid_mass_multiplier: consts.UI_PLANET_DISK_MULT_VAL_DEF,
		planet_disk_water_ice_multiplier: consts.UI_PLANET_DISK_MULT_VAL_DEF,
		...settings,
	};
	for (const load of numericSettings)
		load(settingsWithDiskDefaults);
}

function generateNumericSetting(tab, label, handles, {
	min, max, sliderMin = min, sliderMax = max, step = 0.1, logarithmic = false,
}, tooltip) {
	const paired = handles.length === 2;
	const row = createSettingRow(tab, label, handles[0].id, tooltip);
	row.classList.add('numeric-setting');

	const sliderGroup = document.createElement('div');
	sliderGroup.className = paired ? 'setting-slider paired' : 'setting-slider';
	const track = document.createElement('div');
	track.className = 'setting-slider-track';
	sliderGroup.appendChild(track);

	const fields = document.createElement('div');
	fields.className = 'setting-values';
	const defaults = handles.map(handle => handle.def);
	const values = [...defaults];
	const stepsPerUnit = 1 / step;

	const controls = handles.map(({ id, label: handleLabel }, index) => {
		const slider = document.createElement('input');
		slider.type = 'range';
		slider.min = logarithmic ? Math.log(sliderMin) : sliderMin;
		slider.max = logarithmic ? Math.log(sliderMax) : sliderMax;
		slider.step = logarithmic ? 'any' : step;
		slider.setAttribute('aria-label', handleLabel);
		slider.addEventListener('input', () => setSliderValue(index, slider.valueAsNumber));
		sliderGroup.appendChild(slider);

		const field = document.createElement('input');
		field.type = 'number';
		field.id = id;
		field.name = id;
		field.step = step;
		if (paired)
			field.setAttribute('aria-label', handleLabel);
		field.addEventListener('input', () => {
			const value = field.valueAsNumber;
			const [lower, upper] = bounds(index);
			if (Number.isFinite(value) && value >= lower && value <= upper)
				setValue(index, value, index);
		});
		const commit = () => {
			const value = field.valueAsNumber;
			setValue(index, Number.isFinite(value) ? value : values[index]);
		};
		field.addEventListener('blur', commit);
		field.addEventListener('keydown', event => {
			if (event.key === 'Enter')
				commit();
		});
		fields.appendChild(field);
		return { slider, field };
	});

	function bounds(index) {
		if (paired)
			return index === 0 ? [min, values[1]] : [values[0], max];
		return [min ?? -Infinity, max ?? Infinity];
	}

	function render(editingIndex) {
		controls.forEach(({ slider, field }, index) => {
			const [lower, upper] = bounds(index);
			field.min = Number.isFinite(lower) ? lower : '';
			field.max = Number.isFinite(upper) ? upper : '';
			if (editingIndex !== index)
				field.value = values[index];
			slider.value = logarithmic ? Math.log(values[index]) : values[index];
			slider.setAttribute('aria-valuetext', String(values[index]));
			if (logarithmic)
				slider.setAttribute('aria-valuenow', values[index]);
			if (paired) {
				slider.setAttribute('aria-valuemin', lower);
				slider.setAttribute('aria-valuemax', upper);
			}
			const endpoint = paired && index === 0 ? '--start' : '--end';
			track.style.setProperty(endpoint, `${100 * sliderFraction(slider)}%`);
		});
	}

	function publish(index) {
		eventBus.emit(handles[index].id, { data: values[index] });
	}

	function setSliderValue(index, position) {
		const value = logarithmic ? Math.round(Math.exp(position) * stepsPerUnit) / stepsPerUnit : position;
		setValue(index, value);
	}

	function setValue(index, value, editingIndex, force = false) {
		const [lower, upper] = bounds(index);
		const next = Math.min(upper, Math.max(lower, value));
		const changed = values[index] !== next;
		values[index] = next;
		render(editingIndex);
		if (changed || force)
			publish(index);
	}

	function replaceValues(nextValues) {
		// Publish the upper bound first if the new range lies above the old one.
		const order = paired && nextValues[0] > values[1] ? [1, 0] : values.keys();
		nextValues.forEach((value, index) => { values[index] = value; });
		render();
		for (const index of order)
			publish(index);
	}

	numericSettings.push(settings => {
		const loaded = handles.map(({ id }) => Number(settings[id.replace('settings_', '')]));
		if (paired && loaded.every(Number.isFinite)) {
			// Load both ends together so neither is constrained by the previous range.
			const ordered = loaded.map(value => Math.min(max, Math.max(min, value))).sort((a, b) => a - b);
			replaceValues(ordered);
		}
		else {
			loaded.forEach((value, index) => {
				if (Number.isFinite(value))
					setValue(index, value, undefined, true);
			});
		}
	});

	row.append(sliderGroup, fields);
	addResetButton(row, label, () => replaceValues(defaults));
	if (paired)
		bindRangePointer(sliderGroup, track, controls.map(({ slider }) => slider), setSliderValue);
	render();
}

function sliderFraction(slider) {
	return (slider.valueAsNumber - Number(slider.min)) / (Number(slider.max) - Number(slider.min));
}

function bindRangePointer(group, track, sliders, setSliderValue) {
	let drag;

	function move(event) {
		if (drag?.pointerId !== event.pointerId)
			return;

		// When the thumbs overlap, the direction of the drag picks which end to move.
		if (drag.index === undefined) {
			if (event.clientX === drag.startX)
				return;
			drag.index = event.clientX < drag.startX ? 0 : 1;
			sliders[drag.index].focus({ preventScroll: true });
		}

		const { left, width } = track.getBoundingClientRect();
		const fraction = (event.clientX - left - drag.offset) / width;
		const slider = sliders[drag.index];
		const min = Number(slider.min);
		slider.valueAsNumber = min + fraction * (Number(slider.max) - min);
		setSliderValue(drag.index, slider.valueAsNumber);
	}

	group.addEventListener('pointerdown', event => {
		if (event.button !== 0 || drag)
			return;

		const { left, width } = track.getBoundingClientRect();
		const positions = sliders.map(slider => left + width * sliderFraction(slider));
		const distances = positions.map(position => Math.abs(event.clientX - position));
		const overlapping = positions[0] === positions[1];
		let index = distances[0] < distances[1] ? 0 : 1;
		if (overlapping)
			index = event.clientX < positions[0] ? 0 : 1;

		const onThumb = distances[index] <= left - group.getBoundingClientRect().left;
		event.preventDefault();
		sliders[index].focus({ preventScroll: true });
		drag = {
			pointerId: event.pointerId,
			startX: event.clientX,
			index: overlapping && onThumb ? undefined : index,
			offset: onThumb ? event.clientX - positions[index] : 0,
		};
		group.setPointerCapture(event.pointerId);
		if (!onThumb)
			move(event);
	});
	group.addEventListener('pointermove', move);
	group.addEventListener('lostpointercapture', event => {
		if (drag?.pointerId === event.pointerId)
			drag = undefined;
	});
}

/**
 * Adds a horizontal ruler (`<hr>`) to the specified settings tab.
 * @param {string} tab - Settings tab HTML `id`
 */
function addRuler(tab) {
	const tabElement = document.getElementById(tab);
	const hr = document.createElement('hr');
	hr.style.opacity = '50%';
	tabElement.appendChild(hr);
}

// ---

// Seed input
const gen_seed = document.getElementById('gen_seed');
gen_seed.addEventListener('input', (e) => {
	eventBus.emit(events.Generator.Settings.Seed, { data: e.currentTarget.value });
});

//#region | Stars

// Binary star chance input
generateSetting(
	'tab_Stars', 
	'Binary star chance',
	events.Generator.Settings.Star.BinaryChance, 
	'number',
	{
		def: consts.UI_STAR_BINARY_CHANCE_VAL_DEF,
		min: consts.UI_STAR_BINARY_CHANCE_LIM_MIN,
		max: consts.UI_STAR_BINARY_CHANCE_LIM_MAX
	},
	{ step: 0.01 },
);

addRuler('tab_Stars');

// Star mass range
generateNumericSetting(
	'tab_Stars',
	'Star mass',
	[
		{
			id: events.Generator.Settings.Star.MassMin,
			label: 'Minimal star mass',
			def: consts.UI_STAR_MASS_MIN_VAL_DEF,
		},
		{
			id: events.Generator.Settings.Star.MassMax,
			label: 'Maximal star mass',
			def: consts.UI_STAR_MASS_MAX_VAL_DEF,
		},
	],
	{
		min: consts.UI_STAR_MASS_LIM_MIN,
		max: consts.UI_STAR_MASS_LIM_MAX,
		step: 0.01,
		logarithmic: true,
	},
	`Unit: M☉\nRange: 0.08–150\nLogarithmic scale`
);

// Use IMF mass sampling toggle
generateSetting(
	'tab_Stars', 
	'Use IMF',
	events.Generator.Settings.Star.MassUseIMF, 
	'checkbox',
	{
		def: consts.UI_STAR_MASS_USE_IMF_VAL_DEF
	},
	{},
	`Toggles usage of initial mass function instead of uniform distribution.`
);

addRuler('tab_Stars');

// Star metallicity range
generateNumericSetting(
	'tab_Stars',
	'Star metallicity',
	[
		{
			id: events.Generator.Settings.Star.MetallicityMin,
			label: 'Minimal star metallicity',
			def: consts.UI_STAR_METALLICITY_MIN_VAL_DEF,
		},
		{
			id: events.Generator.Settings.Star.MetallicityMax,
			label: 'Maximal star metallicity',
			def: consts.UI_STAR_METALLICITY_MAX_VAL_DEF,
		},
	],
	{
		min: consts.UI_STAR_METALLICITY_LIM_MIN,
		max: consts.UI_STAR_METALLICITY_LIM_MAX,
	}
);

// Gaussian distribution for metallicity toggle
generateSetting(
	'tab_Stars', 
	'Use gaussian distribution',
	events.Generator.Settings.Star.MetallicityGaussian, 
	'checkbox',
	{
		def: consts.UI_STAR_METALLICITY_USE_GAUSSIAN_VAL_DEF
	},
	{}
);

// The metallicity sliders have finite scales; the fields retain their original bounds.
generateSetting(
	'tab_Stars', 
	'Mean star metallicity',
	events.Generator.Settings.Star.MetallicityMean, 
	'number',
	{
		def: consts.UI_STAR_METALLICITY_MEAN_VAL_DEF,
		sliderMin: consts.UI_STAR_METALLICITY_LIM_MIN,
		sliderMax: consts.UI_STAR_METALLICITY_LIM_MAX,
	},
	{ step: 0.05 }
);

// Standard deviation of star metallicity input
generateSetting(
	'tab_Stars', 
	'Standard deviation for star metallicity',
	events.Generator.Settings.Star.MetallicityStD, 
	'number',
	{
		def: consts.UI_STAR_METALLICITY_STD_VAL_DEF,
		min: consts.UI_STAR_METALLICITY_STD_LIM_MIN,
		sliderMax: consts.UI_STAR_METALLICITY_LIM_MAX,
	},
	{ step: 0.05 }
);

addRuler('tab_Stars');

// Unbound age toggle
generateSetting(
	'tab_Stars', 
	'Unbound age (10 Gy+)',
	events.Generator.Settings.Star.AgeUnbound, 
	'checkbox',
	{
		def: consts.UI_STAR_AGE_UNBOUND_VAL_DEF
	},
	{},
	`Bound: attempts to set the system's age between 1 and 10 Gyrs.
	
	Unbound: sets the system's age between 20% and 80% of the first star's total lifespan.`
);

//#endregion

//#region | Planets' orbits

// S-type orbits safety factor input
generateSetting(
	'tab_PlanetsOrbits', 
	'S-type orbits safety factor', 
	events.Generator.Settings.PlanetOrbit.sTypeSafetyFactor, 
	'number',
	{
		def: consts.UI_PLANET_S_TYPE_SAFETY_FACTOR_VAL_DEF,
		min: consts.UI_PLANET_S_TYPE_SAFETY_FACTOR_LIM_MIN,
		max: consts.UI_PLANET_S_TYPE_SAFETY_FACTOR_LIM_MAX,
	},
	{ step: 0.05 },
	`Determines maximal allowed orbits for planets on S-type orbits.`
);

// Enable P-type orbits toggle
generateSetting(
	'tab_PlanetsOrbits', 
	'Enable P-type orbits', 
	events.Generator.Settings.PlanetOrbit.pTypeEnabled, 
	'checkbox',
	{
		def: consts.UI_PLANET_P_TYPE_ENABLED_VAL_DEF
	},
	{},
	`Determines if circumbinary planets and moons (like Tatooine) are allowed to be generated.`
);

// P-type orbits safety factor input
generateSetting(
	'tab_PlanetsOrbits', 
	'P-type orbits safety factor', 
	events.Generator.Settings.PlanetOrbit.pTypeSafetyFactor, 
	'number',
	{
		def: consts.UI_PLANET_P_TYPE_SAFETY_FACTOR_VAL_DEF,
		min: consts.UI_PLANET_P_TYPE_SAFETY_FACTOR_LIM_MIN,
		max: consts.UI_PLANET_P_TYPE_SAFETY_FACTOR_LIM_MAX,
	},
	{ step: 0.05 },
	`Determines minimal allowed orbits for planets on P-type orbits.`
);

addRuler('tab_PlanetsOrbits');

// Enable Type I migration toggle
generateSetting(
	'tab_PlanetsOrbits', 
	'Enable Type I migration', 
	events.Generator.Settings.PlanetOrbit.type1MigrationEnabled, 
	'checkbox',
	{
		def: consts.UI_PLANET_MIGRATION_TYPE_1_ENABLED_VAL_DEF
	},
	{},
	`Slow inward migration of low-mass planets in the early period of the planetary system.`
);

// Type I migration coefficient input
generateSetting(
	'tab_PlanetsOrbits', 
	'Type I migration coefficient', 
	events.Generator.Settings.PlanetOrbit.type1MigrationCoeff, 
	'number',
	{
		def: consts.UI_PLANET_MIGRATION_TYPE_1_COEFF_VAL_DEF,
		min: consts.UI_PLANET_MIGRATION_TYPE_1_COEFF_LIM_MIN,
		max: consts.UI_PLANET_MIGRATION_TYPE_1_COEFF_LIM_MAX,
	},
	{}
);

// Enable Type II migration toggle
generateSetting(
	'tab_PlanetsOrbits', 
	'Enable Type II migration', 
	events.Generator.Settings.PlanetOrbit.type2MigrationEnabled, 
	'checkbox',
	{
		def: consts.UI_PLANET_MIGRATION_TYPE_2_ENABLED_VAL_DEF
	},
	{},
	`Fast inward migration of high-mass planets in the early period of the planetary system.`
);

// Type II migration coefficient input
generateSetting(
	'tab_PlanetsOrbits', 
	'Type II migration coefficient', 
	events.Generator.Settings.PlanetOrbit.type2MigrationCoeff, 
	'number',
	{
		def: consts.UI_PLANET_MIGRATION_TYPE_2_COEFF_VAL_DEF,
		min: consts.UI_PLANET_MIGRATION_TYPE_2_COEFF_LIM_MIN,
		max: consts.UI_PLANET_MIGRATION_TYPE_2_COEFF_LIM_MAX,
	},
	{}
);

// Interpolate migration regimes toggle
generateSetting(
	'tab_PlanetsOrbits', 
	'Interpolate migration regimes', 
	events.Generator.Settings.PlanetOrbit.migrationInterpolated, 
	'checkbox',
	{
		def: consts.UI_PLANET_MIGRATION_INTERPOLATED_VAL_DEF
	},
	{},
	`Linear interpolation of migration regimes for planets with masses between 15 M⊕ and 120 M⊕.`
);

// Grand Tack chance input
generateSetting(
	'tab_PlanetsOrbits', 
	'Grand Tack activation chance', 
	events.Generator.Settings.PlanetOrbit.grandTackChance, 
	'number',
	{
		def: consts.UI_PLANET_MIGRATION_GRAND_TACK_CHANCE_VAL_DEF,
		min: consts.UI_PLANET_MIGRATION_GRAND_TACK_CHANCE_LIM_MIN,
		max: consts.UI_PLANET_MIGRATION_GRAND_TACK_CHANCE_LIM_MAX,
	},
	{ step: 0.01 },
	`Determines a chance for two giant planets (>= 60 M⊕) to start the Grand Tack (outward migration) at some point.`
);

// Hill safety factor input
generateSetting(
	'tab_PlanetsOrbits', 
	'Hill orbit safety factor', 
	events.Generator.Settings.PlanetOrbit.hillSafetyFactor, 
	'number',
	{
		def: consts.UI_PLANET_MIGRATION_HILL_SAFETY_FACTOR_VAL_DEF,
		min: consts.UI_PLANET_MIGRATION_HILL_SAFETY_FACTOR_LIM_MIN,
		max: consts.UI_PLANET_MIGRATION_HILL_SAFETY_FACTOR_LIM_MAX,
	},
	{},
	`Determines how close planets can get to one another without triggering a close encounter (orbits shift, planet ejection or collision) during the migration simulation.`
);

//#endregion

//#region | Planets

// Planet amount multiplier input
generateSetting(
	'tab_Planets', 
	'Planets amount multiplier', 
	events.Generator.Settings.Planet.amountMultiplier, 
	'number',
	{
		def: consts.UI_PLANET_AMOUNT_MULT_VAL_DEF,
		min: consts.UI_PLANET_AMOUNT_MULT_LIM_MIN,
		max: consts.UI_PLANET_AMOUNT_MULT_LIM_MAX,
	},
	{}
);

const diskMultiplierBounds = {
	def: consts.UI_PLANET_DISK_MULT_VAL_DEF,
	min: consts.UI_PLANET_DISK_MULT_LIM_MIN,
	max: consts.UI_PLANET_DISK_MULT_LIM_MAX,
};

generateSetting(
	'tab_Planets',
	'Solid material supply',
	events.Generator.Settings.Planet.diskSolidMassMultiplier,
	'number',
	diskMultiplierBounds,
	{ step: 0.01, logarithmic: true },
	'Scales initial planetary core masses before gas accretion and migration. A value of 1 uses the baseline mass profile.'
);

generateSetting(
	'tab_Planets',
	'Water ice content',
	events.Generator.Settings.Planet.diskWaterIceMultiplier,
	'number',
	diskMultiplierBounds,
	{ step: 0.01, logarithmic: true },
	'Scales the ratio of water ice to rock and iron in forming planetary cores. A value of 1 uses the baseline composition.'
);

// Binary chance input
generateSetting(
	'tab_Planets', 
	'Bonus giant impact chance', 
	events.Generator.Settings.Planet.bonusGiantImpactChance, 
	'number',
	{
		def: consts.UI_PLANET_BONUS_GIANT_IMPACT_CHANCE_VAL_DEF,
		min: consts.UI_PLANET_BONUS_GIANT_IMPACT_CHANCE_LIM_MIN,
		max: consts.UI_PLANET_BONUS_GIANT_IMPACT_CHANCE_LIM_MAX,
	},
	{ step: 0.01 },
	`Determines a chance to add a giant impact entry to a planet's history even if it didn't get actual impacts during the migration simulation.`
);

// Max bonus impacts input
generateSetting(
	'tab_Planets', 
	'Maximal number of bonus giant impacts', 
	events.Generator.Settings.Planet.maxBonusGiantImpacts, 
	'number',
	{
		def: consts.UI_PLANET_MAX_BONUS_GIANT_IMPACTS_VAL_DEF,
		min: consts.UI_PLANET_MAX_BONUS_GIANT_IMPACTS_LIM_MIN,
		max: consts.UI_PLANET_MAX_BONUS_GIANT_IMPACTS_LIM_MAX,
	},
	{ step: 1 }
);

// Binary chance input
generateSetting(
	'tab_Planets', 
	'Maximal binary planet chance', 
	events.Generator.Settings.Planet.binaryChance, 
	'number',
	{
		def: consts.UI_PLANET_BINARY_CHANCE_VAL_DEF,
		min: consts.UI_PLANET_BINARY_CHANCE_LIM_MIN,
		max: consts.UI_PLANET_BINARY_CHANCE_LIM_MAX,
	},
	{ step: 0.01 }
);

// Life chance input
generateSetting(
	'tab_Planets', 
	'Life presence chance', 
	events.Generator.Settings.Planet.lifeChance, 
	'number',
	{
		def: consts.UI_PLANET_LIFE_CHANCE_DEF,
		min: consts.UI_PLANET_LIFE_CHANCE_LIM_MIN,
		max: consts.UI_PLANET_LIFE_CHANCE_LIM_MAX,
	},
	{},
	`Determines a chance for a planet, even with ideal conditions, to be able to develop any life.`
);

//#endregion
