
import * as THREE from "../dependencies/three.module.min.js";
import eventBus from "../dependencies/event-bus.js";
import events from "../data/events.js";

import * as utils from "../utils/utils.js";
import * as T from "../data/types.js";
import consts from "../data/consts.js";

import { getKeplerianPosition } from "./kepler.js";
import { setDrawFunctions } from "./body-drawers.js";
import * as inspector from "../ui/inspector.js";
import { generateSphericalPlanetMap, generateGiantBandMap } from "./islands-gen.js";
import { getEyeballOcean } from "../generators/terrestrial/ocean.js";
import { getVegetationColor } from "../generators/terrestrial/terrestrial.js";
import CameraController from "./camera-controller.js";
import BloomPipeline from "./bloom.js";
import Skybox from "./skybox.js";
import SideView from "./side-view.js";

const VOLCANISM_START_TEMPERATURE = 850;
const VOLCANISM_FULL_TEMPERATURE = 1600;

class Renderer {
	constructor () {
		this.canvas = document.getElementById('simCanvas');
		this.hudCanvas = document.getElementById('hudCanvas');
		this.ctx = this.hudCanvas.getContext('2d');

		this.webgl = new THREE.WebGLRenderer({
			canvas: this.canvas,
			alpha: true,
			antialias: true,
			// Keep depth precision for distant bodies and their thin outer layers.
			logarithmicDepthBuffer: true,
			powerPreference: 'high-performance'
		});
		this.webgl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		this.webgl.setClearColor(0x000000, 0);
		this.webgl.autoClear = false;
		this.skybox = new Skybox();
		this.bloom = new BloomPipeline(this.webgl);

		this.scene = new THREE.Scene();
		this.gridGroup = new THREE.Group();
		this.orbitGroup = new THREE.Group();
		this.bodiesGroup = new THREE.Group();
		this.scene.add(this.gridGroup);
		this.scene.add(this.orbitGroup);
		this.scene.add(this.bodiesGroup);

		this.body3DMap = new WeakMap();
		this.screenWidth = document.documentElement.clientWidth || window.innerWidth;
		this.screenHeight = document.documentElement.clientHeight || window.innerHeight;
		this.cameraController = new CameraController(this.canvas);
		this.#init3DGrid();

		this.lastRealTime = 0;
		this.simTimeSeconds = 0;
		this.timeMultiplier = 86400;
		this.pause = consts.UI_SIM_PAUSE_VAL_DEF;

		this.currentSystem = null;
		window.apoapsis_system = null;
		this.bodyList = [];
		this.systemMaxRadius = 0;

		this.cameraPosition = { x: 0, y: 0, z: 0 };
		this.targetCameraPosition = { x: 0, y: 0, z: 0 };
		this.cameraDragOffset = { x: 0, y: 0, z: 0 };
		this.cameraPositionTransition = 0;

		this.systemBroadViewScale = 1;
		this.metersPerPixel = 1;
		this.targetMetersPerPixel = 1;

		this.cursorX = Infinity;
		this.cursorY = Infinity;

		this.isDragging = false;
		this.dragButton = 0;
		this.lastDragX = 0;
		this.lastDragY = 0;
		this.pointerDragDistance = 0;
		this.lastPointerWasTouch = false;

		this.trackedBody = null;
		this.hoverThreshold = 30;
		this.inspectorElement = document.getElementById('inspector');
		this.sideView = new SideView(document.getElementById('schematic-view'), (body) => this.focusOnBody(body));

		this.uiElements = Array.from(document.getElementsByClassName('ui'));
		this.idle = 0;
		this.idleMax = 1.0;
		this.settingsOpen = false;

		this.setting_camera3D = consts.UI_SIM_CAMERA_3D_VAL_DEF;
		this.setting_surfaceLock = consts.UI_SIM_SURFACE_LOCK_VAL_DEF;
		this.setting_enableLighting = consts.UI_SIM_ENABLE_LIGHTING_VAL_DEF;
		this.setting_applyHDR = consts.UI_SIM_APPLY_HDR_VAL_DEF;
		this.setting_enableBloom = consts.UI_SIM_ENABLE_BLOOM_VAL_DEF;
		this.setting_showMagnetospheres = consts.UI_SIM_SHOW_MAGNETOSPHERES_VAL_DEF;
		this.setting_showAtmospheres = consts.UI_SIM_SHOW_ATMOSPHERES_VAL_DEF;
		this.setting_showAuroras = consts.UI_SIM_SHOW_AURORAS_VAL_DEF;
		this.setting_showHabitableZone = consts.UI_SIM_SHOW_HABITABLE_ZONE_VAL_DEF;
		this.setting_showStarsCorona = consts.UI_SIM_SHOW_STARS_CORONA_VAL_DEF;
		this.setting_trueStarsRotation = consts.UI_SIM_TRUE_STARS_ROTATION_VAL_DEF;
		this.setting_showGrid = consts.UI_SIM_SHOW_GRID_VAL_DEF;
		this.setting_applyScaling = consts.UI_SIM_APPLY_SCALING_VAL_DEF;
		this.setting_showMarkers = consts.UI_SIM_SHOW_MARKERS_VAL_DEF;
		this.setting_keepUIVisibile = consts.UI_SIM_KEEP_UI_VISIBLE_VAL_DEF;
		this.setting_drawTrails = consts.UI_SIM_DRAW_TRAILS_VAL_DEF;

		window.addEventListener('resize', (e) => { this.resizeCanvas(e); });
		this.resizeCanvas();

		this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
		this.canvas.addEventListener('mousedown', (e) => { this.onMouseDown(e); });
		window.addEventListener('mousemove', (e) => { this.onMouseMove(e); });
		window.addEventListener('mouseup', (e) => { this.onMouseUp(e); });

		this.canvas.addEventListener('click', (e) => { this.handleClick(e); });
		this.canvas.addEventListener('dblclick', (e) => { this.handleDoubleClick(e); });
		this.canvas.addEventListener('wheel', (e) => { this.handleWheel(e); }, { passive: false });

		document.addEventListener('gesturestart', (e) => e.preventDefault());
		document.addEventListener('gesturechange', (e) => e.preventDefault());
		document.addEventListener('gestureend', (e) => e.preventDefault());

		this.touchStartDist = 0;
		this.touchPrevX = 0;
		this.touchPrevY = 0;
		this.canvas.addEventListener('touchstart', (e) => this.handleTouchStart(e), { passive: false });
		this.canvas.addEventListener('touchmove', (e) => this.handleTouchMove(e), { passive: false });
		this.canvas.addEventListener('touchend', (e) => this.handleTouchEnd(e));

		eventBus.on(events.UI.SettingToggle, (cb) => {
			this[cb.setting] = cb.value;
		});
		eventBus.on(events.UI.SettingsOverlayToggle, (cb) => { this.settingsOpen = cb.value; });
		eventBus.on(events.UI.SideViewToggle, (cb) => { this.setSideView(cb.value); });

		this.bodyListElement = document.getElementById('bodyList');
		this.bodyListElement.addEventListener('click', (e) => {
			const target = e.target.closest('[data-id]');
			if (!target) return;

			const bodyId = Number(target.dataset.id);
			const body = this.bodyList[bodyId];

			this.focusOnBody(body, true);
		});

		this.warpSlider = document.getElementById('warpSlider');
		this.warpSlider.min = consts.UI_SIM_TIME_WARP_LIM_MIN;
		this.warpSlider.max = consts.UI_SIM_TIME_WARP_LIM_MAX;
		this.warpSlider.step = consts.UI_SIM_TIME_WARP_STEP;
		this.warpSlider.value = consts.UI_SIM_TIME_WARP_VAL_DEF;
		this.warpDisplay = document.getElementById('warpDisplay');
		this.warpSlider.addEventListener('input', (e) => { this.updateWarpSpeed(e); });

		eventBus.on(events.Generator.Generation.Completed, (cb) => { this.generateSystem(cb.data); });

		this.updateWarpSpeed();
		requestAnimationFrame((timestamp) => this.loop(timestamp));
	}
	
