import * as THREE from "../dependencies/three.module.min.js";

const vertexShader = `
	varying vec3 vDirection;

	void main() {
		vDirection = position;
		// Use only the view rotation so the sky stays at infinity.
		gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
		gl_Position.z = gl_Position.w;
	}
`;

const fragmentShader = `
	uniform sampler2D uStars;
	uniform sampler2D uMirroredStars;
	uniform float uFlicker;
	varying vec3 vDirection;

	vec3 sampleStars(vec2 uv) {
		return mix(texture2D(uStars, uv).rgb, texture2D(uMirroredStars, uv).rgb, uFlicker);
	}

	void main() {
		vec3 direction = normalize(vDirection);
		// Blend the three planar projections where they meet on the sky.
		vec3 weights = pow(abs(direction), vec3(8.0));
		weights /= weights.x + weights.y + weights.z;
		vec3 stars = sampleStars(2.5 * direction.yz + vec2(0.27, 0.61)) * weights.x
			+ sampleStars(2.5 * direction.xz + vec2(0.73, 0.38)) * weights.y
			+ sampleStars(2.5 * direction.xy + vec2(0.46, 0.82)) * weights.z;
		gl_FragColor = vec4(stars * (2.0 / 3.0), 1.0);
	}
`;

export default class Skybox {
	constructor() {
		const loader = new THREE.TextureLoader();
		const stars = loader.load(new URL("../../img/stars.webp", import.meta.url).href);
		const mirroredStars = loader.load(new URL("../../img/stars_mirrored.webp", import.meta.url).href);
		for (const texture of [stars, mirroredStars]) {
			texture.wrapS = THREE.MirroredRepeatWrapping;
			texture.wrapT = THREE.MirroredRepeatWrapping;
		}

		this.material = new THREE.ShaderMaterial({
			uniforms: {
				uStars: { value: stars },
				uMirroredStars: { value: mirroredStars },
				uFlicker: { value: 0 }
			},
			vertexShader,
			fragmentShader,
			side: THREE.BackSide,
			depthTest: false,
			depthWrite: false
		});
		const cube = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), this.material);
		cube.frustumCulled = false;
		this.scene = new THREE.Scene();
		this.scene.add(cube);
	}

	render(renderer, camera, timestamp) {
		const phase = (timestamp % 15000) / 15000;
		this.material.uniforms.uFlicker.value = 1 - Math.abs(2 * phase - 1);
		renderer.render(this.scene, camera);
	}
}
