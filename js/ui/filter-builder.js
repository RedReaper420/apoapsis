import { systemTypes, unitNames } from '../data/types.js';
import {
	builderFilterVersion, builderTargets, minBuilderAttempts, defaultBuilderAttempts, maxBuilderAttempts,
	getBuilderFields, getBuilderOperators, compileBuilderFilter, hostOrbitTypes, parentBodyTypes,
	moonCountOperators, defaultMoonCount, canFilterParent, canFilterCompanion,
} from '../data/filter-builder.js';

const enabled = document.getElementById('enable_filter');
const mode = document.getElementById('filter-mode');
const target = document.getElementById('filter-target');
const systemType = document.getElementById('filter-system-type');
const attemptSlider = document.getElementById('filter-attempts');
const attemptCount = document.getElementById('filter-attempt-count');
const attemptTrack = attemptSlider.previousElementSibling;
const minAttemptPosition = Math.log10(minBuilderAttempts);
const maxAttemptPosition = Math.log10(maxBuilderAttempts);
const targetMessage = document.getElementById('filter-target-message');
const moonFilter = document.getElementById('filter-moon');
const hasMoon = document.getElementById('filter-has-moon');
const moonFields = document.getElementById('filter-moon-conditions');
const moonCountOperator = document.getElementById('filter-moon-count-operator');
const moonCount = document.getElementById('filter-moon-count');
const hostFilter = document.getElementById('filter-host');
const filterHostStar = document.getElementById('filter-host-star');
const hostFields = document.getElementById('filter-host-conditions');
const hostOrbit = document.getElementById('filter-host-orbit');
const parentFilter = document.getElementById('filter-parent');
const filterParentBody = document.getElementById('filter-parent-body');
const parentFields = document.getElementById('filter-parent-conditions');
const parentType = document.getElementById('filter-parent-type');
const parentMessage = document.getElementById('filter-parent-message');
const companionFilter = document.getElementById('filter-companion');
const filterCompanion = document.getElementById('filter-binary-companion');
const companionFields = document.getElementById('filter-companion-conditions');
const result = document.getElementById('filter-result');
const resultSeed = document.getElementById('filter-result-seed');
const anyGroupTemplate = document.getElementById('filter-any-group-template');
const bodyEditor = createConditionEditor(
	document.getElementById('filter-condition-list'),
	document.getElementById('filter-add-condition'),
	() => target.value,
);
const moonEditor = createConditionEditor(
	document.getElementById('filter-moon-condition-list'),
	document.getElementById('filter-add-moon-condition'),
	() => 'moon',
);
const hostEditor = createConditionEditor(
	document.getElementById('filter-host-condition-list'),
	document.getElementById('filter-add-host-condition'),
	() => 'star',
);
const parentEditor = createConditionEditor(
	document.getElementById('filter-parent-condition-list'),
	document.getElementById('filter-add-parent-condition'),
	() => parentType.value,
);
const companionEditor = createConditionEditor(
	document.getElementById('filter-companion-condition-list'),
	document.getElementById('filter-add-companion-condition'),
	() => 'binaryComponent',
);

function setOptions(select, options, selected = options[0][0]) {
	select.replaceChildren(...options.map(([value, label]) => new Option(label, String(value))));
	select.value = String(selected);
}

function makeSelect(label) {
	const select = document.createElement('select');
	select.setAttribute('aria-label', label);
	return select;
}

function makeNumberInput(label, value) {
	const input = document.createElement('input');
	input.type = 'number';
	input.step = '0.1';
	input.setAttribute('aria-label', label);
	input.placeholder = label;
	if (Number.isFinite(value)) input.valueAsNumber = value;
	return input;
}

