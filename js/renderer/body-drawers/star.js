
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";

const _zAxis = new THREE.Vector3(0, 0, 1);
const _qTilt = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();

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
	varying vec3 vLocalPos;
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;

	void main() {
		vLocalPos = normalize(position);
		vWorldNormal = normalize(mat3(modelMatrix) * normal);
		vec4 worldPos = modelMatrix * vec4(position, 1.0);
		vViewDir = normalize(cameraPosition - worldPos.xyz);
		gl_Position = projectionMatrix * viewMatrix * worldPos;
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
	uniform vec3 uColor;
	uniform float uTime;
	uniform float uSeed;
	uniform float uGranuleScale;
	uniform float uActivity;

	varying vec3 vLocalPos;
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;

	${STAR_CORE_NOISE_GLSL}

	void main() {
		vec3 lp = normalize(vLocalPos);
		float centerFactor = clamp(dot(normalize(vWorldNormal), normalize(vViewDir)), 0.0, 1.0);
		vec3 seedVec = vec3(uSeed * 13.7, uSeed * 29.3, uSeed * 19.1);

		// --- 1. Granular Surface Texture (Supergranulation + Convective Granules) ---
		float boilTime = uTime * 0.45;
		vec3 warp = vec3(
			valueNoise3D(lp * 3.5 + seedVec + vec3(0.0, 0.0, boilTime * 0.3)),
			valueNoise3D(lp * 3.5 + seedVec + vec3(17.1, 9.2, -boilTime * 0.3)),
			valueNoise3D(lp * 3.5 + seedVec + vec3(8.4, 23.6, boilTime * 0.25))
		) - 0.5;

		vec3 granCoord = (lp + warp * 0.08) * uGranuleScale + seedVec;
		vec2 cellFine = cellular3D(granCoord, boilTime * 1.35);
		float cellCenter = 1.0 - smoothstep(0.0, 0.78, cellFine.x);
		float cellEdge = smoothstep(0.02, 0.24, cellFine.y - cellFine.x);
		float fineGranules = cellCenter * 0.55 + cellEdge * 0.45;

		float superGran = fbm3D(lp * (uGranuleScale * 0.38) + seedVec * 0.7 + vec3(boilTime * 0.12));
		float granulation = clamp(mix(superGran, fineGranules, 0.65), 0.0, 1.0);

		// --- 2. Active Regions: Dark Starspots (Umbra / Penumbra) & Bright Faculae ---
		float absLat = abs(lp.z);
		float beltMask = smoothstep(0.92, 0.58, absLat) * (0.65 + 0.35 * smoothstep(0.02, 0.20, absLat));

		float spotTime = uTime * 0.08;
		vec3 spotWarp = warp * 0.28 + vec3(spotTime, -spotTime * 0.7, spotTime * 0.5);
		vec3 spotPos = lp * 3.6 + spotWarp + seedVec * 1.3;

		float magField = fbm3D(spotPos);
		float spotDetail = fbm3D(lp * 18.0 + warp * 0.6 + seedVec * 2.1);
		float spotSignal = (magField + (spotDetail - 0.5) * 0.16) * beltMask;

		float spotThreshold = mix(0.68, 0.51, uActivity);
		float penumbra = smoothstep(spotThreshold, spotThreshold + 0.055, spotSignal);
		float umbra = smoothstep(spotThreshold + 0.055, spotThreshold + 0.105, spotSignal);

		float poreField = valueNoise3D(lp * 9.5 + spotWarp * 1.4 + seedVec * 2.7) * beltMask;
		float poreThreshold = mix(0.84, 0.72, uActivity);
		float pores = smoothstep(poreThreshold, poreThreshold + 0.05, poreField) * 0.65;
		penumbra = max(penumbra, pores);

		float plageRing = smoothstep(spotThreshold - 0.095, spotThreshold - 0.01, spotSignal) * (1.0 - penumbra);
		float faculaeNoise = smoothstep(0.56, 0.78, fbm3D(lp * 7.2 - spotWarp + seedVec * 1.9));
		float brightSpots = clamp(
			plageRing * (0.75 + 0.65 * spotDetail) +
			faculaeNoise * beltMask * (0.35 + 0.45 * uActivity) * (1.0 - penumbra),
			0.0, 1.0
		);

		// --- 3. Base Limb-Darkened Photosphere & Color Composition ---
		vec3 limbColor = uColor * 0.74;
		vec3 midColor = min(vec3(1.0), uColor + vec3(55.0 / 255.0));
		vec3 hotCoreColor = mix(midColor, vec3(1.0), 0.78);

		vec3 baseCol = mix(limbColor, midColor, smoothstep(0.0, 0.62, centerFactor));
		baseCol = mix(baseCol, hotCoreColor, smoothstep(0.52, 1.0, centerFactor));

		float granVisibility = smoothstep(0.04, 0.35, centerFactor);
		vec3 laneCol = baseCol * vec3(0.76, 0.70, 0.64);
		vec3 cellTopCol = min(vec3(1.0), baseCol * 1.16 + vec3(0.07));
		vec3 col = mix(baseCol, mix(laneCol, cellTopCol, granulation), 0.48 * granVisibility);

		float limbFaculaeBoost = mix(1.35, 0.65, pow(centerFactor, 0.75));
		vec3 faculaeCol = min(vec3(1.0), mix(midColor, vec3(1.0), 0.85) * 1.15);
		col = mix(col, faculaeCol, clamp(brightSpots * limbFaculaeBoost * 0.72, 0.0, 0.92));

		vec3 penumbraCol = uColor * vec3(0.50, 0.36, 0.26) * (0.75 + 0.35 * spotDetail);
		vec3 umbraCol = uColor * vec3(0.18, 0.11, 0.07);
		col = mix(col, penumbraCol, penumbra * 0.88);
		col = mix(col, umbraCol, umbra * 0.94);

		gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
	}
`;

const CORONA_VERTEX_SHADER = `
	varying vec2 vPos;
	void main() {
		vPos = position.xy; // [-1, 1]
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}
`;

const CORONA_FRAGMENT_SHADER = `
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

			// A. 8 Magnetic Coronal Loop Arches with flowing plasma knots
			for (int i = 0; i < 8; i++) {
				float fi = float(i);
				float slotSeed = uSeed * 17.3 + fi * 13.37;

				float cycleSpeed = 0.14 + 0.07 * hash11(slotSeed + 1.1);
				float cycleTime = uTime * cycleSpeed + hash11(slotSeed + 2.3) * 10.0;
				float cycleIdx = floor(cycleTime);
				float phase = fract(cycleTime);

				float instanceSeed = slotSeed + cycleIdx * 7.13;
				float lifeEnv = smoothstep(0.05, 0.28, phase) * (1.0 - smoothstep(0.68, 0.98, phase));

				float baseAngle = (fi / 8.0) * TAU + (hash11(instanceSeed) - 0.5) * 0.65;
				float dA = wrapAngle(angle - baseAngle);

				float halfSpan = mix(0.12, 0.26, hash11(instanceSeed + 3.7));
				if (abs(dA) < halfSpan * 1.35) {
					float growth = 0.45 + 0.65 * sin(phase * PI * 0.85);
					float maxArchH = mix(0.16, 0.52, hash11(instanceSeed + 5.1)) * (0.75 + 0.45 * uActivity) * growth;

					float skew = (hash11(instanceSeed + 6.4) - 0.5) * 0.35;
					float uA = clamp((dA / halfSpan) + skew * max(0.0, hNorm), -1.3, 1.3);
					float archCurve = max(0.0, 1.0 - uA * uA);

					float archH1 = maxArchH * pow(archCurve, 0.82);
					float archH2 = maxArchH * 0.72 * pow(max(0.0, 1.0 - (uA * 1.12) * (uA * 1.12)), 0.85);

					float tubeWidth1 = mix(0.022, 0.042, archCurve);
					float tubeWidth2 = tubeWidth1 * 0.85;

					float strand1 = exp(-pow((hNorm - archH1) / tubeWidth1, 2.0));
					float strand2 = exp(-pow((hNorm - archH2) / tubeWidth2, 2.0)) * 0.65;

					float flowDir = (hash11(instanceSeed + 8.9) > 0.5) ? 1.0 : -1.0;
					float plasmaFlow1 = 0.62 + 0.38 * sin(uA * 7.5 - uTime * 3.8 * flowDir + fi * 2.1);
					float plasmaFlow2 = 0.60 + 0.40 * sin(uA * 11.0 + uTime * 2.9 * flowDir);

					float footMask = smoothstep(-0.04, 0.02, hNorm);
					float archVal = (strand1 * plasmaFlow1 + strand2 * plasmaFlow2) * lifeEnv * footMask;

					prominenceAlpha += archVal * 0.62;
					loopCoreBoost += strand1 * plasmaFlow1 * lifeEnv * footMask * 0.45;
				}
			}

			// B. Continuous Chromospheric Spicules & Eruptive Flame Plumes
			if (hNorm >= -0.04 && hNorm < 0.85) {
				float spiculeEnv = smoothstep(-0.04, 0.01, hNorm) * exp(-max(0.0, hNorm) * 4.5);
				float swirlAngle = angle + sin(angle * 3.0 + uTime * 0.6 + uSeed) * hNorm * 0.45;
				vec2 polarCoord = vec2(swirlAngle * 5.5, hNorm * 4.2 - uTime * 0.85 + uSeed * 11.0);
				float nPlume = noise2D(polarCoord) * 0.65 + noise2D(polarCoord * 2.3 + vec2(3.7, -uTime * 0.6)) * 0.35;
				float plumeMask = smoothstep(0.52, 0.86, nPlume);
				float plumeIntensity = plumeMask * spiculeEnv * (0.45 + 0.40 * uActivity);

				prominenceAlpha += plumeIntensity * 0.55;
				loopCoreBoost += plumeIntensity * 0.25;
			}

			prominenceAlpha *= limbClip;
			loopCoreBoost *= limbClip;
		}

		float totalAlpha = clamp(glowAlpha + rayAlpha + prominenceAlpha, 0.0, 1.0);
		vec3 finalColor = mix(uColor, vec3(1.0, 0.96, 0.88), clamp(loopCoreBoost, 0.0, 0.85));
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
		// Cooler convective stars (M, K, G) have larger granulation cells and stronger spot activity;
		// hotter stars (F, A, B, O) have finer photospheric cells and calmer spot coverage.
		const granuleScale = utils.clamp(12.0 + (tempK - 3000) * (14.0 / 12000), 11.0, 26.0);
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

	// Billboard corona towards active camera
	b3d.coronaMesh.quaternion.copy(rend.cameraController.activeCamera.quaternion);

	const rotPeriodSec = Math.max(1, this.rotationPeriod.as(T.units.Time.s));
	const rotationSpeed = -(2 * Math.PI / rotPeriodSec);
	const realTimeSec = performance.now() / 1000;
	const rotation = rend.setting_trueStarsRotation
		? simTime * rotationSpeed
		: -realTimeSec * 0.1;

	// Continuous animation time for surface granulation boiling, plasma loop flow and prominences
	const animTime = rend.setting_trueStarsRotation && !rend.pause
		? realTimeSec + (simTime / rotPeriodSec) * 2.5
		: realTimeSec;

	const spinAngle = -(rotation % (Math.PI * 2));
	getBodyTiltQuaternion(this, _qTilt);
	_qSpin.setFromAxisAngle(_zAxis, spinAngle);
	b3d.starMesh.quaternion.multiplyQuaternions(_qTilt, _qSpin);

	b3d.starMat.uniforms.uTime.value = animTime;

	b3d.coronaMat.uniforms.uRotation.value = rotation % (Math.PI * 2);
	b3d.coronaMat.uniforms.uTime.value = animTime;
	b3d.coronaMat.uniforms.uShowCorona.value = Boolean(rend.setting_showStarsCorona);
	b3d.coronaMat.uniforms.uCoreRatio.value = coreRadius / Math.max(1e-4, coronaRadius);
}

