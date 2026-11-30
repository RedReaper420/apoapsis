
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";
import { SHADOW_GLSL_UNIFORMS, SHADOW_GLSL_FUNCTIONS, createShadowUniforms } from "./shadows.js";

const _zAxis = new THREE.Vector3(0, 0, 1);
const _qTilt = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();

let sharedSphereGeo = null;
function getPlanetGeometry() {
	if (!sharedSphereGeo) {
		sharedSphereGeo = new THREE.SphereGeometry(1, 48, 32);
		// Rotate +90 deg around X so poles align with +Z/-Z and equator lies in XY plane
		sharedSphereGeo.rotateX(Math.PI / 2);
	}
	return sharedSphereGeo;
}

const PLANET_VERTEX_SHADER = `
	varying vec2 vUv;
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	void main() {
		vUv = uv;
		// Since scale is uniform, mat3(modelMatrix) * normal preserves direction
		vWorldNormal = normalize(mat3(modelMatrix) * normal);
		vRelScenePos = mat3(modelMatrix) * position;
		vec4 worldPos = modelMatrix * vec4(position, 1.0);
		vViewDir = normalize(cameraPosition - worldPos.xyz);
		gl_Position = projectionMatrix * viewMatrix * worldPos;
	}
`;

const PLANET_FRAGMENT_SHADER = `
	uniform sampler2D uMap;
	uniform vec3 uBaseColor;
	uniform bool uHasMap;
	uniform bool uEnableLighting;
	uniform int uStarCount;
	uniform vec3 uStarDirs[4];
	uniform vec3 uStarColors[4];
	uniform float uStarIntensities[4];
	uniform vec4 uGlowColor;
	${SHADOW_GLSL_UNIFORMS}

	varying vec2 vUv;
	varying vec3 vWorldNormal;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	${SHADOW_GLSL_FUNCTIONS}

	void main() {
		vec3 surfaceColor = uHasMap ? texture2D(uMap, vUv).rgb : uBaseColor;
		vec3 normal = normalize(vWorldNormal);
		vec3 viewDir = normalize(vViewDir);

		vec3 finalLight = vec3(1.0);
		if (uEnableLighting) {
			// Base ambient light on night side (matches hsl(0, 0%, 10%))
			vec3 accumLight = vec3(0.10);

			for (int i = 0; i < 4; i++) {
				if (i >= uStarCount) break;
				vec3 lHat = normalize(uStarDirs[i]);
				float ndotl = dot(normal, lHat);
				// Soft terminator matching the original linear gradient across the hemisphere
				float diff = smoothstep(-0.22, 0.85, ndotl);
				float starVis = diff > 0.0001
					? evalStarShadow(i, vRelScenePos, lHat, uStarShadowInfo[i])
					: 1.0;
				accumLight += uStarColors[i] * (uStarIntensities[i] * diff * starVis);
			}
			finalLight = min(vec3(1.35), accumLight);
		}

		vec3 shaded = surfaceColor * finalLight;

		// Thermal glow for super-hot (>700K) planets
		if (uGlowColor.a > 0.001) {
			float centerFactor = clamp(dot(normal, viewDir), 0.0, 1.0);
			vec3 hotCore = mix(uGlowColor.rgb, vec3(1.0, 1.0, 0.5), pow(centerFactor, 2.0) * 0.6);
			shaded += hotCore * uGlowColor.a * 0.85;
		}

		gl_FragColor = vec4(shaded, 1.0);
	}
`;

/**
 * Updates or creates the 3D sphere mesh for a planet.
 * @param {number} simTime
 */
export default function drawPlanet(simTime = 0) {
	if (!(this instanceof T.Planet))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	if (!b3d.planetMesh) {
		const c = utils.parseColor(this.color);
		let mapTexture = null;
		if (this.sim.islandMap) {
			mapTexture = new THREE.CanvasTexture(this.sim.islandMap);
			mapTexture.wrapS = THREE.RepeatWrapping;
			mapTexture.wrapT = THREE.ClampToEdgeWrapping;
			mapTexture.needsUpdate = true;
		}

		const mat = new THREE.ShaderMaterial({
			vertexShader: PLANET_VERTEX_SHADER,
			fragmentShader: PLANET_FRAGMENT_SHADER,
			uniforms: {
				uMap: { value: mapTexture },
				uBaseColor: { value: new THREE.Vector3(c.r / 255, c.g / 255, c.b / 255) },
				uHasMap: { value: Boolean(mapTexture) },
				uEnableLighting: { value: Boolean(rend.setting_enableLighting) },
				uStarCount: { value: 1 },
				uStarDirs: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)] },
				uStarColors: { value: [new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1)] },
				uStarIntensities: { value: [1.0, 0.0, 0.0, 0.0] },
				uGlowColor: { value: new THREE.Vector4(0, 0, 0, 0) },
				...createShadowUniforms()
			}
		});

		const mesh = new THREE.Mesh(getPlanetGeometry(), mat);
		b3d.planetMat = mat;
		b3d.planetMesh = mesh;
		b3d.group.add(mesh);
	}

	const visualRadius = Math.max(0.05, this.sim.radius_vis, this.sim.radius_vis_scaled);
	b3d.planetMesh.scale.setScalar(visualRadius);

	let spinAngle = 0;
	const rotPeriod = this.rotationPeriod.as(T.units.Time.s);
	if (Number.isFinite(rotPeriod) && rotPeriod !== 0) {
		const rotationSpeed = -(2 * Math.PI / rotPeriod);
		const rotation = (simTime * rotationSpeed) % (Math.PI * 2);
		spinAngle = -rotation;
	}

	getBodyTiltQuaternion(this, _qTilt);
	_qSpin.setFromAxisAngle(_zAxis, spinAngle);
	b3d.planetMesh.quaternion.multiplyQuaternions(_qTilt, _qSpin);
}

