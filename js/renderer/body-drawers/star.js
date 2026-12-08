
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";

const _zAxis = new THREE.Vector3(0, 0, 1);
const _qTilt = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const _qCorona = new THREE.Quaternion();
const _cameraNormal = new THREE.Vector3();
const _coronaNormal = new THREE.Vector3();

let sharedStarSphereGeo = null;
let sharedCoronaPlaneGeo = null;

function getStarSphereGeo() {
	if (!sharedStarSphereGeo) {
		sharedStarSphereGeo = new THREE.SphereGeometry(1, 48, 32);
		// Align poles with +Z/-Z so local Z spin rotates equator in XY plane
		sharedStarSphereGeo.rotateX(Math.PI / 2);
	}
	return sharedStarSphereGeo;
}

function getCoronaPlaneGeo() {
	if (!sharedCoronaPlaneGeo) {
		sharedCoronaPlaneGeo = new THREE.PlaneGeometry(2, 2);
	}
	return sharedCoronaPlaneGeo;
}

const STAR_CORE_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>

	varying vec3 vLocalPos;
	varying vec3 vViewNormal;
	varying vec3 vViewDir;

	void main() {
		vLocalPos = normalize(position);
		vViewNormal = normalMatrix * normal;
		vec4 viewPos = modelViewMatrix * vec4(position, 1.0);
		vViewDir = isOrthographic ? vec3(0.0, 0.0, 1.0) : -viewPos.xyz;
		gl_Position = projectionMatrix * viewPos;
		#include <logdepthbuf_vertex>
	}
`;

const STAR_CORE_NOISE_GLSL = `
	float hash31(vec3 p) {
		p = fract(p * vec3(0.1031, 0.1030, 0.0973));
		p += dot(p, p.yxz + 33.33);
		return fract((p.x + p.y) * p.z);
	}

	vec3 hash33(vec3 p) {
		p = vec3(
			dot(p, vec3(127.1, 311.7, 74.7)),
			dot(p, vec3(269.5, 183.3, 246.1)),
			dot(p, vec3(113.5, 271.9, 124.6))
		);
		return fract(sin(p) * 43758.5453123);
	}

	float valueNoise3D(vec3 p) {
		vec3 i = floor(p);
		vec3 f = fract(p);
		vec3 u = f * f * (3.0 - 2.0 * f);

		float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
		float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
		float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
		float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
		float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
		float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
		float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
		float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

		float nx00 = mix(n000, n100, u.x);
		float nx10 = mix(n010, n110, u.x);
		float nx01 = mix(n001, n101, u.x);
		float nx11 = mix(n011, n111, u.x);

		float nxy0 = mix(nx00, nx10, u.y);
		float nxy1 = mix(nx01, nx11, u.y);

		return mix(nxy0, nxy1, u.z);
	}

	vec2 cellular3D(vec3 p, float jitterPhase) {
		vec3 i = floor(p);
		vec3 f = fract(p);
		float f1 = 8.0;
		float f2 = 8.0;

		for (int z = -1; z <= 1; z++) {
			for (int y = -1; y <= 1; y++) {
				for (int x = -1; x <= 1; x++) {
					vec3 neighbor = vec3(float(x), float(y), float(z));
					vec3 rnd = hash33(i + neighbor);
					vec3 animOffset = 0.5 + 0.42 * sin(jitterPhase + 6.2831853 * rnd);
					vec3 diff = neighbor + animOffset - f;
					float d2 = dot(diff, diff);
					if (d2 < f1) {
						f2 = f1;
						f1 = d2;
					} else if (d2 < f2) {
						f2 = d2;
					}
				}
			}
		}
		return sqrt(vec2(f1, f2));
	}

	float fbm3D(vec3 p) {
		float val = 0.0;
		float amp = 0.52;
		mat3 rot = mat3(
			 0.80,  0.48, -0.36,
			-0.48,  0.87,  0.14,
			 0.36,  0.06,  0.93
		);
		for (int i = 0; i < 4; i++) {
			val += amp * valueNoise3D(p);
			p = rot * p * 2.05 + vec3(11.3, 7.7, 17.9);
			amp *= 0.5;
		}
		return val;
	}
