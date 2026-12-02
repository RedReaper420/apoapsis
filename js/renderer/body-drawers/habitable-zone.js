
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";

let sharedHZGeo = null;
function getHZGeometry() {
	if (!sharedHZGeo) {
		// Inner radius = 0.2 (0.4 AU / 2.0 AU), outer radius = 1.0 (2.0 AU / 2.0 AU)
		sharedHZGeo = new THREE.RingGeometry(0.2, 1.0, 128);
	}
	return sharedHZGeo;
}

const HZ_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>

	varying vec3 vLocalPos;
	void main() {
		vLocalPos = position;
		gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
		#include <logdepthbuf_vertex>
	}
`;

const HZ_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>

	varying vec3 vLocalPos;

	vec3 hsl2rgb(vec3 c) {
		vec3 rgb = clamp(abs(mod(c.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
		return c.z + c.y * (rgb - 0.5) * (1.0 - abs(2.0 * c.z - 1.0));
	}

	void main() {
		#include <logdepthbuf_fragment>
		float r = length(vLocalPos.xy);
		float t = (r - 0.2) / 0.8;
		if (t <= 0.0 || t >= 1.0) discard;

		// Matches original 6-band hsl(t * 300, 100%, 50%) gradient with soft edges
		float hue = (t * 300.0) / 360.0;
		vec3 col = hsl2rgb(vec3(hue, 1.0, 0.5));

		float alpha = 0.15;
		if (t < 0.1667) alpha = mix(0.0, 0.15, t / 0.1667);
		else if (t > 0.8333) alpha = mix(0.075, 0.0, (t - 0.8333) / 0.1667);
		else if (t > 0.6667) alpha = mix(0.15, 0.075, (t - 0.6667) / 0.1667);

		gl_FragColor = vec4(col, alpha);
	}
`;

export default function drawHabitableZone() {
	if (!(this instanceof T.Star))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	if (!rend.setting_showHabitableZone) {
		if (b3d.hzMesh) b3d.hzMesh.visible = false;
		return;
	}

	if (!b3d.hzMesh) {
		const mat = new THREE.ShaderMaterial({
			vertexShader: HZ_VERTEX_SHADER,
			fragmentShader: HZ_FRAGMENT_SHADER,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
			blending: THREE.AdditiveBlending
		});
		const mesh = new THREE.Mesh(getHZGeometry(), mat);
		mesh.renderOrder = 0;
		b3d.hzMesh = mesh;
		b3d.group.add(mesh);
	}

	b3d.hzMesh.visible = true;
	const outerRadius_m = new T.Value(2.0, T.units.Dist.AU).as(T.units.Dist.m) * Math.sqrt(this.luminosity);
	const outerRadius_px = outerRadius_m / rend.metersPerPixel;
	b3d.hzMesh.scale.setScalar(Math.max(0.01, outerRadius_px));
}

