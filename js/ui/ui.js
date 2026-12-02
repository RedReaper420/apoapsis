
import eventBus from "../dependencies/event-bus.js";
import events from "../data/events.js";

import Toastify from '../dependencies/toastify-es.js';

import "./settings.js";
import { saveDocument } from "./document.js";
import "./script-selector.js";
import * as T from "../data/types.js";
import consts from "../data/consts.js";

//#region | Toasts

function showNoSystemToast() {
	Toastify({
		text: "The system hasn't been generated yet!",
		duration: 3000,
		position: 'center',
		gravity: 'top',
		style: {
			color: 'var(--col-main)',
			background: 'var(--col-background)',
			border: '1px solid var(--col-main)',
			borderRadius: 'var(--corner-radius)'
		}
	}).showToast();
}

function showSystemFoundToast() { 
	Toastify({
		text: "Succesfully generated a system that meets the conditions.",
		duration: 3000,
		position: 'center',
		gravity: 'top',
		style: {
			color: 'var(--col-main)',
			background: 'var(--col-background)',
			border: '1px solid limegreen',
			borderRadius: 'var(--corner-radius)'
		}
	}).showToast();
}

function showSystemNotFoundToast() {
	Toastify({
		text: "Failed to generate a system that meets the conditions.",
		duration: 3000,
		position: 'center',
		gravity: 'top',
		style: {
			color: 'var(--col-main)',
			background: 'var(--col-background)',
			border: '1px solid crimson',
			borderRadius: 'var(--corner-radius)'
		}
	}).showToast();
}

eventBus.on(events.Generator.Generation.Completed, (cb) => {
	const generateButton = document.querySelector('button[name=generate]');
	if (generateButton)
		generateButton.disabled = false;

	if (cb.status === 'found')
		showSystemFoundToast();
	else if (cb.status === 'not_found')
		showSystemNotFoundToast();
});

//#endregion

//#region | Tabs setup

const tabContent = document.querySelectorAll('.tabContent');
const tabButtons = document.querySelectorAll('.tabButton');

function openTab(evt, tabName) {
	if (!evt.currentTarget.classList.contains('active')) {
		closeTab();
		evt.currentTarget.className += " active";
		document.getElementById(tabName).className += " active";
	}
}

function closeTab() {
	tabContent.forEach(section => { section.classList.remove('active'); });
	tabButtons.forEach(tab => { tab.classList.remove('active'); });
}

// Tabs initiation
for (let i = 0; i < tabButtons.length; i++) {
	tabButtons[i].addEventListener('click', (e) => { openTab(e, tabButtons[i].name); });

	if (i === 0)
		tabButtons[i].click();
}

//#endregion

// Keep collapsed overlays out of the tab order and accessibility tree.
const settingsOverlay = document.getElementById('generatorSettings');
settingsOverlay.inert = !settingsOverlay.classList.contains('open');
settingsOverlay.setAttribute('aria-hidden', String(settingsOverlay.inert));

const systemLoader = document.getElementById('systemLoader');
const settingsLoader = document.getElementById('settingsLoader');

function showErrorToast(message) {
	Toastify({
		text: message,
		duration: 4000,
		position: 'center',
		gravity: 'top',
		style: {
			color: 'var(--col-main)',
			background: 'var(--col-background)',
			border: '1px solid crimson',
			borderRadius: 'var(--corner-radius)'
		}
	}).showToast();
}

/** Applies a value from a saved settings file, clamping numeric values to the input's bounds. */
function applySettingValue(input, rawValue) {
	if (input.type === 'checkbox') {
		input.checked = Boolean(rawValue);
		return true;
	}

	const value = Number(rawValue);
	if (!Number.isFinite(value))
		return false;

	const min = input.min === '' ? -Infinity : Number(input.min);
	const max = input.max === '' ? Infinity : Number(input.max);
	input.value = Math.min(max, Math.max(min, value));
	return true;
}

// System load upon file select handle
systemLoader.addEventListener('change', async () => {
	if (!systemLoader.files.length)
		return;

	try {
		const data = await systemLoader.files[0].text();

		const classMap = {
			'Star': T.Star,
			'Planet': T.Planet,
			'BinaryStar': T.BinaryStar,
			'BinaryPlanet': T.BinaryPlanet,
			'Value': T.Value,
		};

		function reviver(key, value) {
			if (value && typeof value === 'object' && value.$type && classMap[value.$type]) {
				Object.setPrototypeOf(value, classMap[value.$type].prototype);
			}
			return value;
		}

		const loadedSystem = JSON.retrocycle(JSON.parse(data, reviver));
		eventBus.emit(events.Generator.Generation.Completed, { data: loadedSystem });
	}
	catch (error) {
		console.error('Failed to load system:', error);
		showErrorToast('Failed to load system: invalid file.');
	}
	finally {
		// Clearing the input allows selecting the same file again.
		systemLoader.value = '';
	}
});