`;

const STAR_CORE_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>

	uniform vec3 uColor;
	uniform float uTime;
	uniform float uSeed;
	uniform float uGranuleScale;
	uniform float uActivity;

	varying vec3 vLocalPos;
	varying vec3 vViewNormal;
	varying vec3 vViewDir;

	${STAR_CORE_NOISE_GLSL}

	void main() {
		#include <logdepthbuf_fragment>
		vec3 lp = normalize(vLocalPos);
		float centerFactor = clamp(dot(normalize(vViewNormal), normalize(vViewDir)), 0.0, 1.0);
		vec3 seedVec = vec3(uSeed * 13.7, uSeed * 29.3, uSeed * 19.1);

		// --- 1. Fine Granular Surface Texture (Supergranulation + Convective Granules) ---
		float boilTime = uTime * 0.85;
		vec3 warp = vec3(
			valueNoise3D(lp * 7.0 + seedVec + vec3(0.0, 0.0, boilTime * 0.25)),
			valueNoise3D(lp * 7.0 + seedVec + vec3(17.1, 9.2, -boilTime * 0.25)),
			valueNoise3D(lp * 7.0 + seedVec + vec3(8.4, 23.6, boilTime * 0.20))
		) - 0.5;

		vec3 granCoord = (lp + warp * 0.03) * uGranuleScale + seedVec;
		vec2 cellFine = cellular3D(granCoord, boilTime * 1.2);
		float cellCenter = 1.0 - smoothstep(0.0, 0.75, cellFine.x);
		float cellEdge = smoothstep(0.02, 0.22, cellFine.y - cellFine.x);
		float fineGranules = cellCenter * 0.58 + cellEdge * 0.42;

		float superGran = fbm3D(lp * (uGranuleScale * 0.45) + seedVec * 0.7 + vec3(boilTime * 0.10));
		float granulation = clamp(mix(superGran, fineGranules, 0.75), 0.0, 1.0);

		// --- 2. Compact & Sparse Active Regions: Starspots (Umbra / Penumbra) & Faculae ---
		float absLat = abs(lp.z);
		float beltMask = smoothstep(0.86, 0.52, absLat) * (0.55 + 0.45 * smoothstep(0.04, 0.22, absLat));

		float spotTime = uTime * 0.06;
		vec3 spotWarp = warp * 0.14 + vec3(spotTime, -spotTime * 0.7, spotTime * 0.5);
		vec3 spotPos = lp * 8.2 + spotWarp + seedVec * 1.3;

		float magField = fbm3D(spotPos);
		float spotDetail = fbm3D(lp * 32.0 + warp * 0.35 + seedVec * 2.1);
		float spotSignal = (magField + (spotDetail - 0.5) * 0.12) * beltMask;

		// Higher thresholds for rarer and smaller starspots
		float spotThreshold = mix(0.77, 0.65, uActivity);
		float penumbra = smoothstep(spotThreshold, spotThreshold + 0.045, spotSignal);
		float umbra = smoothstep(spotThreshold + 0.045, spotThreshold + 0.09, spotSignal);

		float poreField = valueNoise3D(lp * 20.0 + spotWarp * 1.2 + seedVec * 2.7) * beltMask;
		float poreThreshold = mix(0.89, 0.82, uActivity);
		float pores = smoothstep(poreThreshold, poreThreshold + 0.04, poreField) * 0.55;
		penumbra = max(penumbra, pores);

		// Compact bright faculae surrounding spots and in small magnetic knots
		float plageRing = smoothstep(spotThreshold - 0.06, spotThreshold - 0.005, spotSignal) * (1.0 - penumbra);
		float faculaeNoise = smoothstep(0.68, 0.85, fbm3D(lp * 14.0 - spotWarp + seedVec * 1.9));
		float brightSpots = clamp(
			plageRing * (0.70 + 0.50 * spotDetail) +
			faculaeNoise * beltMask * (0.25 + 0.35 * uActivity) * (1.0 - penumbra),
			0.0, 1.0
		);

		// --- 3. True-to-Emission Photosphere Color Composition (Preserving uColor Hue) ---
		vec3 limbColor = uColor * 0.78;
		vec3 midColor = uColor;
		vec3 hotCoreColor = mix(uColor, min(vec3(1.0), uColor * 1.22 + vec3(0.10)), 0.48);

		vec3 baseCol = mix(limbColor, midColor, smoothstep(0.0, 0.58, centerFactor));
		baseCol = mix(baseCol, hotCoreColor, smoothstep(0.48, 1.0, centerFactor));

		// Granulation preserves the exact stellar color hue
		float granVisibility = smoothstep(0.04, 0.35, centerFactor);
		vec3 laneCol = baseCol * 0.84;
		vec3 cellTopCol = min(vec3(1.0), mix(baseCol * 1.12, vec3(1.0), 0.12));
		vec3 col = mix(baseCol, mix(laneCol, cellTopCol, granulation), 0.34 * granVisibility);

		// Bright faculae / light spots (slightly brighter towards the limb, matching emission hue)
		float limbFaculaeBoost = mix(1.30, 0.65, pow(centerFactor, 0.75));
		vec3 faculaeCol = min(vec3(1.0), mix(baseCol * 1.20, vec3(1.0), 0.28));
		col = mix(col, faculaeCol, clamp(brightSpots * limbFaculaeBoost * 0.65, 0.0, 0.85));

		// Lighter dark starspots preserving the star's color hue (no artificial brown/yellow shift)
		vec3 penumbraCol = baseCol * (0.73 + 0.08 * spotDetail);
		vec3 umbraCol = baseCol * 0.52;
		col = mix(col, penumbraCol, penumbra * 0.76);
		col = mix(col, umbraCol, umbra * 0.84);

		gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
	}
`;

