
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";
import { SHADOW_GLSL_UNIFORMS, SHADOW_GLSL_FUNCTIONS, createShadowUniforms, applyShadowUniforms } from "./shadows.js";

const _zAxis = new THREE.Vector3(0, 0, 1);
const _qTilt = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();

export const MIN_VISIBLE_ATMOSPHERE_PRESSURE = 0.001;

const GAS_COLORS = Object.freeze({
	H2:   Object.freeze({ r: 200, g: 210, b: 230, a: 0.15 }),
	He:   Object.freeze({ r: 220, g: 210, b: 230, a: 0.10 }),

	N2:   Object.freeze({ r: 130, g: 180, b: 255, a: 0.30 }),
	O2:   Object.freeze({ r: 160, g: 210, b: 255, a: 0.25 }),
	Ar:   Object.freeze({ r: 140, g: 160, b: 200, a: 0.20 }),
	CO:   Object.freeze({ r: 180, g: 180, b: 180, a: 0.25 }),

	CH4:  Object.freeze({ r: 60,  g: 180, b: 220, a: 0.55 }),
	CO2:  Object.freeze({ r: 230, g: 210, b: 170, a: 0.45 }),
	H2O:  Object.freeze({ r: 240, g: 245, b: 255, a: 0.50 }),

	NH3:  Object.freeze({ r: 230, g: 220, b: 180, a: 0.65 }),
	SO2:  Object.freeze({ r: 220, g: 190, b: 70,  a: 0.75 }),
	Ne:   Object.freeze({ r: 255, g: 140, b: 100, a: 0.35 }),

	SiO2: Object.freeze({ r: 200, g: 100, b: 50,  a: 0.85 }),
	NaK:  Object.freeze({ r: 180, g: 80,  b: 200, a: 0.90 }),
});

export function getAtmosphereTint(composition, pressure) {
	let r = 0, g = 0, b = 0, a = 0;
	for (const [gas, fraction] of Object.entries(composition)) {
		const color = GAS_COLORS[gas];
		if (!color) continue;
		r += color.r * fraction;
		g += color.g * fraction;
		b += color.b * fraction;
		a += color.a * fraction;
	}
	return { r, g, b, opacity: Math.min(0.99, 1 - Math.exp(-0.5 * pressure * a)) };
}

export function getBodyAtmosphereTint(body, pressure) {
	return body.sim?.islandMap?.giantHaze ?? getAtmosphereTint(body.atmosphere.composition, pressure);
}

let sharedAtmGeo = null;
function getAtmGeometry() {
	if (!sharedAtmGeo) {
		sharedAtmGeo = new THREE.SphereGeometry(1, 48, 32);
		sharedAtmGeo.rotateX(Math.PI / 2);
	}
	return sharedAtmGeo;
}

const ATM_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>

	varying vec3 vLocalPos;
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	void main() {
		vLocalPos = normalize(position);
		mat3 rotMat = mat3(modelMatrix);
		vWorldNormal = normalize(rotMat * normal);
		vRelScenePos = rotMat * position;
		vec4 worldPos = modelMatrix * vec4(position, 1.0);
		vViewDir = isOrthographic
			? inverseTransformDirection(vec3(0.0, 0.0, 1.0), viewMatrix)
			: normalize(cameraPosition - worldPos.xyz);
		gl_Position = projectionMatrix * viewMatrix * worldPos;
		#include <logdepthbuf_vertex>
	}
