
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";
import { SHADOW_GLSL_UNIFORMS, SHADOW_GLSL_FUNCTIONS, createShadowUniforms, applyShadowUniforms } from "./shadows.js";

const _qTilt = new THREE.Quaternion();

/**
 * Aggregates multiple ring entries of a planet into a single visual ring descriptor
 * with combined mass, mass-weighted ice fraction, and merged radial bounds.
 *
 * @param {Array<T.RingSystem>} rings
 * @returns {{ innerM: number, outerM: number, totalMassMMoon: number, iceFraction: number, opacityScale: number }}
 */
export function getMergedRingVisual(rings) {
	let innerM = Infinity;
	let outerM = 0;
	let totalMassMMoon = 0;
	let iceMassMMoon = 0;

	for (const ring of rings) {
		const rIn = ring.innerRadius.as(T.units.Dist.m);
		const rOut = ring.outerRadius.as(T.units.Dist.m);
		const mass = Math.max(0, ring.originMass?.as(T.units.Mass.M_Moon) ?? 0.1);
		const iceFraction = ring.iceFraction ?? 0.5;

		if (rIn < innerM) innerM = rIn;
		if (rOut > outerM) outerM = rOut;
		totalMassMMoon += mass;
		iceMassMMoon += iceFraction * mass;
	}

	const iceFraction = totalMassMMoon > 0
		? iceMassMMoon / totalMassMMoon
		: (rings[0]?.iceFraction ?? 0.5);

	// Density scaling from total origin mass in M_Moon:
	// ~0.01 M_Moon -> ~0.55, ~0.1 M_Moon -> ~0.73, >= 3 M_Moon -> 1.0
	const normLogMass = utils.clamp((Math.log10(Math.max(1e-4, totalMassMMoon)) + 2.0) / 2.5, 0.0, 1.0);
	const opacityScale = 0.55 + 0.45 * normLogMass;

	return {
		innerM,
		outerM: Math.max(innerM * 1.01, outerM),
		totalMassMMoon,
		iceFraction,
		opacityScale
	};
}

const RING_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>

	varying vec3 vLocalPos;
	varying vec3 vRelScenePos;
	void main() {
		vLocalPos = position;
		vRelScenePos = mat3(modelMatrix) * position;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
		#include <logdepthbuf_vertex>
	}
`;

const RING_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>

	uniform vec3 uBaseColor;
	uniform float uInnerRadius;
	uniform float uOuterRadius;
	uniform float uOpacityScale;
	uniform bool uEnableLighting;
	uniform int uStarCount;
	uniform vec3 uStarDirs[4];
	uniform vec3 uStarColors[4];
	uniform float uStarIntensities[4];
	${SHADOW_GLSL_UNIFORMS}

	varying vec3 vLocalPos;
	varying vec3 vRelScenePos;

	${SHADOW_GLSL_FUNCTIONS}

	float ringProfile(float t) {
		if (t <= 0.0 || t >= 1.0) return 0.0;
		if (t < 0.05) return mix(0.0, 0.75, t / 0.05);
		if (t < 0.40) return mix(0.75, 0.96, (t - 0.05) / 0.35);
		if (t < 0.50) return mix(0.96, 0.15, (t - 0.40) / 0.10);
		if (t < 0.60) return mix(0.15, 0.88, (t - 0.50) / 0.10);
		if (t < 0.95) return mix(0.88, 0.55, (t - 0.60) / 0.35);
		return mix(0.55, 0.0, (t - 0.95) / 0.05);
	}

	void main() {
		#include <logdepthbuf_fragment>
		float r = length(vLocalPos.xy);
		float t = (r - uInnerRadius) / max(0.0001, uOuterRadius - uInnerRadius);
		if (t <= 0.0 || t >= 1.0) discard;

		float alpha = ringProfile(t);
		// Fine concentric ringlet variation
		alpha *= 0.88 + 0.12 * sin(t * 95.0);
		alpha = clamp(alpha * uOpacityScale, 0.0, 0.98);

		vec3 finalLight = vec3(1.0);
		if (uEnableLighting) {
			vec3 accumLight = vec3(0.06);
			for (int i = 0; i < 4; i++) {
				if (i >= uStarCount) break;
				vec3 lHat = normalize(uStarDirs[i]);
				float starVis = evalStarShadow(i, vRelScenePos, lHat, uStarShadowInfo[i]);
				accumLight += uStarColors[i] * (uStarIntensities[i] * starVis);
			}
			finalLight = min(vec3(1.25), accumLight);
		}

		gl_FragColor = vec4(uBaseColor * finalLight, alpha);
	}
`;

