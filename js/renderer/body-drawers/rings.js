
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";

const RING_VERTEX_SHADER = `
	varying vec3 vLocalPos;
	void main() {
		vLocalPos = position;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	}
`;

const RING_FRAGMENT_SHADER = `
	uniform vec3 uBaseColor;
	uniform float uInnerRadius;
	uniform float uOuterRadius;
	uniform float uPlanetRadius;
	uniform bool uEnableLighting;
	uniform vec3 uStarDir;

	varying vec3 vLocalPos;

	float ringProfile(float t) {
		if (t <= 0.0 || t >= 1.0) return 0.0;
		if (t < 0.05) return mix(0.0, 0.6, t / 0.05);
		if (t < 0.40) return mix(0.6, 0.8, (t - 0.05) / 0.35);
		if (t < 0.50) return mix(0.8, 0.1, (t - 0.40) / 0.10);
		if (t < 0.60) return mix(0.1, 0.7, (t - 0.50) / 0.10);
		if (t < 0.95) return mix(0.7, 0.4, (t - 0.60) / 0.35);
		return mix(0.4, 0.0, (t - 0.95) / 0.05);
	}

	void main() {
		float r = length(vLocalPos.xy);
		float t = (r - uInnerRadius) / max(0.0001, uOuterRadius - uInnerRadius);
		if (t <= 0.0 || t >= 1.0) discard;

		float alpha = ringProfile(t);
		// Fine concentric ringlet variation
		alpha *= 0.88 + 0.12 * sin(t * 95.0);

		float shadow = 1.0;
		if (uEnableLighting && length(uStarDir) > 0.01) {
			vec3 sDir = normalize(uStarDir);
			float along = dot(vLocalPos, sDir);
			if (along < 0.0) {
				vec3 perp = vLocalPos - sDir * along;
				float distToAxis = length(perp);
				shadow = mix(0.15, 1.0, smoothstep(uPlanetRadius * 0.85, uPlanetRadius * 1.08, distToAxis));
			}
		}

		gl_FragColor = vec4(uBaseColor * shadow, alpha);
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

		for (const ring of this.rings) {
			const innerM = ring.innerRadius.as(T.units.Dist.m);
			const outerM = ring.outerRadius.as(T.units.Dist.m);
			const ratio = innerM / outerM;

			const geo = new THREE.RingGeometry(ratio, 1.0, 96);
			const mat = new THREE.ShaderMaterial({
				vertexShader: RING_VERTEX_SHADER,
				fragmentShader: RING_FRAGMENT_SHADER,
				transparent: true,
				depthWrite: false,
				side: THREE.DoubleSide,
				blending: THREE.AdditiveBlending,
				uniforms: {
					uBaseColor: { value: new THREE.Vector3(0.8, 0.88, 0.95) },
					uInnerRadius: { value: ratio },
					uOuterRadius: { value: 1.0 },
					uPlanetRadius: { value: 0.4 },
					uEnableLighting: { value: Boolean(rend.setting_enableLighting) },
					uStarDir: { value: new THREE.Vector3(1, 0, 0) }
				}
			});

			const mesh = new THREE.Mesh(geo, mat);
			mesh.renderOrder = 3;
			b3d.ringGroup.add(mesh);
			b3d.ringMeshes.push({ mesh, mat, ring, innerM, outerM });
		}

		b3d.group.add(b3d.ringGroup);
	}

	b3d.ringGroup.visible = true;
	const lighting = rend.setting_enableLighting ? Math.min(1.0, Math.max(0.12, this.sim.lum_avg ?? 1.0)) : 1.0;
	const rPlanetVis = Math.max(0.05, this.sim.radius_vis, this.sim.radius_vis_scaled);
	const star0 = b3d.starLights?.[0];

	for (const item of b3d.ringMeshes) {
		const outerPx = item.outerM / rend.metersPerPixel;
		item.mesh.scale.setScalar(Math.max(0.01, outerPx));

		const albedo = (0.5 * item.ring.albedo + 0.25) * lighting;
		item.mat.uniforms.uBaseColor.value.set(
			(200 * albedo) / 255,
			(220 * albedo) / 255,
			(240 * albedo) / 255
		);
		item.mat.uniforms.uPlanetRadius.value = rPlanetVis / Math.max(0.01, outerPx);
		item.mat.uniforms.uEnableLighting.value = Boolean(rend.setting_enableLighting);
		if (star0) {
			item.mat.uniforms.uStarDir.value.set(star0.dirX, star0.dirY, star0.dirZ);
		}
	}
}