`;

const ATM_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>

	uniform vec3 uColor;
	uniform float uAlpha;
	uniform float uInnerRatio;
	uniform float uSeed;
	uniform bool uGiantHaze;
	uniform bool uEnableLighting;
	uniform int uStarCount;
	uniform vec3 uStarDirs[4];
	uniform float uStarIntensities[4];
	${SHADOW_GLSL_UNIFORMS}

	varying vec3 vLocalPos;
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	${SHADOW_GLSL_FUNCTIONS}

	float hash31(vec3 p) {
		p = fract(p * vec3(0.1031, 0.1030, 0.0973));
		p += dot(p, p.yxz + 33.33);
		return fract((p.x + p.y) * p.z);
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

	float fbmClouds(vec3 p) {
		float val = 0.0;
		float amp = 0.52;
		mat3 rot = mat3(
			 0.80,  0.48, -0.36,
			-0.48,  0.87,  0.14,
			 0.36,  0.06,  0.93
		);
		for (int i = 0; i < 4; i++) {
			val += amp * valueNoise3D(p);
			p = rot * p * 2.07 + vec3(13.7, 7.3, 19.1);
			amp *= 0.5;
		}
		return val;
	}

	void sampleClouds(vec3 lp, vec3 normal, float rNorm, out float radialAlpha, out vec3 finalBaseColor, out vec3 cloudNormal) {
		// Procedural 3D spherical cloud field with zonal flow and vortex warping
		vec3 seedOffset = vec3(uSeed * 17.13, uSeed * 31.71, uSeed * 11.47);
		float zonalShear = sin(lp.z * 7.5 + uSeed * 6.2831) * 0.35;
		float cZ = cos(zonalShear);
		float sZ = sin(zonalShear);
		vec3 pZonal = vec3(
			lp.x * cZ - lp.y * sZ,
			lp.x * sZ + lp.y * cZ,
			lp.z * 1.45
		);

		vec3 warpVec = vec3(
			valueNoise3D(pZonal * 2.4 + seedOffset),
			valueNoise3D(pZonal * 2.4 + seedOffset + vec3(19.3, 5.7, 11.2)),
			valueNoise3D(pZonal * 2.4 + seedOffset + vec3(7.9, 23.1, 3.5))
		) - 0.5;

		vec3 cloudCoord = pZonal * 3.2 + warpVec * 1.15 + seedOffset;
		float nCloud = fbmClouds(cloudCoord);
		float nDetail = valueNoise3D(cloudCoord * 3.1 + vec3(5.2, 9.4, 2.7));
		float cloudSignal = clamp(nCloud * 0.82 + nDetail * 0.18, 0.0, 1.0);

		// Cloud coverage scales smoothly with atmosphere density (uAlpha):
		// thin atmospheres have scattered cloud wisps, thick ones form unbroken cloud decks
		float covLow = mix(0.54, 0.08, uAlpha);
		float covHigh = mix(0.84, 0.48, uAlpha);
		float cloudPattern = smoothstep(covLow, covHigh, cloudSignal);
		float cloudRelief = smoothstep(0.28, 0.85, cloudSignal);

		if (rNorm < uInnerRatio) {
			float limb = smoothstep(0.0, uInnerRatio, rNorm);
			// Base gas haze + cloud deck opacity over planet disk
			float baseHaze = mix(0.55, 0.96, uAlpha);
			float diskCoverage = mix(baseHaze, 1.0, cloudPattern * mix(0.45, 0.92, uAlpha));
			float centerToLimb = mix(diskCoverage, 1.0, pow(limb, 1.65));
			radialAlpha = uAlpha * centerToLimb;
		} else {
			// Between planet surface (uInnerRatio) and outer atmosphere (1.0)
			float t = clamp((rNorm - uInnerRatio) / max(0.001, 1.0 - uInnerRatio), 0.0, 1.0);
			radialAlpha = uAlpha * pow(1.0 - t, 2.2);
		}

		// Cloud color variation: bright cloud tops and deeper atmospheric bands/troughs
		float diskMask = 1.0 - smoothstep(uInnerRatio * 0.88, uInnerRatio, rNorm);
		vec3 cloudHighlight = mix(uColor, vec3(1.0), 0.28);
		vec3 cloudDeep = uColor * 0.72;
		vec3 bandColor = mix(cloudDeep, cloudHighlight, cloudRelief);
		float structureStrength = mix(0.35, 0.75, uAlpha) * diskMask;
		finalBaseColor = mix(uColor, bandColor, structureStrength * (0.35 + 0.65 * cloudPattern));

		// Subtle normal perturbation from cloud relief for 3D cloud volume near terminator
		vec3 dPos = normalize(cross(normal, vec3(0.2, 0.3, 0.9)));
		cloudNormal = normalize(normal + dPos * ((cloudRelief - 0.5) * 0.18 * diskMask));
	}

	void main() {
		#include <logdepthbuf_fragment>
		vec3 normal = normalize(vWorldNormal);
		vec3 viewDir = normalize(vViewDir);
		float cosTheta = clamp(dot(normal, viewDir), 0.0, 1.0);
		float rNorm = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));

		float radialAlpha;
		vec3 finalBaseColor;
		vec3 cloudNormal;
		if (uGiantHaze) {
			// The disk texture already carries clouds. Haze is most visible at the limb.
			float limb = smoothstep(0.35 * uInnerRatio, uInnerRatio, rNorm);
			float falloff = clamp((1.0 - rNorm) / (1.0 - uInnerRatio), 0.0, 1.0);
			radialAlpha = uAlpha * (0.012 + 0.62 * pow(limb, 2.4)) * pow(falloff, 2.1);
			finalBaseColor = uColor;
			cloudNormal = normal;
		} else {
			sampleClouds(normalize(vLocalPos), normal, rNorm, radialAlpha, finalBaseColor, cloudNormal);
		}

		float lightFactor = 1.0;
		if (uEnableLighting) {
			float accum = 0.09;
			for (int i = 0; i < 4; i++) {
				if (i >= uStarCount) break;
				vec3 lHat = normalize(uStarDirs[i]);
				float ndotl = dot(cloudNormal, lHat);
				float diff = smoothstep(-0.32, 0.78, ndotl);
				float starVis = diff > 0.0001
					? evalStarShadow(i, vRelScenePos, lHat, uStarShadowInfo[i])
					: 1.0;
				accum += uStarIntensities[i] * diff * starVis;
			}
			lightFactor = min(1.25, accum);
		}

		gl_FragColor = vec4(finalBaseColor * lightFactor, clamp(radialAlpha, 0.0, 0.99));
	}
`;

