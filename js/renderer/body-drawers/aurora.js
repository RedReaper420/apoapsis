import * as THREE from "../../dependencies/three.module.min.js";
import aleaPRNG from "../../dependencies/aleaPRNG-1.1-mod.js";
import * as T from "../../data/types.js";
import { clamp } from "../../utils/utils.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";
import { sampleParentPlasma } from "./magnetospheric-plasma.js";

const MIN_PROJECTED_RADIUS = 8;
const FULL_EFFECT_RADIUS = 24;
const PHASE_PERIOD_SECONDS = 86400;
const TAU = 2 * Math.PI;
const _plasmaFlow = new THREE.Vector3();
const _plasmaFlank = new THREE.Vector3();
const _inverseTilt = new THREE.Quaternion();

let sharedGeometry;
let sharedSpotGeometry;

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
	uniform vec3 uPlasmaFlow;
	uniform float uPlasmaStrength;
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
		vec3 radial = vec3(cos(vLongitude), sin(vLongitude), 0.0);
		float upstream = max(0.0, dot(radial, -uPlasmaFlow));
		float plasmaBoost = 1.0 + uPlasmaStrength * (0.15 + 0.65 * upstream * upstream);
		float alpha = min(1.0, uOpacity * heightFade * arcs * rays * pulse * plasmaBoost);
		gl_FragColor = vec4(color * alpha, alpha);
	}
`;

const SPOT_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>
	varying vec3 vDirection;

	void main() {
		vDirection = position;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
		#include <logdepthbuf_vertex>
	}
`;