export default function drawRings() {
	if (!(this instanceof T.Planet))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	if (this.rings.length === 0 || this.sim.radius_vis < 0.1) {
		if (b3d.ringGroup) b3d.ringGroup.visible = false;
		return;
	}

	if (!b3d.ringGroup) {
		b3d.ringGroup = new THREE.Group();
		b3d.ringMeshes = [];

		const merged = getMergedRingVisual(this.rings);
		const ratio = merged.innerM / merged.outerM;

		const geo = new THREE.RingGeometry(ratio, 1.0, 96);
		const mat = new THREE.ShaderMaterial({
			vertexShader: RING_VERTEX_SHADER,
			fragmentShader: RING_FRAGMENT_SHADER,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.NormalBlending,
			uniforms: {
				uBaseColor: { value: new THREE.Vector3(0.8, 0.88, 0.95) },
				uInnerRadius: { value: ratio },
				uOuterRadius: { value: 1.0 },
				uOpacityScale: { value: merged.opacityScale },
				uEnableLighting: { value: Boolean(rend.setting_enableLighting) },
				uStarCount: { value: 1 },
				uStarDirs: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)] },
				uStarColors: { value: [new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1)] },
				uStarIntensities: { value: [1.0, 0.0, 0.0, 0.0] },
				...createShadowUniforms()
			}
		});

		const mesh = new THREE.Mesh(geo, mat);
		mesh.renderOrder = 3;
		b3d.ringGroup.add(mesh);
		b3d.ringMeshes.push({
			mesh,
			mat,
			innerM: merged.innerM,
			outerM: merged.outerM,
			iceFraction: merged.iceFraction,
			opacityScale: merged.opacityScale
		});

		b3d.group.add(b3d.ringGroup);
	}

	b3d.ringGroup.visible = true;
	getBodyTiltQuaternion(this, _qTilt);
	b3d.ringGroup.quaternion.copy(_qTilt);

	const starData = b3d.starLights || [];

	for (const item of b3d.ringMeshes) {
		const outerPx = item.outerM / rend.metersPerPixel;
		item.mesh.scale.setScalar(Math.max(0.01, outerPx));

		const iceFrac = utils.clamp(item.iceFraction, 0.0, 1.0);
		const brightness = 0.52 + 0.43 * iceFrac;
		const uniforms = item.mat.uniforms;
		uniforms.uBaseColor.value.set(
			(0.88 * (1.0 - iceFrac) + 0.80 * iceFrac) * brightness,
			(0.82 * (1.0 - iceFrac) + 0.90 * iceFrac) * brightness,
			(0.74 * (1.0 - iceFrac) + 0.98 * iceFrac) * brightness
		);
		uniforms.uOpacityScale.value = item.opacityScale;
		uniforms.uEnableLighting.value = Boolean(rend.setting_enableLighting);
		uniforms.uStarCount.value = starData.length;
		for (let i = 0; i < 4; i++) {
			if (i < starData.length) {
				const s = starData[i];
				uniforms.uStarDirs.value[i].set(s.dirX, s.dirY, s.dirZ);
				uniforms.uStarColors.value[i].set(s.r, s.g, s.b);
				uniforms.uStarIntensities.value[i] = s.intensity;
			} else {
				uniforms.uStarIntensities.value[i] = 0;
			}
		}
		applyShadowUniforms(uniforms, b3d.shadowData, true, false);
	}
}