const CORONA_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>

	varying vec2 vPos;
	void main() {
		vPos = position.xy; // [-1, 1]
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
		#include <logdepthbuf_vertex>
	}
`;

const CORONA_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>

	uniform vec3 uColor;
	uniform float uRotation;
	uniform float uTime;
	uniform float uSeed;
	uniform float uActivity;
	uniform bool uShowCorona;
	uniform float uGlowRatio;
	uniform float uCoreRatio;

	varying vec2 vPos;

	const float PI = 3.141592653589793;
	const float TAU = 6.283185307179586;

	float hash11(float p) {
		p = fract(p * 0.1031);
		p *= p + 33.33;
		p *= p + p;
		return fract(p);
	}

	float hash21(vec2 p) {
		vec3 p3 = fract(vec3(p.xyx) * 0.1031);
		p3 += dot(p3, p3.yzx + 33.33);
		return fract((p3.x + p3.y) * p3.z);
	}

	float noise2D(vec2 p) {
		vec2 i = floor(p);
		vec2 f = fract(p);
		vec2 u = f * f * (3.0 - 2.0 * f);
		float a = hash21(i);
		float b = hash21(i + vec2(1.0, 0.0));
		float c = hash21(i + vec2(0.0, 1.0));
		float d = hash21(i + vec2(1.0, 1.0));
		return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
	}

	float wrapAngle(float a) {
		return mod(a + PI, TAU) - PI;
	}

	void main() {
		#include <logdepthbuf_fragment>
		float r = length(vPos);
		if (r > 1.0) discard;

		// Photosphere inner glow (within uGlowRatio of total corona radius)
		float glowR = r / max(0.001, uGlowRatio);
		float glowAlpha = 0.0;
		if (glowR <= 1.0) {
			if (glowR < 0.3) glowAlpha = mix(0.85, 0.4, glowR / 0.3);
			else if (glowR < 0.7) glowAlpha = mix(0.4, 0.1, (glowR - 0.3) / 0.4);
			else glowAlpha = mix(0.1, 0.0, (glowR - 0.7) / 0.3);
		}

		float angle = atan(vPos.y, vPos.x) - uRotation;

		// --- 12 Pulsating Corona Rays ---
		float rayAlpha = 0.0;
		if (uShowCorona) {
			for (int i = 0; i < 12; i++) {
				float fi = float(i);
				float rayAngle = (fi / 12.0) * TAU;
				float dAngle = abs(wrapAngle(angle - rayAngle));
				if (dAngle < 0.16) {
					float angMask = smoothstep(0.16, 0.0, dAngle);
					float pulse = sin(uTime * 1.4 + fi * 1.5) * 0.2 + cos(uTime * 2.1 - fi) * 0.15;
					float maxRayLen = clamp(0.74 * (1.0 + pulse), 0.2, 1.0);
					if (r < maxRayLen) {
						float t = r / maxRayLen;
						float rA = (t < 0.4)
							? mix(0.32, 0.10, t / 0.4)
							: mix(0.10, 0.0, (t - 0.4) / 0.6);
						rayAlpha += rA * angMask;
					}
				}
			}
		}

		// --- Animated Coronal Loops & Prominences at the Stellar Limb ---
		float prominenceAlpha = 0.0;
		float loopCoreBoost = 0.0;
		float rCore = max(0.02, uCoreRatio);

		if (r >= rCore * 0.90 && r <= rCore * 2.45) {
			float hNorm = (r - rCore) / rCore;
			float limbClip = smoothstep(-0.06, 0.015, hNorm);

			// A. 8 Magnetic Coronal Loop Arches with continuous, jump-free lifecycle
			for (int i = 0; i < 8; i++) {
				float fi = float(i);
				float slotSeed = uSeed * 17.3 + fi * 13.37;

				// Smooth, continuous oscillation of loop visibility & height (no floor/fract jumps)
				float cycleFreq = 0.32 + 0.14 * hash11(slotSeed + 1.1);
				float cyclePhase = uTime * cycleFreq + hash11(slotSeed + 2.3) * TAU;
				float wave = 0.5 + 0.5 * sin(cyclePhase);
				float lifeEnv = smoothstep(0.18, 0.88, wave);

				if (lifeEnv > 0.001) {
					// Smoothly anchored angle with gentle magnetic drift
					float drift = 0.07 * sin(uTime * 0.12 + fi * 1.9 + uSeed);
					float baseAngle = (fi / 8.0) * TAU + (hash11(slotSeed) - 0.5) * 0.55 + drift;
					float dA = wrapAngle(angle - baseAngle);

					float halfSpan = mix(0.11, 0.24, hash11(slotSeed + 3.7));
					if (abs(dA) < halfSpan * 1.35) {
						float growth = 0.50 + 0.50 * lifeEnv;
						float maxArchH = mix(0.15, 0.48, hash11(slotSeed + 5.1)) * (0.75 + 0.45 * uActivity) * growth;

						float skew = (hash11(slotSeed + 6.4) - 0.5) * 0.32;
						float uA = clamp((dA / halfSpan) + skew * max(0.0, hNorm), -1.3, 1.3);
						float archCurve = max(0.0, 1.0 - uA * uA);

						float archH1 = maxArchH * pow(archCurve, 0.82);
						float archH2 = maxArchH * 0.72 * pow(max(0.0, 1.0 - (uA * 1.12) * (uA * 1.12)), 0.85);

						float tubeWidth1 = mix(0.020, 0.038, archCurve);
						float tubeWidth2 = tubeWidth1 * 0.85;

						float strand1 = exp(-pow((hNorm - archH1) / tubeWidth1, 2.0));
						float strand2 = exp(-pow((hNorm - archH2) / tubeWidth2, 2.0)) * 0.65;

						float flowDir = (hash11(slotSeed + 8.9) > 0.5) ? 1.0 : -1.0;
						float plasmaFlow1 = 0.64 + 0.36 * sin(uA * 7.5 - uTime * 2.6 * flowDir + fi * 2.1);
						float plasmaFlow2 = 0.62 + 0.38 * sin(uA * 11.0 + uTime * 2.0 * flowDir);

						float footMask = smoothstep(-0.04, 0.02, hNorm);
						float archVal = (strand1 * plasmaFlow1 + strand2 * plasmaFlow2) * lifeEnv * footMask;

						prominenceAlpha += archVal * 0.62;
						loopCoreBoost += strand1 * plasmaFlow1 * lifeEnv * footMask * 0.45;
					}
				}
			}

			// B. Seamless Chromospheric Spicules & Eruptive Flame Plumes (sampled on unit circle to avoid atan seam)
			if (hNorm >= -0.04 && hNorm < 0.85) {
				float spiculeEnv = smoothstep(-0.04, 0.01, hNorm) * exp(-max(0.0, hNorm) * 4.5);
				float swirlAngle = angle + sin(angle * 3.0 + uTime * 0.45 + uSeed) * hNorm * 0.40;
				vec2 circleDir = vec2(cos(swirlAngle), sin(swirlAngle));
				vec2 plumeCoord = circleDir * 4.8 + vec2(hNorm * 3.8 - uTime * 0.65, uSeed * 11.0 + hNorm * 2.1);
				float nPlume = noise2D(plumeCoord) * 0.65 + noise2D(plumeCoord * 2.2 + vec2(3.7, -uTime * 0.45)) * 0.35;
				float plumeMask = smoothstep(0.53, 0.86, nPlume);
				float plumeIntensity = plumeMask * spiculeEnv * (0.45 + 0.40 * uActivity);

				prominenceAlpha += plumeIntensity * 0.55;
				loopCoreBoost += plumeIntensity * 0.25;
			}

			prominenceAlpha *= limbClip;
			loopCoreBoost *= limbClip;
		}

		float totalAlpha = clamp(glowAlpha + rayAlpha + prominenceAlpha, 0.0, 1.0);
		vec3 hotLoopColor = min(vec3(1.0), mix(uColor * 1.25, vec3(1.0), 0.35));
		vec3 finalColor = mix(uColor, hotLoopColor, clamp(loopCoreBoost, 0.0, 0.85));
		gl_FragColor = vec4(finalColor, totalAlpha);
	}
`;