const SPOT_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>
	uniform vec3 uFlank;
	uniform vec3 uEdgeColor;
	uniform vec3 uCoreColor;
	uniform float uPhase;
	uniform float uMotion;
	uniform float uOpacity;
	varying vec3 vDirection;

	void main() {
		#include <logdepthbuf_fragment>
		float alongFlank = dot(normalize(vDirection), uFlank);
		float alignment = abs(alongFlank);
		float coverage = smoothstep(0.93, 1.0, alignment);
		float pulse = 0.90 + 0.10 * uMotion * sin(uPhase + sign(alongFlank) * 0.9);
		vec3 color = mix(uEdgeColor, uCoreColor, smoothstep(0.95, 1.0, alignment));
		float alpha = uOpacity * coverage * pulse;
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

function createAuroraMesh(geometry, vertexShader, fragmentShader, uniforms) {
	const material = new THREE.ShaderMaterial({
		vertexShader,
		fragmentShader,
		transparent: true,
		premultipliedAlpha: true,
		depthWrite: false,
		side: THREE.DoubleSide,
		forceSinglePass: true,
		blending: THREE.AdditiveBlending,
		uniforms: {
			uPhase: { value: 0 },
			uMotion: { value: 1 },
			uOpacity: { value: 0 },
			...uniforms
		}
	});
	const mesh = new THREE.Mesh(geometry, material);
	mesh.renderOrder = 2.5;
	return mesh;
}

function createOvalMesh(body, magnetopause, scaleHeightRatio, emission) {
	const rng = aleaPRNG(body.genData?.seed || body.genId || body.name, 'aurora');
	// Map an ideal dipole line from the magnetopause to the planet's surface.
	const colatitude = Math.asin(Math.sqrt(body.sim.radius / magnetopause));
	return createAuroraMesh(getAuroraGeometry(), AURORA_VERTEX_SHADER, AURORA_FRAGMENT_SHADER, {
		uSeed: { value: rng() * TAU },
		uColatitude: { value: clamp(colatitude, 0.08, Math.PI / 2 - 0.08) },
		uBaseHeight: { value: clamp(10 * scaleHeightRatio, 0.010, 0.035) },
		uCurtainHeight: { value: clamp(16 * scaleHeightRatio, 0.034, 0.090) },
		uBaseColor: { value: emission.base },
		uMainColor: { value: emission.main },
		uTipColor: { value: emission.tip },
		uPlasmaFlow: { value: new THREE.Vector3() },
		uPlasmaStrength: { value: 0 }
	});
}

function createSpotMesh(emission) {
	sharedSpotGeometry ??= new THREE.SphereGeometry(1, 48, 32);
	return createAuroraMesh(sharedSpotGeometry, SPOT_VERTEX_SHADER, SPOT_FRAGMENT_SHADER, {
		uFlank: { value: new THREE.Vector3() },
		uEdgeColor: { value: emission.main },
		uCoreColor: { value: emission.tip }
	});
}

export default function drawAurora(simTime) {
	if (!(this instanceof T.Planet)) return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);
	if (b3d.auroraMesh) b3d.auroraMesh.visible = false;
	if (b3d.auroraSpotMesh) b3d.auroraSpotMesh.visible = false;

	const screen = this.position.screen;
	const visualRadius = b3d.planetMesh.scale.x;
	const projectedRadius = visualRadius * (screen.scaleFactor ?? 1);
	if (!rend.setting_showAuroras || screen.visible === false || projectedRadius <= MIN_PROJECTED_RADIUS) return;

	const pressure = this.atmosphere?.pressure?.as(T.units.Press.atm);
	const radius = this.sim.radius;
	if (!(pressure > 0 && radius > 0)) return;

	const hasOwnField = this.magneticField > 0;
	const magnetopause = this.magnetosphereRadius?.as(T.units.Dist.m);
	if (hasOwnField && !(Number.isFinite(magnetopause) && magnetopause > radius)) return;
	const plasmaStrength = sampleParentPlasma(this, simTime, _plasmaFlow, _plasmaFlank);
	if (!hasOwnField && !(plasmaStrength > 0)) return;

	const emission = b3d.auroraEmission ??= getEmission(this);
	const scaleHeight = this.atmosphere.scaleHeight?.as(T.units.Dist.m) ?? 0;
	const scaleHeightRatio = Number.isFinite(scaleHeight) ? scaleHeight / radius : 0;
	let mesh;
	if (hasOwnField) {
		if (!b3d.auroraMesh) {
			b3d.auroraMesh = createOvalMesh(this, magnetopause, scaleHeightRatio, emission);
			b3d.group.add(b3d.auroraMesh);
		}
		mesh = b3d.auroraMesh;
		mesh.scale.setScalar(visualRadius);
		getBodyTiltQuaternion(this, mesh.quaternion);
		const uniforms = mesh.material.uniforms;
		uniforms.uPlasmaStrength.value = plasmaStrength;
		if (plasmaStrength > 0) {
			uniforms.uPlasmaFlow.value.copy(_plasmaFlow)
				.applyQuaternion(_inverseTilt.copy(mesh.quaternion).invert());
		}
	} else {
		if (!b3d.auroraSpotMesh) {
			b3d.auroraSpotMesh = createSpotMesh(emission);
			b3d.group.add(b3d.auroraSpotMesh);
		}
		mesh = b3d.auroraSpotMesh;
		const height = clamp(12 * scaleHeightRatio, 0.012, 0.045);
		mesh.scale.setScalar(visualRadius * (1 + height));
		mesh.material.uniforms.uFlank.value.copy(_plasmaFlank);
	}
	mesh.visible = true;

	const zoomFade = clamp((projectedRadius - MIN_PROJECTED_RADIUS) / (FULL_EFFECT_RADIUS - MIN_PROJECTED_RADIUS), 0, 1);
	const pressureFade = -Math.expm1(-2.5 * pressure);
	const uniforms = mesh.material.uniforms;
	const emissionStrength = hasOwnField ? 1 : 0.6 * plasmaStrength;
	uniforms.uOpacity.value = emission.opacity * zoomFade * pressureFade * emissionStrength;
	uniforms.uPhase.value = (simTime % PHASE_PERIOD_SECONDS) / PHASE_PERIOD_SECONDS * TAU;
	// Fade animation before time warp can turn it into frame-to-frame flicker.
	uniforms.uMotion.value = clamp((1e6 - rend.timeMultiplier) / 8e5, 0, 1);
}
