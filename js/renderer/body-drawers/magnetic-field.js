
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";

const MAGNETOPAUSE_CURVATURE = 2.5;
const MAGNETOPAUSE_TAIL_END = 2.8;
const FIELD_MAX_RADIUS = 2.4;

const _xAxis = new THREE.Vector3(1, 0, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);
const _tailDirection = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _worldToField = new THREE.Quaternion();

let sharedFieldGeometry;
let sharedMagnetopauseGeometry;

function createFieldGeometry() {
	const longitudeCount = 12;
	const steps = 64;
	const positions = [];
	const shellFractions = [];
	const indices = [];

	for (const shellFraction of [0.26, 0.53, 0.87]) {
		for (let i = 0; i < longitudeCount; i++) {
			const longitude = 2 * Math.PI * i / longitudeCount;
			const x = Math.cos(longitude);
			const y = Math.sin(longitude);
			const start = positions.length / 3;

			// Each meridian starts at the north pole and joins the same south pole.
			positions.push(0, 0, 1);
			shellFractions.push(shellFraction);
			for (let j = 1; j < steps; j++) {
				const theta = Math.PI * j / steps;
				const sinTheta = Math.sin(theta);
				positions.push(x * sinTheta, y * sinTheta, Math.cos(theta));
				shellFractions.push(shellFraction);
			}
			positions.push(0, 0, -1);
			shellFractions.push(shellFraction);
			for (let j = 0; j < steps; j++) {
				indices.push(start + j, start + j + 1);
			}
		}
	}

	const geometry = new THREE.BufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
	geometry.setAttribute('shellFraction', new THREE.Float32BufferAttribute(shellFractions, 1));
	geometry.setIndex(indices);
	// Account for the radial displacement in the vertex shader when frustum culling.
	geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), FIELD_MAX_RADIUS);
	return geometry;
}

function createMagnetopauseGeometry() {
	const profile = [];
	const steps = 48;
	const rimRadius = Math.sqrt(MAGNETOPAUSE_CURVATURE * (MAGNETOPAUSE_TAIL_END + 1));
	for (let i = 0; i <= steps; i++) {
		const radius = rimRadius * i / steps;
		profile.push(new THREE.Vector2(radius, radius ** 2 / MAGNETOPAUSE_CURVATURE - 1));
	}
	return new THREE.LatheGeometry(profile, 64).rotateZ(-Math.PI / 2);
}

function createMagnetosphere() {
	sharedFieldGeometry ??= createFieldGeometry();
	sharedMagnetopauseGeometry ??= createMagnetopauseGeometry();

	const boundary = new THREE.Mesh(sharedMagnetopauseGeometry, new THREE.ShaderMaterial({
		uniforms: {
			uColor: { value: new THREE.Color(0x65eaff) }
		},
		vertexShader: /* glsl */ `
			#include <common>
			#include <logdepthbuf_pars_vertex>
			varying vec3 vViewPosition;
			varying vec3 vViewNormal;
			varying float vTail;

			void main() {
				vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
				vViewPosition = mvPosition.xyz;
				vViewNormal = normalMatrix * normal;
				vTail = uv.y;
				gl_Position = projectionMatrix * mvPosition;
				#include <logdepthbuf_vertex>
			}
		`,
		fragmentShader: /* glsl */ `
			#include <logdepthbuf_pars_fragment>
			uniform vec3 uColor;
			varying vec3 vViewPosition;
			varying vec3 vViewNormal;
			varying float vTail;

			void main() {
				#include <logdepthbuf_fragment>
				vec3 view = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(-vViewPosition);
				float rim = 1.0 - min(1.0, abs(dot(normalize(vViewNormal), view)));
				float fade = 1.0 - smoothstep(0.72, 1.0, vTail);
				gl_FragColor = vec4(uColor, (0.055 + 0.18 * rim * rim) * fade);
				#include <colorspace_fragment>
			}
		`,
		side: THREE.DoubleSide,
		forceSinglePass: true,
		transparent: true,
		depthWrite: false
	}));

	const lines = new THREE.LineSegments(sharedFieldGeometry, new THREE.ShaderMaterial({
		uniforms: {
			uColor: { value: new THREE.Color(0x49baff) },
			uPlanetRadius: { value: 0 },
			uTailDirection: { value: new THREE.Vector3(1, 0, 0) }
		},
		vertexShader: /* glsl */ `
			#include <common>
			#include <logdepthbuf_pars_vertex>
			uniform float uPlanetRadius;
			uniform vec3 uTailDirection;
			attribute float shellFraction;
			varying float vOpacity;

			void main() {
				// Sweep the loops downstream while keeping both polar endpoints fixed.
				float sinTheta2 = dot(position.xy, position.xy);
				vec3 direction = normalize(position + 0.24 * sinTheta2 * uTailDirection);

				// Intersect the ray with x = -1 + rho^2 / curvature in the flow frame.
				float mu = clamp(dot(direction, uTailDirection), -1.0, 1.0);
				float a = (1.0 - mu * mu) / ${MAGNETOPAUSE_CURVATURE};
				float denominator = sqrt(mu * mu + 4.0 * a) - mu;
				float limit = 2.0 / max(2.0 / ${FIELD_MAX_RADIUS}, denominator);

				// The dipole's sin^2(theta) envelope starts and ends at the planet surface.
				float radius = uPlanetRadius + (limit - uPlanetRadius) * shellFraction * sinTheta2;
				vOpacity = mix(0.13, 0.42, sqrt(sinTheta2));
				gl_Position = projectionMatrix * modelViewMatrix * vec4(direction * radius, 1.0);
				#include <logdepthbuf_vertex>
			}
		`,
		fragmentShader: /* glsl */ `
			#include <logdepthbuf_pars_fragment>
			uniform vec3 uColor;
			varying float vOpacity;

			void main() {
				#include <logdepthbuf_fragment>
				gl_FragColor = vec4(uColor, vOpacity);
				#include <colorspace_fragment>
			}
		`,
		transparent: true,
		depthWrite: false
	}));
	lines.renderOrder = 1;

	const group = new THREE.Group();
	group.add(boundary, lines);
	return { group, boundary, lines };
}

