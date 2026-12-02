import * as THREE from "../../dependencies/three.module.min.js";
import aleaPRNG from "../../dependencies/aleaPRNG-1.1-mod.js";
import * as T from "../../data/types.js";
import { clamp } from "../../utils/utils.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";

const MIN_PROJECTED_RADIUS = 8;
const FULL_EFFECT_RADIUS = 24;
const PHASE_PERIOD_SECONDS = 86400;
const TAU = 2 * Math.PI;

let sharedGeometry;

function getAuroraGeometry() {
	if (sharedGeometry) return sharedGeometry;

	const segments = 128;
	const rows = 8;
	const stride = segments + 1;
	const positions = [];
	const uvs = [];
	const indices = [];

	for (const hemisphere of [-1, 1]) {
		const first = positions.length / 3;
		for (let row = 0; row <= rows; row++) {
			const height = row / rows;
			for (let column = 0; column <= segments; column++) {
				const longitude = column / segments;
				const angle = TAU * longitude;
				positions.push(Math.cos(angle), Math.sin(angle), hemisphere * (1 + 0.1 * height));
				uvs.push(longitude, height);
				if (row < rows && column < segments) {
					const base = first + row * stride + column;
					indices.push(base, base + 1, base + stride, base + 1, base + stride + 1, base + stride);
				}
			}
		}
	}

	sharedGeometry = new THREE.BufferGeometry();
	sharedGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	sharedGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
	sharedGeometry.setIndex(indices);
	// The CPU-side cylinders enclose the radius of the shader-deformed curtains.
	sharedGeometry.computeBoundingSphere();
	return sharedGeometry;
}

const AURORA_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>

	uniform float uSeed;
	uniform float uPhase;
	uniform float uMotion;
	uniform float uColatitude;
	uniform float uBaseHeight;
	uniform float uCurtainHeight;
	varying float vLongitude;
	varying float vHeight;
	varying float vOffset;

	void main() {
		vLongitude = uv.x * 6.28318530718;
		vHeight = uv.y;
		vOffset = uSeed + (position.z < 0.0 ? 2.4 : 0.0);

		float folds = 0.027 * sin(5.0 * vLongitude + vOffset)
			+ 0.012 * sin(13.0 * vLongitude - 2.0 * vOffset);
		float drift = 0.008 * uMotion * sin(7.0 * vLongitude - uPhase + vOffset);
		float colatitude = uColatitude + folds + drift + 0.048 * (vHeight - 0.3);
		float radius = 1.0 + uBaseHeight + uCurtainHeight * vHeight;
		vec3 direction = vec3(position.xy * sin(colatitude), sign(position.z) * cos(colatitude));
		gl_Position = projectionMatrix * modelViewMatrix * vec4(direction * radius, 1.0);
		#include <logdepthbuf_vertex>
	}
`;

const AURORA_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>

	uniform vec3 uBaseColor;
	uniform vec3 uMainColor;
	uniform vec3 uTipColor;
	uniform float uPhase;
	uniform float uMotion;
	uniform float uOpacity;
	varying float vLongitude;
	varying float vHeight;
	varying float vOffset;

	void main() {
		#include <logdepthbuf_fragment>
		float arcWave = sin(3.0 * vLongitude + vOffset + sin(5.0 * vLongitude - vOffset));
		float arcs = mix(0.12, 1.0, smoothstep(-0.65, 0.85, arcWave));
		float rayWave = sin(37.0 * vLongitude + 1.4 * sin(9.0 * vLongitude + vOffset));
		float rays = mix(0.48, 1.0, smoothstep(-0.6, 0.85, rayWave));
		float pulse = 0.82 + 0.18 * uMotion * sin(7.0 * vLongitude - uPhase + vOffset);
		float heightFade = smoothstep(0.0, 0.16, vHeight)
			* (1.0 - smoothstep(0.38, mix(0.52, 1.0, rays), vHeight));
		vec3 color = mix(uBaseColor, uMainColor, smoothstep(0.07, 0.37, vHeight));
		color = mix(color, uTipColor, smoothstep(0.38, 0.78, vHeight));
		float alpha = uOpacity * heightFade * arcs * rays * pulse;
		gl_FragColor = vec4(color * alpha, alpha);
	}
`;

