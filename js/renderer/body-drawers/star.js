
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
		sharedStarSphereGeo = new THREE.SphereGeometry(1, 40, 28);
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
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;

	void main() {
		vWorldNormal = normalize(mat3(modelMatrix) * normal);
		vec4 worldPos = modelMatrix * vec4(position, 1.0);
		vViewDir = normalize(cameraPosition - worldPos.xyz);
		gl_Position = projectionMatrix * viewMatrix * worldPos;
	}
`;

const STAR_CORE_FRAGMENT_SHADER = `
	uniform vec3 uColor;
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;

	void main() {
		float centerFactor = clamp(dot(normalize(vWorldNormal), normalize(vViewDir)), 0.0, 1.0);
		vec3 midColor = min(vec3(1.0), uColor + vec3(50.0 / 255.0));
		vec3 col = mix(uColor, midColor, smoothstep(0.0, 0.65, centerFactor));
		col = mix(col, vec3(1.0), smoothstep(0.55, 1.0, centerFactor));
		gl_FragColor = vec4(col, 1.0);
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
	uniform bool uShowCorona;
	uniform float uGlowRatio;

	varying vec2 vPos;

	const float PI = 3.141592653589793;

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

		// 12 pulsating corona rays
		float rayAlpha = 0.0;
		if (uShowCorona) {
			float angle = atan(vPos.y, vPos.x) - uRotation;
			for (int i = 0; i < 12; i++) {
				float fi = float(i);
				float rayAngle = (fi / 12.0) * 2.0 * PI;
				float dAngle = abs(mod(angle - rayAngle + PI, 2.0 * PI) - PI);
				if (dAngle < 0.16) {
					float angMask = smoothstep(0.16, 0.0, dAngle);
					float pulse = sin(10.0 * uRotation * 2.0 + fi * 1.5) * 0.2 + cos(10.0 * uRotation * 3.0 - fi) * 0.15;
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

		float totalAlpha = clamp(glowAlpha + rayAlpha, 0.0, 1.0);
		gl_FragColor = vec4(uColor, totalAlpha);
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

		const coreMat = new THREE.ShaderMaterial({
			vertexShader: STAR_CORE_VERTEX_SHADER,
			fragmentShader: STAR_CORE_FRAGMENT_SHADER,
			uniforms: {
				uColor: { value: colorVec }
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
				uShowCorona: { value: Boolean(rend.setting_showStarsCorona) },
				uGlowRatio: { value: 2.2 / 3.5 }
			}
		});
		const coronaMesh = new THREE.Mesh(getCoronaPlaneGeo(), coronaMat);
		coronaMesh.renderOrder = 4;

		b3d.starMesh = coreMesh;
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

	const rotationSpeed = -(2 * Math.PI / this.rotationPeriod.as(T.units.Time.s));
	const rotation = rend.setting_trueStarsRotation
		? simTime * rotationSpeed
		: -(performance.now() / 1000) * 0.1;

	const spinAngle = -(rotation % (Math.PI * 2));
	getBodyTiltQuaternion(this, _qTilt);
	_qSpin.setFromAxisAngle(_zAxis, spinAngle);
	b3d.starMesh.quaternion.multiplyQuaternions(_qTilt, _qSpin);

	b3d.coronaMat.uniforms.uRotation.value = rotation % (Math.PI * 2);
	b3d.coronaMat.uniforms.uShowCorona.value = Boolean(rend.setting_showStarsCorona);
}