/**
 * Updates or creates the 3D star sphere and billboard corona.
 * @param {number} simTime
 */
export default function drawStar(simTime = 0) {
	if (!(this instanceof T.Star))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	if (!b3d.starMesh) {
		const color = utils.parseColor(this.color);
		const colorVec = new THREE.Vector3(color.r / 255, color.g / 255, color.b / 255);

		const rawSeed =
			(this.mass?.value || 1) * 17.31 +
			(this.radius?.value || 1) * 29.17 +
			(this.temperature?.value || 5778) * 0.013 +
			(this.luminosity || 1) * 7.19;
		const seed = Math.abs(Math.sin(rawSeed) * 43758.5453) % 100.0;

		const tempK = this.temperature?.as(T.units.Temp.K) ?? 5778;
		// Fine granulation scale across stellar types
		const granuleScale = utils.clamp(34.0 + (tempK - 3000) * (30.0 / 12000), 32.0, 64.0);
		const tempActivity = 1.0 - utils.clamp((tempK - 3200) / 9500, 0.0, 0.85);
		const rotDays = Math.max(0.1, this.rotationPeriod?.as(T.units.Time.d) ?? 25);
		const rotActivity = utils.clamp(15.0 / (rotDays + 8.0), 0.15, 1.0);
		const activity = utils.clamp(tempActivity * 0.65 + rotActivity * 0.35, 0.15, 1.0);

		const coreMat = new THREE.ShaderMaterial({
			vertexShader: STAR_CORE_VERTEX_SHADER,
			fragmentShader: STAR_CORE_FRAGMENT_SHADER,
			uniforms: {
				uColor: { value: colorVec },
				uTime: { value: 0 },
				uSeed: { value: seed },
				uGranuleScale: { value: granuleScale },
				uActivity: { value: activity }
			}
		});
		const coreMesh = new THREE.Mesh(getStarSphereGeo(), coreMat);
		coreMesh.renderOrder = 1;

		const coronaMat = new THREE.ShaderMaterial({
			vertexShader: CORONA_VERTEX_SHADER,
			fragmentShader: CORONA_FRAGMENT_SHADER,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.AdditiveBlending,
			uniforms: {
				uColor: { value: colorVec },
				uRotation: { value: 0 },
				uTime: { value: 0 },
				uSeed: { value: seed },
				uActivity: { value: activity },
				uShowCorona: { value: Boolean(rend.setting_showStarsCorona) },
				uGlowRatio: { value: 2.2 / 3.5 },
				uCoreRatio: { value: 1.0 / (3.5 * 1.35) }
			}
		});
		const coronaMesh = new THREE.Mesh(getCoronaPlaneGeo(), coronaMat);
		coronaMesh.renderOrder = 4;

		b3d.starMesh = coreMesh;
		b3d.starMat = coreMat;
		b3d.coronaMesh = coronaMesh;
		b3d.coronaMat = coronaMat;

		b3d.group.add(coreMesh);
		b3d.group.add(coronaMesh);
	}

	const coreRadius = Math.max(0.2, this.sim.radius_vis, this.sim.radius_vis_scaled / 2);
	const coronaScale = 1 + Math.log10(this.luminosity + 1);
	const coronaRadius = coreRadius * 3.5 * coronaScale * 1.35;

	b3d.starMesh.scale.setScalar(coreRadius);
	b3d.coronaMesh.scale.setScalar(coronaRadius);

	const camera = rend.cameraController.activeCamera;
	b3d.coronaMesh.quaternion.copy(camera.quaternion);
	let limbRadius = coreRadius;
	if (camera.isPerspectiveCamera) {
		// Face the observer along this star's sightline so the corona lies behind its visible surface.
		_cameraNormal.copy(_zAxis).applyQuaternion(camera.quaternion);
		_coronaNormal.subVectors(camera.position, b3d.group.position);
		const distanceSq = _coronaNormal.lengthSq();
		const radiusSq = coreRadius * coreRadius;
		if (_cameraNormal.dot(_coronaNormal) > 0 && distanceSq > radiusSq) {
			_coronaNormal.normalize();
			_qCorona.setFromUnitVectors(_cameraNormal, _coronaNormal);
			b3d.coronaMesh.quaternion.premultiply(_qCorona);
			// Tangent rays reach the billboard beyond the sphere's physical radius.
			limbRadius /= Math.sqrt(1 - radiusSq / distanceSq);
		}
	}

	const rotPeriodSec = Math.max(1, this.rotationPeriod.as(T.units.Time.s));
	const trueRotationSpeed = -(2 * Math.PI / rotPeriodSec);
	// Fixed reference period (25 days in simulation time) when realistic rotation speed is toggled off
	const fallbackRotationSpeed = -(2 * Math.PI / (25 * 86400));
	const rotation = simTime * (rend.setting_trueStarsRotation ? trueRotationSpeed : fallbackRotationSpeed);

	// Simulation-driven animation timer (wrapped to preserve float32 precision over long simulations)
	const animTime = (-rotation * 3.0) % 100000.0;

	const spinAngle = -(rotation % (Math.PI * 2));
	getBodyTiltQuaternion(this, _qTilt);
	_qSpin.setFromAxisAngle(_zAxis, spinAngle);
	b3d.starMesh.quaternion.multiplyQuaternions(_qTilt, _qSpin);

	b3d.starMat.uniforms.uTime.value = animTime;

	b3d.coronaMat.uniforms.uRotation.value = rotation % (Math.PI * 2);
	b3d.coronaMat.uniforms.uTime.value = animTime;
	b3d.coronaMat.uniforms.uShowCorona.value = Boolean(rend.setting_showStarsCorona);
	b3d.coronaMat.uniforms.uCoreRatio.value = limbRadius / Math.max(1e-4, coronaRadius);
}
