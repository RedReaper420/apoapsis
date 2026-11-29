
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { SHADOW_GLSL_UNIFORMS, SHADOW_GLSL_FUNCTIONS, createShadowUniforms, applyShadowUniforms } from "./shadows.js";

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

let sharedAtmGeo = null;
function getAtmGeometry() {
	if (!sharedAtmGeo) {
		sharedAtmGeo = new THREE.SphereGeometry(1, 40, 28);
	}
	return sharedAtmGeo;
}

const ATM_VERTEX_SHADER = `
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	void main() {
		vWorldNormal = normalize(mat3(modelMatrix) * normal);
		vRelScenePos = mat3(modelMatrix) * position;
		vec4 worldPos = modelMatrix * vec4(position, 1.0);
		vViewDir = normalize(cameraPosition - worldPos.xyz);
		gl_Position = projectionMatrix * viewMatrix * worldPos;
	}
`;

const ATM_FRAGMENT_SHADER = `
	uniform vec3 uColor;
	uniform float uAlpha;
	uniform float uInnerRatio;
	uniform bool uEnableLighting;
	uniform int uStarCount;
	uniform vec3 uStarDirs[4];
	uniform float uStarIntensities[4];
	${SHADOW_GLSL_UNIFORMS}

	varying vec3 vWorldNormal;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	${SHADOW_GLSL_FUNCTIONS}

	void main() {
		vec3 normal = normalize(vWorldNormal);
		vec3 viewDir = normalize(vViewDir);

		// cosTheta = 1 at center of sphere, 0 at outer edge of atmosphere shell
		float cosTheta = clamp(dot(normal, viewDir), 0.0, 1.0);
		// Impact parameter rNorm in [0, 1] across the outer atmosphere radius
		float rNorm = sqrt(max(0.0, 1.0 - cosTheta * cosTheta));

		float radialAlpha = 0.0;
		if (rNorm < uInnerRatio) {
			// Over planet disk: subtle haze + limb brightening near planet edge
			float limb = smoothstep(0.0, uInnerRatio, rNorm);
			radialAlpha = uAlpha * (0.18 + 0.55 * pow(limb, 2.5));
		} else {
			// Between planet surface (uInnerRatio) and outer atmosphere (1.0)
			float t = clamp((rNorm - uInnerRatio) / max(0.001, 1.0 - uInnerRatio), 0.0, 1.0);
			radialAlpha = uAlpha * pow(1.0 - t, 2.2);
		}

		float lightFactor = 1.0;
		if (uEnableLighting) {
			float accum = 0.12;
			for (int i = 0; i < 4; i++) {
				if (i >= uStarCount) break;
				vec3 lHat = normalize(uStarDirs[i]);
				float ndotl = dot(normal, lHat);
				float diff = smoothstep(-0.35, 0.75, ndotl);
				float starVis = diff > 0.0001
					? evalStarShadow(i, vRelScenePos, lHat, uStarShadowInfo[i])
					: 1.0;
				accum += uStarIntensities[i] * diff * starVis;
			}
			lightFactor = min(1.2, accum);
		}

		gl_FragColor = vec4(uColor * lightFactor, radialAlpha * lightFactor);
	}
`;

export default function drawAtmosphereClouds() {
	if (!(this instanceof T.Planet))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	const P = this.atmosphere.pressure.as(T.units.Press.atm);
	const visible = rend.setting_showAtmospheres && (this.sim.radius_vis >= 0.1) && (P >= 0.001);

	if (!visible) {
		if (b3d.atmMesh) b3d.atmMesh.visible = false;
		return;
	}

	if (!b3d.atmMesh) {
		let r = 0, g = 0, b = 0, a = 0;
		for (const [gas, fraction] of Object.entries(this.atmosphere.composition)) {
			if (GAS_COLORS[gas]) {
				r += GAS_COLORS[gas].r * fraction;
				g += GAS_COLORS[gas].g * fraction;
				b += GAS_COLORS[gas].b * fraction;
				a += GAS_COLORS[gas].a * fraction;
			}
		}
		a = Math.min(0.95, 1 - Math.exp(-0.5 * P * a));

		const mat = new THREE.ShaderMaterial({
			vertexShader: ATM_VERTEX_SHADER,
			fragmentShader: ATM_FRAGMENT_SHADER,
			transparent: true,
			depthWrite: false,
			blending: THREE.AdditiveBlending,
			uniforms: {
				uColor: { value: new THREE.Vector3(r / 255, g / 255, b / 255) },
				uAlpha: { value: a },
				uInnerRatio: { value: 0.85 },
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
	const rAtm = Math.max(rPlanet * 1.03, this.sim.radius_atm_vis);
	b3d.atmMesh.scale.setScalar(rAtm);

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