function createConditionRow(bodyTarget, initial = {}) {
	const fields = getBuilderFields(bodyTarget);
	const row = document.createElement('div');
	row.className = 'filter-condition';
	const field = makeSelect('Field');
	const operator = makeSelect('Comparison');
	const inputs = document.createElement('div');
	inputs.className = 'filter-condition-inputs';
	const remove = document.createElement('button');
	remove.type = 'button';
	remove.textContent = 'Remove';
	remove.setAttribute('aria-label', 'Remove condition');
	row.append(field, operator, inputs, remove);
	setOptions(field, [...fields].map(([id, property]) => [id, property.label]), initial.field);
	let read;

	function setFieldValues(values = {}) {
		const property = fields.get(field.value);
		setOptions(operator, getBuilderOperators(property), values.operator);
		inputs.replaceChildren();

		if (property.choices) {
			const choice = makeSelect('Value');
			setOptions(choice, property.choices, values.value);
			inputs.append(choice);
			read = () => ({ field: field.value, operator: operator.value, value: property.choices[choice.selectedIndex][0] });
			operator.onchange = null;
			return;
		}

		const value = makeNumberInput('Value', values.value);
		const max = makeNumberInput('Maximum', values.max);
		let gas;
		if (property.gasChoices) {
			gas = makeSelect('Gas');
			gas.className = 'filter-condition-gas';
			setOptions(gas, property.gasChoices, values.gas);
			inputs.append(gas);
		}
		inputs.append(value, max);
		let unit;
		if (property.units) {
			unit = makeSelect('Unit');
			const defaultUnit = (bodyTarget === 'star' ? property.starUnit : undefined) ?? property.units[0];
			setOptions(unit, property.units.map(id => [id, unitNames.get(id)]), values.unit ?? defaultUnit);
			inputs.append(unit);
		}
		operator.onchange = () => {
			max.hidden = operator.value !== 'between';
			value.placeholder = max.hidden ? 'Value' : 'Minimum';
			value.setAttribute('aria-label', value.placeholder);
		};
		operator.onchange();
		read = () => ({
			field: field.value, operator: operator.value, value: value.valueAsNumber,
			...(unit ? { unit: unit.value } : {}),
			...(gas ? { gas: gas.value } : {}),
			...(max.hidden ? {} : { max: max.valueAsNumber }),
		});
	}

	field.addEventListener('change', () => setFieldValues());
	setFieldValues(initial);
	return { row, field, remove, read: () => read() };
}

function createConditionEditor(list, addButton, getTarget, allowGroups = true) {
	const entries = new Map();

	function appendEntry(element, remove, read) {
		remove.addEventListener('click', () => {
			const neighbor = element.nextElementSibling ?? element.previousElementSibling;
			entries.delete(element);
			element.remove();
			(neighbor?.querySelector('select, button') ?? addButton).focus();
		});
		entries.set(element, read);
		list.append(element);
	}

	function add(initial) {
		if (allowGroups && initial?.anyOf !== undefined) return addGroup(initial.anyOf);
		const { row, field, remove, read } = createConditionRow(getTarget(), initial);
		appendEntry(row, remove, read);
		return field;
	}

	function addGroup(alternatives = [{}]) {
		const group = anyGroupTemplate.content.firstElementChild.cloneNode(true);
		const groupList = group.querySelector('.filter-any-list');
		const addAlternative = group.querySelector('.filter-add-alternative');
		const groupEditor = createConditionEditor(groupList, addAlternative, getTarget, false);
		groupEditor.replace(alternatives);
		appendEntry(group, group.querySelector('.filter-remove-group'), () => ({ anyOf: groupEditor.read() }));
		return groupList.querySelector('select') ?? addAlternative;
	}

	addButton.addEventListener('click', () => add().focus());
	if (allowGroups) {
		const addGroupButton = document.createElement('button');
		addGroupButton.type = 'button';
		addGroupButton.className = 'filter-add-group';
		addGroupButton.textContent = 'Add alternatives';
		addGroupButton.addEventListener('click', () => addGroup().focus());
		addButton.after(addGroupButton);
	}
	return {
		read: () => [...entries.values()].map(read => read()),
		replace(values) {
			entries.clear();
			list.replaceChildren();
			values.forEach(add);
		},
	};
}

function updateRelations() {
	moonFilter.hidden = !builderTargets.get(target.value).canHaveMoons;
	moonFields.hidden = !hasMoon.checked;
	hostFilter.hidden = target.value === 'star';
	hostFields.hidden = !filterHostStar.checked;
	parentFilter.hidden = !canFilterParent(target.value);
	parentFields.hidden = !filterParentBody.checked;
	companionFilter.hidden = !canFilterCompanion(target.value);
	companionFields.hidden = !filterCompanion.checked;
}

function retainAvailableConditions(editor, target, message) {
	const fields = getBuilderFields(target);
	const available = [];
	let removed = false;
	for (const condition of editor.read()) {
		if (condition.anyOf) {
			const alternatives = condition.anyOf.filter(alternative => fields.has(alternative.field));
			if (alternatives.length !== condition.anyOf.length) removed = true;
			if (alternatives.length || condition.anyOf.length === 0) available.push({ anyOf: alternatives });
		} else if (fields.has(condition.field)) {
			available.push(condition);
		} else {
			removed = true;
		}
	}
	editor.replace(available);
	message.textContent = removed ? 'Removed conditions unavailable for the selected body type.' : '';
}

function updateMode() {
	const useBuilder = mode.value === 'builder';
	document.getElementById('filter-builder').hidden = !useBuilder;
	document.getElementById('filter-script').hidden = useBuilder;
}