	#init3DGrid() {
		const cellSize = 100;
		const halfCells = 25;
		const maxCoord = halfCells * cellSize;
		const pts = [];

		for (let i = -halfCells; i <= halfCells; i++) {
			const c = i * cellSize;
			pts.push(new THREE.Vector3(c, -maxCoord, 0), new THREE.Vector3(c, maxCoord, 0));
			pts.push(new THREE.Vector3(-maxCoord, c, 0), new THREE.Vector3(maxCoord, c, 0));
		}

		const geo = new THREE.BufferGeometry().setFromPoints(pts);
		const mat = new THREE.LineBasicMaterial({
			color: 0xffffff,
			transparent: true,
			opacity: 0.22,
			depthWrite: false
		});
		this.gridLines = new THREE.LineSegments(geo, mat);
		this.gridGroup.add(this.gridLines);
		this.gridGroup.visible = false;
	}

	getBody3D(body) {
		let b3d = this.body3DMap.get(body);
		if (!b3d) {
			const group = new THREE.Group();
			this.bodiesGroup.add(group);
			b3d = { group };
			this.body3DMap.set(body, b3d);
		}
		return b3d;
	}

	clearScene() {
		const disposeGroup = (group) => {
			while (group.children.length > 0) {
				const child = group.children[0];
				group.remove(child);
				if (child.children && child.children.length > 0) {
					disposeGroup(child);
				}
				if (child.userData.disposeGeometry) {
					child.geometry.dispose();
				}
				if (child.material) {
					if (child.material.uniforms?.uMap?.value) {
						child.material.uniforms.uMap.value.dispose();
					}
					if (child.material.uniforms?.uMaterialMap?.value) {
						child.material.uniforms.uMaterialMap.value.dispose();
					}
					child.material.uniforms?.uWaterIceMap?.value?.dispose();
					child.material.uniforms?.uVolcanicMap?.value?.dispose();
					child.material.dispose();
				}
			}
		};
		disposeGroup(this.orbitGroup);
		disposeGroup(this.bodiesGroup);
		this.body3DMap = new WeakMap();
	}

	// --- System Generation ---
	generateSystem(system) {
		this.clearScene();

		// System reset
		this.simTimeSeconds = 0;
		this.currentSystem = system;
		this.bodyList.length = 0;
		this.selectBody(null);
		this.cameraDragOffset = { x: 0, y: 0, z: 0 };
		window.apoapsis_system = this.currentSystem;

		// Recursive function that calculates the system's radius
		const scan = (body) => {
			let sma_max = 0;

			let pair_max = 0;
			if (body instanceof T.BinaryStar) {
				const sma_1 = scan(body.primary);
				const sma_2 = scan(body.secondary);
				pair_max = body.primary.sma.as(T.units.Dist.m) + Math.max(sma_1, sma_2);
			}

			let local_max = 0;
			for (const child in body.bodies) {
				let childSma = body.bodies[child].sma.as(T.units.Dist.m) + scan(body.bodies[child]);
				if (childSma > local_max) local_max = childSma;
			}

			sma_max = Math.max(pair_max, local_max);
			body.systemRadius = sma_max;
			return sma_max;
		};

		// Setting the system's total radius
		const minRadius = this.currentSystem.bodies[0].radius.as(T.units.Dist.m) * 10;
		this.systemMaxRadius = Math.max(minRadius, scan(this.currentSystem.bodies[0]));

		// Setting the scale
		const minScreenDimension = Math.min(this.screenWidth, this.screenHeight);
		this.systemBroadViewScale = (this.systemMaxRadius * 2 * 1.25) / minScreenDimension;
		this.targetMetersPerPixel = this.systemBroadViewScale;
		this.metersPerPixel = this.systemBroadViewScale;

		let bodyCount = 0;
		let bodyIdCount = 0;

		const initBodies = (body) => {
			const orbitNormal = utils.getOrbitNormal(body);
			body.rotationAxis = utils.calculateRotationAxis(
				body.axialTilt ?? 0,
				body.axialTiltAzimuth ?? 0,
				orbitNormal
			);

			Object.defineProperty(body, 'position', {
				value: {
					local: { x: 0, y: 0, z: 0 },
					absolute: { x: 0, y: 0, z: 0 },
					relative: { x: 0, y: 0, z: 0 },
					screen: { x: 0, y: 0, z: 0, visible: true, scaleFactor: 1.0 }
				},
				enumerable: false,
				writable: true,
				configurable: true
			});

			let surfaceMap = null;
			let volcanicActivity = 0;
			const eyeballOcean = getEyeballOcean(body);
			if (body instanceof T.Planet) {
				if (body.type === T.planetTypes.Terrestrial && (body.ocean === 'Dry' || body.ocean === 'Lava') && body.core?.composition?.rock > 0) {
					const temperature = body.temperature.as(T.units.Temp.K);
					volcanicActivity = utils.clamp((temperature - VOLCANISM_START_TEMPERATURE) / (VOLCANISM_FULL_TEMPERATURE - VOLCANISM_START_TEMPERATURE), 0, 1);
				}
				const planetMapSeed = body.genData?.seed || body.name;
				const vegColor = body.vegetationColor ?? getVegetationColor(body);
				let oceanType = body.ocean || 'Dry';
				if (eyeballOcean) oceanType = eyeballOcean.lavaClimate ? 'Dry' : `${eyeballOcean.liquidName} (frozen)`;
				surfaceMap = (body.type === T.planetTypes.Terrestrial)
					? generateSphericalPlanetMap(
						eyeballOcean?.iceColor ?? (body.oceanColor || '#00000000'),
						body.color,
						eyeballOcean?.terrainCover ?? Number(body.oceanCoverVisual || 0),
						oceanType,
						1.8,
						256,
						128,
						planetMapSeed,
						vegColor,
						system.settings?.seed,
						eyeballOcean?.waterIceCover,
						volcanicActivity > 0 || Boolean(eyeballOcean?.lavaClimate)
					)
					: generateGiantBandMap(body.color, body.type, 256, 128, planetMapSeed);
			}

			Object.defineProperty(body, 'sim', {
				value: {
					radius: body.radius.as(T.units.Dist.m),
					radius_atm: (body instanceof T.Planet)
						? Math.max(
							body.radius.as(T.units.Dist.m) + (body.atmosphere.scaleHeight.as(T.units.Dist.m) * 10),
							body.radius.as(T.units.Dist.m) + 1
						)
						: 0,
					lum_avg: 0,
					hover: false,
					cursorDist: Infinity,
					trail: [],
					isSystem: false,
					islandMap: surfaceMap,
					eyeballOcean,
					volcanicActivity
				},
				enumerable: false,
				writable: true,
				configurable: true
			});

			setDrawFunctions(body, this);

			const listItem = document.createElement('li');
				const bodyMark = document.createElement('span');
				bodyMark.classList.add('body', body instanceof T.Binary
					? 'binary'
					: body instanceof T.Star
						? 'star'
						: body.type !== T.planetTypes.Terrestrial
							? 'giant'
							: 'planet'
				);
				bodyMark.innerText = `${body.name}`;
			listItem.appendChild(bodyMark);

			// Recursive calls for a body's children + a sublist construction
			if ((body instanceof T.Binary) || (body.bodies.length > 0)) {
				const listHolder = document.createElement('ul');
				listItem.appendChild(listHolder);
				
				if (body instanceof T.Binary) {
					body.sim.radius = 500 * 1000;
					body.sim.isSystem = true;

					listHolder.appendChild(initBodies(body.primary));
					listHolder.appendChild(initBodies(body.secondary));
				}
				else {
					if (body.bodies.length > 0) {
						body.sim.isSystem = true;
					}
				}
				
				body.bodies.forEach(child => listHolder.appendChild(initBodies(child)));
			}

			bodyMark.dataset.id = String(bodyIdCount);
			body.sim.navMark = bodyMark;
			body.sim.profile = inspector.generateProfile(body);
			
			// ID incrementation
			if (!(body instanceof T.Binary)) bodyCount++;
			bodyIdCount++;

			this.bodyList.push(body);

			return listItem;
		}

		// Preparing bodies for rendering and constructing the navigation list
		this.bodyListElement.innerHTML = '';
		this.bodyListElement.appendChild(
			initBodies(this.currentSystem.bodies[0])
		);

		// System general info fill in
		document.getElementById('systemType').innerText = system.type;
		document.getElementById('systemTotalBodies').innerText = bodyCount;
		document.getElementById('systemMaxRadius').innerText = new T.Value(this.systemMaxRadius, T.units.Dist.m).as(T.units.Dist.AU).toFixed(1);

		const systemAgeFit = utils.getFittingValue(
			this.bodyList[0].age,
			T.units.Time.s,
			[T.units.Time.y, T.units.Time.My, T.units.Time.Gy],
			0.5
		);
		document.getElementById('systemAgeValue').innerText = systemAgeFit.value.toFixed(2);
		document.getElementById('systemAgeUnit').innerText = systemAgeFit.unit;
		this.sideView.setSystem(system);
	}

	resizeCanvas(e) {
		const width = document.documentElement.clientWidth || window.innerWidth;
		const height = document.documentElement.clientHeight || window.innerHeight;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);

		this.screenWidth = width;
		this.screenHeight = height;

		if (this.webgl) {
			this.webgl.setPixelRatio(dpr);
			this.webgl.setSize(width, height, true);
		}

		if (this.bloom) {
			this.bloom.setSize(width, height, dpr);
		}

		if (this.hudCanvas) {
			this.hudCanvas.width = Math.floor(width * dpr);
			this.hudCanvas.height = Math.floor(height * dpr);
			this.hudCanvas.style.width = `${width}px`;
			this.hudCanvas.style.height = `${height}px`;
			this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		}

		if (this.cameraController) {
			this.cameraController.setViewportSize(width, height);
		}
	}

	onMouseDown(e) {
		this.lastPointerWasTouch = false;
		if (e.button === 0 || e.button === 2) {
			this.isDragging = true;
			this.dragButton = e.button;
			this.lastDragX = e.clientX;
			this.lastDragY = e.clientY;
			this.pointerDragDistance = 0;
		}
		this.idle = 0;
	}

	onMouseMove(e) {
		this.cursorX = e.clientX;
		this.cursorY = e.clientY;
		this.idle = 0;

		if (!this.isDragging) return;

		const dx = e.clientX - this.lastDragX;
		const dy = e.clientY - this.lastDragY;
		this.lastDragX = e.clientX;
		this.lastDragY = e.clientY;
		this.pointerDragDistance += Math.hypot(dx, dy);

		// Dragging with either LMB (0) or RMB (2) rotates the 3D camera angle
		if (!this.setting_camera3D) {
			this.setting_camera3D = true;
			this.cameraController.set3DMode(true);
		}
		this.cameraController.rotate(dx, dy);
	}

	onMouseUp(e) {
		this.isDragging = false;
	}

	findBodyAtScreen(clientX, clientY) {
		let clickedBody = null;
		let closestDist = this.hoverThreshold;

		for (let body of this.bodyList) {
			const coords = body.position.screen;
			if (coords.visible === false) continue;

			const scaleFactor = coords.scaleFactor ?? 1.0;
			const visR = Math.max(body.sim.radius_vis, body.sim.radius_vis_scaled) * scaleFactor;
			const dist = Math.hypot(clientX - coords.x, clientY - coords.y) - visR;
			if (dist < closestDist) {
				closestDist = dist;
				clickedBody = body;
			}
		}

		return clickedBody;
	}

	enterStrategicMode() {
		this.cameraPositionTransition = 0;
		this.selectBody(null);
		this.cameraDragOffset = { x: 0, y: 0, z: 0 };

		this.setting_camera3D = false;
		this.cameraController.set3DMode(false);
		this.targetMetersPerPixel = this.systemBroadViewScale;
	}

	handleClick(e) {
		if (this.pointerDragDistance > 5) {
			this.pointerDragDistance = 0;
			return;
		}

		const clickedBody = this.findBodyAtScreen(e.clientX, e.clientY);

		if (clickedBody) {
			this.focusOnBody(clickedBody, false);
		}
		else if (this.lastPointerWasTouch) {
			// Tapping on empty space on touchscreen switches to strategic mode
			this.enterStrategicMode();
		}
	}

	handleDoubleClick(e) {
		if (e.button !== 0) return;

		const clickedBody = this.findBodyAtScreen(e.clientX, e.clientY);
		if (!clickedBody) {
			// Double LMB click on empty space switches to strategic mode
			this.enterStrategicMode();
		}
	}

	setSideView(active) {
		if (this.sideView.active === active) return;

		this.isDragging = false;
		this.pointerDragDistance = 0;
		this.lastPointerWasTouch = false;
		this.touchStartDist = 0;
		this.cursorX = Infinity;
		this.cursorY = Infinity;
		this.idle = 0;
		this.lastRealTime = 0;
		this.sideView.setActive(active);

		if (active) {
			this.uiElements.forEach(el => el.classList.remove('hidden'));
			this.sideView.setEffects(this.setting_showAtmospheres, this.setting_showStarsCorona);
			this.sideView.reveal(this.trackedBody);
		}
	}

	selectBody(body) {
		this.trackedBody?.sim.navMark.classList.remove('active');
		this.trackedBody = body;
		if (body) {
			body.sim.navMark.classList.add('active');
			this.inspectorElement.replaceChildren(body.sim.profile);
		} else {
			this.inspectorElement.replaceChildren();
		}
		this.sideView.select(body);
	}

	focusOnBody(body, fromNavTree = false) {
		if (!body) return;
		const sideViewActive = this.sideView.active;
		const isAlreadyFocused = (this.trackedBody === body);

		this.cameraPositionTransition = 0;
		this.cameraDragOffset = { x: 0, y: 0, z: 0 };
		this.setting_camera3D = true;
		this.cameraController.set3DMode(true);

		const minScreenDim = Math.max(1, Math.min(this.screenWidth, this.screenHeight));
		const radius = body instanceof T.Binary
			? body.primary.sma.as(T.units.Dist.m)
			: body.radius.as(T.units.Dist.m);

		if (isAlreadyFocused || fromNavTree || sideViewActive) {
			// Clicking on the already-focused body zooms in until its diameter (2 * radius)
			// occupies 1/3 of the smaller screen dimension: (2 * R) / mpp = minScreenDim / 3
			this.targetMetersPerPixel = (6 * radius) / minScreenDim;
		}
		else {
			this.targetMetersPerPixel = Math.max(this.targetMetersPerPixel, (12 * radius) / minScreenDim);
		}

		this.selectBody(body);
		if (sideViewActive) {
			this.updateAbsolutePositions();
			if (fromNavTree) this.sideView.reveal(body);
		}
	}

	/**
	 * 
	 * @param {InputEvent} e 
	 */
	updateWarpSpeed(e) {
		const timeUnits = Object.freeze({
			Hour: 3600,
			Day: 86400,
			Year: 31557600
		});
		
		const val = parseFloat(this.warpSlider.value);
		this.timeMultiplier = Math.pow(10, val);
		
		if (this.timeMultiplier < timeUnits.Hour)
			this.warpDisplay.innerText = `${Math.round(this.timeMultiplier)} sec/sec`;
		else if (this.timeMultiplier < timeUnits.Day)
			this.warpDisplay.innerText = `${(this.timeMultiplier / timeUnits.Hour).toFixed(1)} hours/sec`;
		else if (this.timeMultiplier < timeUnits.Year)
			this.warpDisplay.innerText = `${(this.timeMultiplier / timeUnits.Day).toFixed(1)} days/sec`;
		else
			this.warpDisplay.innerText = `${(this.timeMultiplier / timeUnits.Year).toFixed(1)} years/sec`;
	}

	handleWheel(e) {
		e.preventDefault();

		let delta = e.deltaY;
		if (e.deltaMode === 1) delta *= 16;
		else if (e.deltaMode === 2) delta *= this.canvas.clientHeight;
		delta = utils.clamp(delta, -100, 100);

		const nextZoom = this.targetMetersPerPixel * Math.exp(delta * 0.002);

		const maxZoomIn = 1;
		const maxZoomOut = this.systemBroadViewScale * 4;

		this.targetMetersPerPixel = utils.clamp(nextZoom, maxZoomIn, maxZoomOut);
	}

	getTouchDistance(e) {
		return Math.hypot(
			e.touches[0].clientX - e.touches[1].clientX,
			e.touches[0].clientY - e.touches[1].clientY
		);
	}

	handleTouchStart(e) {
		this.idle = 0;
		this.lastPointerWasTouch = true;
		if (e.touches.length === 1) {
			this.touchPrevX = e.touches[0].clientX;
			this.touchPrevY = e.touches[0].clientY;
			this.pointerDragDistance = 0;
		} else if (e.touches.length === 2) {
			e.preventDefault();
			this.touchStartDist = this.getTouchDistance(e);
		}
	}

	handleTouchMove(e) {
		this.idle = 0;
		if (e.touches.length === 1) {
			const x = e.touches[0].clientX;
			const y = e.touches[0].clientY;
			const dx = x - this.touchPrevX;
			const dy = y - this.touchPrevY;
			this.touchPrevX = x;
			this.touchPrevY = y;
			this.pointerDragDistance += Math.hypot(dx, dy);

			if (!this.setting_camera3D) {
				this.setting_camera3D = true;
				this.cameraController.set3DMode(true);
			}
			this.cameraController.rotate(dx, dy);
		} else if (e.touches.length === 2) {
			e.preventDefault();
			if (this.touchStartDist > 0) {
				const currentDist = this.getTouchDistance(e);
				const distDiff = this.touchStartDist - currentDist;

				if (Math.abs(distDiff) > 3) {
					this.handleWheel({
						preventDefault: () => {},
						deltaY: distDiff * 1.0
					});
					this.touchStartDist = currentDist;
				}
			}
		}
	}

	handleTouchEnd(e) {
		if (e.touches.length < 2) {
			this.touchStartDist = 0;
		}
	}
	
	updateAbsolutePositions() {
		const update = (body, parentCoords) => {
			if (body.parentBody === null)
				body.position.local = { x: 0, y: 0, z: 0 };
			else
				body.position.local = getKeplerianPosition(body.orbit, this.simTimeSeconds, body.parentBody);

			body.position.absolute = {
				x: parentCoords.x + body.position.local.x,
				y: parentCoords.y + body.position.local.y,
				z: parentCoords.z + body.position.local.z
			}

			if (body instanceof T.Binary) {
				update(body.primary, body.position.absolute);
				update(body.secondary, body.position.absolute);
			}
			body.bodies.forEach(child => update(child, body.position.absolute));
		};

		if (this.currentSystem !== null)
			update(this.currentSystem.bodies[0], { x: 0, y: 0, z: 0});
	}

	updateRelativePositions() {
		const invScale = 1 / this.metersPerPixel;
		const update = (body) => {
			body.position.relative = {
				x: body.position.absolute.x - this.cameraPosition.x,
				y: body.position.absolute.y - this.cameraPosition.y,
				z: body.position.absolute.z - this.cameraPosition.z
			};

			body.position.screen = this.cameraController.projectToScreen(
				body.position.relative.x * invScale,
				body.position.relative.y * invScale,
				body.position.relative.z * invScale
			);

			if (body instanceof T.Binary) {
				update(body.primary);
				update(body.secondary);
			}
			body.bodies.forEach(child => update(child));
		};

		if (this.currentSystem !== null)
			update(this.currentSystem.bodies[0]);
	}

	updateCamera(dT, simDt = 0) {
		this.metersPerPixel += (this.targetMetersPerPixel - this.metersPerPixel) * Math.sqrt(dT);

		if (this.trackedBody) {
			this.targetCameraPosition.x = this.trackedBody.position.absolute.x + this.cameraDragOffset.x;
			this.targetCameraPosition.y = this.trackedBody.position.absolute.y + this.cameraDragOffset.y;
			this.targetCameraPosition.z = this.trackedBody.position.absolute.z + this.cameraDragOffset.z;

			if (this.setting_surfaceLock && !this.pause && simDt !== 0) {
				if (this.trackedBody instanceof T.Binary) {
					const n = this.trackedBody.primary?.orbit?.n ?? 0;
					if (Number.isFinite(n) && n !== 0) {
						this.cameraController.addAzimuthImmediate(simDt * n);
					}
				} else if (this.trackedBody.rotationPeriod) {
					const rotPeriod = this.trackedBody.rotationPeriod.as(T.units.Time.s);
					if (Number.isFinite(rotPeriod) && rotPeriod !== 0) {
						const dAzimuth = simDt * (2 * Math.PI / rotPeriod);
						this.cameraController.addAzimuthImmediate(dAzimuth);
					}
				}
			}
		}
		else {
			this.targetCameraPosition.x = this.cameraDragOffset.x;
			this.targetCameraPosition.y = this.cameraDragOffset.y;
			this.targetCameraPosition.z = this.cameraDragOffset.z;
		}

		this.cameraPositionTransition = this.cameraPositionTransition + Math.sqrt(1 - this.cameraPositionTransition) * dT;
		if (this.cameraPositionTransition > 0.99999) this.cameraPositionTransition = 1;

		this.cameraPosition.x += (this.targetCameraPosition.x - this.cameraPosition.x) * this.cameraPositionTransition;
		this.cameraPosition.y += (this.targetCameraPosition.y - this.cameraPosition.y) * this.cameraPositionTransition;
		this.cameraPosition.z += (this.targetCameraPosition.z - this.cameraPosition.z) * this.cameraPositionTransition;

		this.cameraController.update();
	}

	drawGrid() {
		if (!this.setting_showGrid || this.idle === this.idleMax) {
			this.gridGroup.visible = false;
			return;
		}

		const cellSize = 100;
		const cam_x = (-this.cameraPosition.x / this.metersPerPixel) % cellSize;
		const cam_y = (-this.cameraPosition.y / this.metersPerPixel) % cellSize;

		this.gridGroup.visible = true;
		this.gridGroup.position.set(cam_x, cam_y, 0);
	}

	updateCellScaleHint() {
		const fittingCellScale = utils.getFittingValue(
			new T.Value(this.metersPerPixel, T.units.Dist.m),
			T.units.Dist.m,
			[
				T.units.Dist.m, 
				T.units.Dist.km, 
				T.units.Dist.AU, 
				T.units.Dist.ly
			],
			(1/100) * 0.1
		);

		const cellValue = document.getElementById('cellValue');
		cellValue.innerText = (fittingCellScale.value * 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

		const cellUnit = document.getElementById('cellUnit');
		cellUnit.innerText = fittingCellScale.unit;
	}

	loop(timestamp) {
		// Schedule first so a single drawing error cannot kill the animation loop.
		requestAnimationFrame((t) => this.loop(t));

		if (!this.lastRealTime) this.lastRealTime = timestamp;
		const realDt = Math.min((timestamp - this.lastRealTime) / 1000, 0.1);
		this.lastRealTime = timestamp;

		if (this.sideView.active) {
			if (this.trackedBody) this.updateCamera(realDt);
			return;
		}

		const simDt = realDt * this.timeMultiplier;
		this.simTimeSeconds += simDt * (!this.pause);

		this.idle = this.setting_keepUIVisibile || this.settingsOpen ? 0 : Math.min(this.idleMax, this.idle + realDt);
		if (this.idle === this.idleMax)
			this.uiElements.forEach(el => { el.classList.add('hidden'); });
		else
			this.uiElements.forEach(el => { el.classList.remove('hidden'); });

		this.ctx.clearRect(0, 0, this.screenWidth, this.screenHeight);
		
		this.updateAbsolutePositions();
		this.updateCamera(realDt, simDt * (!this.pause));
		this.updateRelativePositions();
		
		this.drawGrid();
		this.updateCellScaleHint();

		let closestDist = this.hoverThreshold;
		let hoveredBody = null;

		for (let body of this.bodyList) {
			body.sim.hover = false;
			const coords = body.position.screen;
			if (coords.visible === false) continue;

			const scaleFactor = coords.scaleFactor ?? 1.0;
			const dist = Math.hypot(this.cursorX - coords.x, this.cursorY - coords.y) - body.sim.radius_vis * scaleFactor;
			body.sim.cursorDist = dist;
			if (dist < closestDist) {
				closestDist = dist;
				hoveredBody = body;
			}
		}

		if (hoveredBody !== null) hoveredBody.sim.hover = true;

		if (this.currentSystem !== null) {
			this.bodyList.forEach(body => { body.updateVisualState(); });
			this.bodyList.forEach(body => { body.drawOverlays(); });
			this.bodyList.forEach(body => { body.drawBody(); });
		}

		this.webgl.setRenderTarget(null);
		this.webgl.clear(true, true, false);
		// Keep a perspective view of the sky even in the orthographic system overview.
		this.skybox.render(this.webgl, this.cameraController.perspectiveCamera, timestamp);
		if (this.setting_enableBloom && this.bloom) {
			this.bloom.render(this.scene, this.cameraController.activeCamera);
		} else {
			this.webgl.render(this.scene, this.cameraController.activeCamera);
		}
	}
}

const renderer = new Renderer();
window.apoapsis_renderer = renderer;