// Settings load upon file select handle
settingsLoader.addEventListener('change', async () => {
	if (!settingsLoader.files.length)
		return;

	try {
		const data = await settingsLoader.files[0].text();
		const settings = JSON.parse(data);

		const inputs = Array.from(document.getElementsByTagName('input'));
		inputs.forEach(input => {
			const setting = input.name.replace('settings_', '');

			if (settings[setting] !== undefined && applySettingValue(input, settings[setting]))
				input.dispatchEvent(new Event('input'));
		});

		// An empty user seed must stay empty; otherwise a previously generated random
		// seed gets pinned and all subsequent generations would repeat it.
		const seed = document.getElementById('gen_seed');
		seed.value = settings.seed_user ?? '';
		seed.placeholder = settings.seed ?? '';
		seed.dispatchEvent(new Event('input'));
	}
	catch (error) {
		console.error('Failed to load settings:', error);
		showErrorToast('Failed to load settings: invalid file.');
	}
	finally {
		settingsLoader.value = '';
	}
});

// Simulation settings buttons initialization and click event emitting for buttons
const simToggleDefaults = {
	pause: consts.UI_SIM_PAUSE_VAL_DEF,
	setting_surfaceLock: consts.UI_SIM_SURFACE_LOCK_VAL_DEF,
	setting_enableLighting: consts.UI_SIM_ENABLE_LIGHTING_VAL_DEF,
	setting_applyHDR: consts.UI_SIM_APPLY_HDR_VAL_DEF,
	setting_enableBloom: consts.UI_SIM_ENABLE_BLOOM_VAL_DEF,
	setting_showMagnetospheres: consts.UI_SIM_SHOW_MAGNETOSPHERES_VAL_DEF,
	setting_showAtmospheres: consts.UI_SIM_SHOW_ATMOSPHERES_VAL_DEF,
	setting_showAuroras: consts.UI_SIM_SHOW_AURORAS_VAL_DEF,
	setting_showGrid: consts.UI_SIM_SHOW_GRID_VAL_DEF,
	setting_showHabitableZone: consts.UI_SIM_SHOW_HABITABLE_ZONE_VAL_DEF,
	setting_showStarsCorona: consts.UI_SIM_SHOW_STARS_CORONA_VAL_DEF,
	setting_trueStarsRotation: consts.UI_SIM_TRUE_STARS_ROTATION_VAL_DEF,
	setting_applyScaling: consts.UI_SIM_APPLY_SCALING_VAL_DEF,
	setting_showMarkers: consts.UI_SIM_SHOW_MARKERS_VAL_DEF,
	setting_keepUIVisibile: consts.UI_SIM_KEEP_UI_VISIBLE_VAL_DEF,
};

function updatePauseButtonIcon(button) {
	button.innerHTML = button.classList.contains('on') ? '▶️' : '⏸️';
}

function updateDrawTrailsButtonIcon(button) {
	switch (Number(button.dataset.currentSetting)) {
		case 0: button.innerHTML = '⚫'; break;
		case 1: button.innerHTML = '💫'; break;
		case 2: button.innerHTML = '🌠'; break;
	}
}

const buttons = Array.from(document.getElementsByTagName('button'));
buttons.forEach(button => {
	if (Object.hasOwn(simToggleDefaults, button.name)) {
		button.classList.toggle('on', Boolean(simToggleDefaults[button.name]));
		if (button.name === 'pause')
			updatePauseButtonIcon(button);
	}
	else if (button.name === 'setting_drawTrails') {
		button.dataset.currentSetting = String(consts.UI_SIM_DRAW_TRAILS_VAL_DEF);
		updateDrawTrailsButtonIcon(button);
	}

	button.addEventListener('click', (e) => {
		// Buttons can contain nested elements (e.g. the ⚙️ glyph), so use currentTarget.
		eventBus.emit(events.UI.ButtonClick, { data: e.currentTarget });
	});
});

eventBus.on(events.UI.ButtonClick, (cb) => handleButtonClick(cb.data));

/**
 * @param {HTMLButtonElement} button 
 */