function getEmission(body) {
	const composition = body.atmosphere.composition ?? {};
	const lightGases = (composition.H2 ?? 0) + (composition.He ?? 0);
	// Giant atmosphere compositions describe visible clouds, so use the body class as well.
	if (body.type !== T.planetTypes.Terrestrial || lightGases >= 0.5) {
		return {
			base: new THREE.Vector3(0.60, 0.10, 1.0),
			main: new THREE.Vector3(1.0, 0.07, 0.21),
			tip: new THREE.Vector3(0.54, 0.08, 1.0),
			opacity: 0.12
		};
	}

	const oxygen = clamp((composition.O2 ?? 0) * 5, 0, 1);
	const nitrogen = clamp((composition.N2 ?? 0) * 2, 0, 1);
	return {
		base: new THREE.Vector3(0.42, 0.46, 0.85).lerp(new THREE.Vector3(1.0, 0.38, 0.75), nitrogen),
		main: new THREE.Vector3(0.47, 0.63, 0.95)
			.lerp(new THREE.Vector3(0.31, 0.48, 1.0), nitrogen)
			.lerp(new THREE.Vector3(0.18, 1.0, 0.62), oxygen),
		tip: new THREE.Vector3(0.50, 0.34, 0.88).lerp(new THREE.Vector3(1.0, 0.31, 0.40), oxygen),
		opacity: 0.30 + 0.46 * Math.max(oxygen, nitrogen)
	};
}

export default function drawAurora(simTime) {
	if (!(this instanceof T.Planet)) return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);
	const screen = this.position.screen;
	const visualRadius = b3d.planetMesh.scale.x;
	const projectedRadius = visualRadius * (screen.scaleFactor ?? 1);
	if (!rend.setting_showAuroras || screen.visible === false || projectedRadius <= MIN_PROJECTED_RADIUS || !(this.magneticField > 0)) {
		if (b3d.auroraMesh) b3d.auroraMesh.visible = false;
		return;
	}

	const pressure = this.atmosphere?.pressure?.as(T.units.Press.atm);
	const magnetopause = this.magnetosphereRadius?.as(T.units.Dist.m);
	const radius = this.sim.radius;
	if (!(pressure > 0) || !Number.isFinite(magnetopause) || !(magnetopause > radius && radius > 0)) {
		if (b3d.auroraMesh) b3d.auroraMesh.visible = false;
		return;
	}

	if (!b3d.auroraMesh) {
		const emission = getEmission(this);
		const rng = aleaPRNG(this.genData?.seed || this.genId || this.name, 'aurora');
		const scaleHeight = this.atmosphere.scaleHeight?.as(T.units.Dist.m) ?? 0;
		const scaleHeightRatio = Number.isFinite(scaleHeight) ? scaleHeight / radius : 0;
		// Map an ideal dipole line from the magnetopause to the planet's surface.
		const colatitude = Math.asin(Math.sqrt(radius / magnetopause));
		const material = new THREE.ShaderMaterial({
			vertexShader: AURORA_VERTEX_SHADER,
			fragmentShader: AURORA_FRAGMENT_SHADER,
			transparent: true,
			premultipliedAlpha: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			forceSinglePass: true,
			blending: THREE.AdditiveBlending,
			uniforms: {
				uSeed: { value: rng() * TAU },
				uPhase: { value: 0 },
				uMotion: { value: 1 },
				uColatitude: { value: clamp(colatitude, 0.08, Math.PI / 2 - 0.08) },
				uBaseHeight: { value: clamp(10 * scaleHeightRatio, 0.010, 0.035) },
				uCurtainHeight: { value: clamp(16 * scaleHeightRatio, 0.034, 0.090) },
				uBaseColor: { value: emission.base },
				uMainColor: { value: emission.main },
				uTipColor: { value: emission.tip },
				uOpacity: { value: 0 }
			}
		});
		b3d.auroraOpacity = emission.opacity;
		b3d.auroraMesh = new THREE.Mesh(getAuroraGeometry(), material);
		b3d.auroraMesh.renderOrder = 2.5;
		b3d.group.add(b3d.auroraMesh);
	}

	const mesh = b3d.auroraMesh;
	mesh.visible = true;
	mesh.scale.setScalar(visualRadius);
	getBodyTiltQuaternion(this, mesh.quaternion);

	const zoomFade = clamp((projectedRadius - MIN_PROJECTED_RADIUS) / (FULL_EFFECT_RADIUS - MIN_PROJECTED_RADIUS), 0, 1);
	const pressureFade = -Math.expm1(-2.5 * pressure);
	const uniforms = mesh.material.uniforms;
	uniforms.uOpacity.value = b3d.auroraOpacity * zoomFade * pressureFade;
	uniforms.uPhase.value = (simTime % PHASE_PERIOD_SECONDS) / PHASE_PERIOD_SECONDS * TAU;
	// Fade animation before time warp can turn it into frame-to-frame flicker.
	uniforms.uMotion.value = clamp((1e6 - rend.timeMultiplier) / 8e5, 0, 1);
}