export default function drawAtmosphereClouds(simTime = 0) {
	if (!(this instanceof T.Planet))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);
	const hasGiantHaze = Boolean(this.sim.islandMap?.giantHaze);

	const P = this.atmosphere.pressure.as(T.units.Press.atm);
	const visible = rend.setting_showAtmospheres && (this.sim.radius_vis >= 0.1) && (P >= MIN_VISIBLE_ATMOSPHERE_PRESSURE);

	if (!visible) {
		if (b3d.atmMesh) b3d.atmMesh.visible = false;
		return;
	}

	if (!b3d.atmMesh) {
		const { r, g, b, opacity } = getBodyAtmosphereTint(this, P);

		const rawSeed = (this.radius?.value || 1) * 13.37 + (this.mass?.value || 1) * 7.91 + (this.temperature?.value || 300) * 0.53;
		const seed = Math.abs(Math.sin(rawSeed) * 43758.5453) % 100.0;

		const mat = new THREE.ShaderMaterial({
			vertexShader: ATM_VERTEX_SHADER,
			fragmentShader: ATM_FRAGMENT_SHADER,
			transparent: true,
			depthWrite: false,
			blending: THREE.NormalBlending,
			uniforms: {
				uColor: { value: new THREE.Vector3(r / 255, g / 255, b / 255) },
				uAlpha: { value: opacity },
				uInnerRatio: { value: 0.85 },
				uSeed: { value: seed },
				uGiantHaze: { value: hasGiantHaze },
				uEnableLighting: { value: Boolean(rend.setting_enableLighting) },
				uStarCount: { value: 1 },
				uStarDirs: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)] },
				uStarIntensities: { value: [1.0, 0.0, 0.0, 0.0] },
				...createShadowUniforms()
			}
		});

		const mesh = new THREE.Mesh(getAtmGeometry(), mat);
		mesh.renderOrder = 2;
		b3d.atmMat = mat;
		b3d.atmMesh = mesh;
		b3d.group.add(mesh);
	}

	b3d.atmMesh.visible = true;
	const rPlanet = Math.max(0.05, this.sim.radius_vis, this.sim.radius_vis_scaled);
	const atmosphereRadius = Math.max(rPlanet * 1.03, this.sim.radius_atm_vis);
	const rAtm = hasGiantHaze ? Math.min(atmosphereRadius, rPlanet * 1.12) : atmosphereRadius;
	b3d.atmMesh.scale.setScalar(rAtm);

	let spinAngle = 0;
	const rotPeriod = this.rotationPeriod?.as(T.units.Time.s) ?? 0;
	if (Number.isFinite(rotPeriod) && rotPeriod !== 0) {
		const rotationSpeed = -(2 * Math.PI / rotPeriod) * 1.15;
		const rotation = (simTime * rotationSpeed) % (Math.PI * 2);
		spinAngle = -rotation;
	}

	getBodyTiltQuaternion(this, _qTilt);
	_qSpin.setFromAxisAngle(_zAxis, spinAngle);
	b3d.atmMesh.quaternion.multiplyQuaternions(_qTilt, _qSpin);

	const uniforms = b3d.atmMat.uniforms;
	uniforms.uInnerRatio.value = utils.clamp(rPlanet / rAtm, 0.2, 0.98);
	uniforms.uEnableLighting.value = Boolean(rend.setting_enableLighting);

	const starData = b3d.starLights || [];
	uniforms.uStarCount.value = starData.length;
	for (let i = 0; i < 4; i++) {
		if (i < starData.length) {
			uniforms.uStarDirs.value[i].set(starData[i].dirX, starData[i].dirY, starData[i].dirZ);
			uniforms.uStarIntensities.value[i] = starData[i].intensity;
		} else {
			uniforms.uStarIntensities.value[i] = 0;
		}
	}
	applyShadowUniforms(uniforms, b3d.shadowData, false, true);
}