function handleButtonClick(button) {
	if (!(button instanceof HTMLButtonElement))
		return;

	if (button.classList.contains('toggle'))
		button.classList.toggle('on');
	else if (button.classList.contains('multitoggle'))
		button.dataset.currentSetting = String((Number(button.dataset.currentSetting) + 1) % Number(button.dataset.settings));

	switch (button.name) {
		case 'generate': {
			// Generation (especially with filters) can take a while; prevent overlapping runs.
			button.disabled = true;
			eventBus.emit(events.Generator.Generation.Start);
			break;
		}
		
		case 'settings': {
			const settings = document.getElementById('generatorSettings');
			settings.classList.toggle('open');
			const open = settings.classList.contains('open');
			settings.inert = !open;
			settings.setAttribute('aria-hidden', String(!open));
			eventBus.emit(events.UI.SettingsOverlayToggle, { value: open });
			break;
		}

		case 'document': {
			if (!window.apoapsis_system) {
				showNoSystemToast();
			}
			else {
				saveDocument();
			}
			break;
		}

		case 'save': {
			saveSystem();
			break;
		}

		case 'load': {
			systemLoader.click();
			break;
		}

		case 'copySeed': {
			copySeed();
			break;
		}

		case 'resetSeed': {
			const seed = document.getElementById('gen_seed');
			seed.placeholder = seed.value;
			seed.value = '';
			seed.dispatchEvent(new Event('input'));

			break;
		}

		case 'saveSettings': {
			saveSettings();
			break;
		}

		case 'loadSettings': {
			settingsLoader.click();
			break;
		}

		case 'navigation': 
		case 'inspector': {
			button.innerHTML = button.classList.contains('on')
				? `${button.innerText} ${button.name.charAt(0).toUpperCase() + button.name.slice(1)}` 
				: button.innerText.slice(0, 2);
			const targetPanel = document.getElementById(button.name);
			targetPanel.classList.toggle('closed');
			targetPanel.inert = targetPanel.classList.contains('closed');
			break;
		}

		case 'pause':
			updatePauseButtonIcon(button);
		case 'setting_surfaceLock':
		case 'setting_enableLighting':
		case 'setting_applyHDR':
		case 'setting_enableBloom':
		case 'setting_showMagnetospheres':
		case 'setting_showAtmospheres':
		case 'setting_showAuroras':
		case 'setting_showGrid':
		case 'setting_showHabitableZone':
		case 'setting_showStarsCorona':
		case 'setting_trueStarsRotation':
		case 'setting_applyScaling':
		case 'setting_showMarkers':
		case 'setting_keepUIVisibile': {
			eventBus.emit(events.UI.SettingToggle, { setting: button.name, value: button.classList.contains('on') });
			break;
		}

		case 'setting_drawTrails': {
			updateDrawTrailsButtonIcon(button);
			eventBus.emit(events.UI.SettingToggle, { setting: button.name, value: Number(button.dataset.currentSetting) });
			break;
		}
	}
}

function saveSystem() {
	if (!window.apoapsis_system) {
		showNoSystemToast();
		return;
	}
	
	// Making a copy of the generated system.
	// Using decycle + retrocycle to get rid of circular references.
	const systemSaved = JSON.retrocycle(JSON.parse(
		JSON.stringify(JSON.decycle(window.apoapsis_system))
	));
	
	// Deleting unnecessary properties
	const optimize = (body) => {
		delete body.planetEvolution;
		delete body.sim;
		delete body.systemRadius;
		delete body.position;
		delete body.renderer;

		// ---

		if (body.$type.includes('Binary')) {
			optimize(body.primary);
			optimize(body.secondary);
		}
		body.bodies.forEach(child => { 
			optimize(child);
		});
	}
	systemSaved.bodies.forEach(body => { optimize(body) });

	// Saving the system into a file
	const data = JSON.stringify(JSON.decycle(systemSaved), null, '\t');
	const blob = new Blob([data], { type: "application/json" });
	
	const timestamp = (new Date()).toISOString();
	
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = `Apoapsis System ${timestamp}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveSettings() {
	const data = JSON.stringify(window.apoapsis_generator.settings, null, '\t');
	const blob = new Blob([data], { type: "application/json" });
	
	const timestamp = (new Date()).toISOString();
	
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = `Apoapsis Settings ${timestamp}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function copySeed() {
	const seed = document.getElementById('gen_seed');
	const value = seed.value ? seed.value : seed.placeholder;

	if (navigator.clipboard && window.isSecureContext) {
		navigator.clipboard.writeText(value);
	}
	else {
		const textArea = document.createElement('textarea');
		textArea.value = value;
		
		textArea.style.position = 'fixed';
		textArea.style.left = '-999999px';
		textArea.style.top = '-999999px';
		document.body.appendChild(textArea);
		
		textArea.focus();
		textArea.select();
		
		new Promise((resolve, reject) => {
			try {
				const successful = document.execCommand('copy');
				document.body.removeChild(textArea);
				if (successful) {
					resolve();
				} else {
					reject(new Error('Failed to copy text.'));
					alert('Failed to copy text. Copy the seed manually, or save the config and retrieve the seed from there.');
				}
			} catch (err) {
				document.body.removeChild(textArea);
				reject(err);
				alert('Failed to copy text. Copy the seed manually, or save the config and retrieve the seed from there.');
			}
		});
	}
}

//#region | Outbound URL setup

const defaultUrl = `https://github.com/RedReaper420/apoapsis`;

const outboundUrlPrompt = document.getElementById('outboundPage');
const outboundButton = document.getElementById('outboundButton');

fetch(`home_url.txt?t=${Date.now()}`, { cache: 'no-store' })
.then(response => {
	if (response.ok) {
		return response.text();
	}
	else {
		console.error(response.status);
		return defaultUrl;
	}
})
.then(response => {
	outboundUrlPrompt.innerText = response;
	outboundButton.href = response;
})
.catch(() => {
	outboundUrlPrompt.innerText = defaultUrl;
	outboundButton.href = defaultUrl;
});

//#endregion