function readAttemptLimit() {
	return Math.round(10 ** attemptSlider.valueAsNumber);
}

function updateAttemptLimit() {
	const limit = readAttemptLimit();
	attemptCount.value = limit.toLocaleString();
	attemptSlider.setAttribute('aria-valuenow', limit);
	attemptSlider.setAttribute('aria-valuetext', `${attemptCount.value} attempts`);
	const fraction = (attemptSlider.valueAsNumber - minAttemptPosition) / (maxAttemptPosition - minAttemptPosition);
	attemptTrack.style.setProperty('--end', `${100 * fraction}%`);
}

export function readBuilderFilter() {
	if (mode.value !== 'builder') return undefined;
	return {
		version: builderFilterVersion, enabled: enabled.checked,
		target: target.value, systemType: systemType.value, attempts: readAttemptLimit(),
		conditions: bodyEditor.read(),
		...(hasMoon.checked && !moonFilter.hidden ? {
			moonConditions: moonEditor.read(),
			moonCount: { operator: moonCountOperator.value, value: moonCount.valueAsNumber },
		} : {}),
		...(filterHostStar.checked && !hostFilter.hidden ? { hostStar: { orbit: hostOrbit.value, conditions: hostEditor.read() } } : {}),
		...(filterParentBody.checked && !parentFilter.hidden ? { parentBody: { type: parentType.value, conditions: parentEditor.read() } } : {}),
		...(filterCompanion.checked && !companionFilter.hidden ? { companionConditions: companionEditor.read() } : {}),
	};
}

export function loadBuilderFilter(config) {
	if (config === undefined) return;
	// Older settings accepted any positive attempt limit below the new minimum.
	if (Number.isInteger(config?.attempts) && config.attempts > 0 && config.attempts < minBuilderAttempts)
		config = { ...config, attempts: minBuilderAttempts };
	compileBuilderFilter(config);
	mode.value = 'builder';
	enabled.checked = config.enabled;
	target.value = config.target;
	systemType.value = config.systemType;
	attemptSlider.valueAsNumber = Math.log10(config.attempts);
	updateAttemptLimit();
	bodyEditor.replace(config.conditions);
	hasMoon.checked = config.moonConditions !== undefined;
	moonEditor.replace(config.moonConditions ?? []);
	moonCountOperator.value = (config.moonCount ?? defaultMoonCount).operator;
	moonCount.valueAsNumber = (config.moonCount ?? defaultMoonCount).value;
	filterHostStar.checked = config.hostStar !== undefined;
	hostOrbit.value = config.hostStar?.orbit ?? 'any';
	hostEditor.replace(config.hostStar?.conditions ?? []);
	filterParentBody.checked = config.parentBody !== undefined;
	parentType.value = config.parentBody?.type ?? 'planet';
	parentEditor.replace(config.parentBody?.conditions ?? []);
	parentMessage.textContent = '';
	filterCompanion.checked = config.companionConditions !== undefined;
	companionEditor.replace(config.companionConditions ?? []);
	updateRelations();
	targetMessage.textContent = '';
	updateMode();
}

export function updateBuilderResult(seed = '') {
	resultSeed.value = seed;
	result.hidden = !seed;
}

setOptions(target, [...builderTargets].map(([id, entry]) => [id, entry.label]));
setOptions(systemType, [['', 'Any'], ...Object.values(systemTypes).map(type => [type, type])]);
setOptions(hostOrbit, [...hostOrbitTypes]);
setOptions(parentType, [...parentBodyTypes]);
setOptions(moonCountOperator, [...moonCountOperators], defaultMoonCount.operator);
moonCount.valueAsNumber = defaultMoonCount.value;
attemptSlider.min = minAttemptPosition;
attemptSlider.max = maxAttemptPosition;
attemptSlider.valueAsNumber = Math.log10(defaultBuilderAttempts);
attemptSlider.setAttribute('aria-valuemin', minBuilderAttempts);
attemptSlider.setAttribute('aria-valuemax', maxBuilderAttempts);
attemptSlider.addEventListener('input', updateAttemptLimit);
updateAttemptLimit();
target.addEventListener('change', () => {
	retainAvailableConditions(bodyEditor, target.value, targetMessage);
	updateRelations();
});
parentType.addEventListener('change', () => retainAvailableConditions(parentEditor, parentType.value, parentMessage));
hasMoon.addEventListener('change', updateRelations);
filterHostStar.addEventListener('change', updateRelations);
filterParentBody.addEventListener('change', updateRelations);
filterCompanion.addEventListener('change', updateRelations);
mode.addEventListener('change', updateMode);
updateRelations();
updateMode();