function getTailDirection(body) {
	const starPos = body.genData.parentStar.position.absolute;
	const myPos = body.position.absolute;
	const parent = body.parentBody;

	if (parent instanceof T.Planet && parent.magneticField > 0 &&
		parent.magnetosphereRadius.as(T.units.Dist.m) > body.sma.as(T.units.Dist.m)) {
		const parentPos = parent.position.absolute;
		const orbitNormal = utils.getOrbitNormal(body);
		_tailDirection.set(parentPos.x - myPos.x, parentPos.y - myPos.y, (parentPos.z ?? 0) - (myPos.z ?? 0));
		// In the parent's magnetosphere, the nose faces forward along the moon's orbit.
		_tailDirection.crossVectors(orbitNormal, _tailDirection);
		return _tailDirection.multiplyScalar(body.genData.retrograde ? -1 : 1);
	}

	return _tailDirection.set(myPos.x - starPos.x, myPos.y - starPos.y, (myPos.z ?? 0) - (starPos.z ?? 0));
}

export default function drawMagneticField() {
	if (!(this instanceof T.Planet)) return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);
	const magnetopauseRadius = this.magnetosphereRadius?.as(T.units.Dist.m) / rend.metersPerPixel;
	const visible = rend.setting_showMagnetospheres && this.sim.radius_vis >= 0.1 &&
		this.magneticField > 0 && Number.isFinite(magnetopauseRadius) && magnetopauseRadius > 0;
	if (!visible) {
		if (b3d.magnetosphere) b3d.magnetosphere.group.visible = false;
		return;
	}

	if (!b3d.magnetosphere) {
		b3d.magnetosphere = createMagnetosphere();
		b3d.group.add(b3d.magnetosphere.group);
	}

	const { group, boundary, lines } = b3d.magnetosphere;
	const visualRadius = Math.max(this.sim.radius_vis, this.sim.radius_vis_scaled);
	const standoffDistance = Math.max(magnetopauseRadius, visualRadius);
	group.visible = true;
	group.scale.setScalar(standoffDistance);
	lines.material.uniforms.uPlanetRadius.value = visualRadius / standoffDistance;

	const tail = getTailDirection(this);
	if (tail.lengthSq() > 1e-12) tail.normalize();
	else tail.copy(_xAxis);
	boundary.quaternion.setFromUnitVectors(_xAxis, tail);

	const pole = utils.getEquatorialNormal(this);
	_pole.set(pole.x, pole.y, pole.z);
	lines.quaternion.setFromUnitVectors(_zAxis, _pole);
	_worldToField.copy(lines.quaternion).invert();
	lines.material.uniforms.uTailDirection.value.copy(tail).applyQuaternion(_worldToField);
}
