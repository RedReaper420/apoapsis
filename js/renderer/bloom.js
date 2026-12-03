import * as THREE from "../dependencies/three.module.min.js";

const FULLSCREEN_VERTEX_SHADER = `
	varying vec2 vUv;
	void main() {
		vUv = uv;
		gl_Position = vec4(position.xy, 0.0, 1.0);
	}
`;

const BRIGHT_PASS_FRAGMENT_SHADER = `
	uniform sampler2D uTexture;
	uniform float uThreshold;
	uniform float uSoftKnee;
	varying vec2 vUv;

	void main() {
		vec4 texel = texture2D(uTexture, vUv);
		vec3 color = texel.rgb * texel.a;

		float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
		float peak = max(color.r, max(color.g, color.b));
		float brightness = max(lum, peak * 0.92);

		float knee = max(1e-4, uThreshold * uSoftKnee);
		float soft = clamp(brightness - uThreshold + knee, 0.0, 2.0 * knee);
		soft = (soft * soft) / (4.0 * knee);

		float contribution = max(soft, brightness - uThreshold) / max(brightness, 1e-4);
		gl_FragColor = vec4(color * max(0.0, contribution), 1.0);
	}
`;

const BLUR_FRAGMENT_SHADER = `
	uniform sampler2D uTexture;
	uniform vec2 uTexelSize;
	uniform vec2 uDirection;
	varying vec2 vUv;

	void main() {
		vec2 stepDir = uTexelSize * uDirection;
		vec3 sum = texture2D(uTexture, vUv).rgb * 0.2270270270;
		sum += texture2D(uTexture, vUv + stepDir * 1.3846153846).rgb * 0.3162162162;
		sum += texture2D(uTexture, vUv - stepDir * 1.3846153846).rgb * 0.3162162162;
		sum += texture2D(uTexture, vUv + stepDir * 3.2307692308).rgb * 0.0702702703;
		sum += texture2D(uTexture, vUv - stepDir * 3.2307692308).rgb * 0.0702702703;
		gl_FragColor = vec4(sum, 1.0);
	}
`;

const COMPOSITE_FRAGMENT_SHADER = `
	uniform sampler2D uSceneTexture;
	uniform sampler2D uBloomTex0;
	uniform sampler2D uBloomTex1;
	uniform sampler2D uBloomTex2;
	uniform sampler2D uBloomTex3;
	uniform float uStrength;
	varying vec2 vUv;

	void main() {
		vec4 base = texture2D(uSceneTexture, vUv);
		vec3 bloom =
			texture2D(uBloomTex0, vUv).rgb * 1.00 +
			texture2D(uBloomTex1, vUv).rgb * 0.85 +
			texture2D(uBloomTex2, vUv).rgb * 0.65 +
			texture2D(uBloomTex3, vUv).rgb * 0.45;

		bloom *= uStrength * 0.5;

		// Soft-compress bloom peak while preserving its RGB ratio (prevents bloom itself from clipping to white)
		float bloomPeak = max(bloom.r, max(bloom.g, bloom.b));
		if (bloomPeak > 1e-4) {
			float compressedBloomPeak = bloomPeak / (1.0 + bloomPeak * 0.75);
			bloom *= compressedBloomPeak / bloomPeak;
		}

		// Attenuate bloom over already bright surface areas and strip achromatic white veil
		float baseLum = dot(base.rgb, vec3(0.2126, 0.7152, 0.0722));
		float basePeak = max(base.r, max(base.g, base.b));
		float baseBrightness = max(baseLum, basePeak * 0.85) * base.a;

		float highlightMask = 1.0 - smoothstep(0.25, 0.75, baseBrightness);
		float whiteSuppression = 1.0 - smoothstep(0.10, 0.45, baseBrightness);

		float bloomWhite = min(bloom.r, min(bloom.g, bloom.b));
		vec3 bloomChroma = bloom - vec3(bloomWhite);
		vec3 effectiveBloom = (bloomChroma + vec3(bloomWhite * whiteSuppression)) * highlightMask;

		vec3 outRgb = base.rgb + effectiveBloom;

		// Chroma-preserving shoulder so combined channels never clip independently into flat white
		float outPeak = max(outRgb.r, max(outRgb.g, outRgb.b));
		if (outPeak > 1.0) {
			outRgb /= outPeak;
		}

		float bloomAlpha = clamp(max(bloom.r, max(bloom.g, bloom.b)) * 0.85, 0.0, 1.0);
		float outAlpha = clamp(base.a + bloomAlpha * (1.0 - base.a), 0.0, 1.0);
		gl_FragColor = vec4(outRgb, outAlpha);
	}
`;

const MIP_LEVELS = 4;

export default class BloomPipeline {
	constructor(webgl) {
		this.webgl = webgl;
		this.width = 1;
		this.height = 1;

		this.threshold = 0.37;
		this.softKnee = 0.50;
		this.strength = 1.65;

		const isWebGL2 = Boolean(webgl.capabilities?.isWebGL2);
		const maxSamples = webgl.capabilities?.maxSamples ?? 0;
		const msaaSamples = isWebGL2 ? Math.min(4, maxSamples) : 0;

		this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
			minFilter: THREE.LinearFilter,
			magFilter: THREE.LinearFilter,
			format: THREE.RGBAFormat,
			type: THREE.UnsignedByteType,
			depthBuffer: true,
			stencilBuffer: false,
			samples: msaaSamples
		});

		this.mipTargetsH = [];
		this.mipTargetsV = [];

		for (let i = 0; i < MIP_LEVELS; i++) {
			const rtOptions = {
				minFilter: THREE.LinearFilter,
				magFilter: THREE.LinearFilter,
				format: THREE.RGBAFormat,
				type: THREE.UnsignedByteType,
				depthBuffer: false,
				stencilBuffer: false
			};
			this.mipTargetsH.push(new THREE.WebGLRenderTarget(1, 1, rtOptions));
			this.mipTargetsV.push(new THREE.WebGLRenderTarget(1, 1, rtOptions));
		}

		this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
		this.postScene = new THREE.Scene();
		this.quadGeo = new THREE.PlaneGeometry(2, 2);

		this.brightPassMat = new THREE.ShaderMaterial({
			vertexShader: FULLSCREEN_VERTEX_SHADER,
			fragmentShader: BRIGHT_PASS_FRAGMENT_SHADER,
			depthTest: false,
			depthWrite: false,
			uniforms: {
				uTexture: { value: this.sceneTarget.texture },
				uThreshold: { value: this.threshold },
				uSoftKnee: { value: this.softKnee }
			}
		});

		this.blurMat = new THREE.ShaderMaterial({
			vertexShader: FULLSCREEN_VERTEX_SHADER,
			fragmentShader: BLUR_FRAGMENT_SHADER,
			depthTest: false,
			depthWrite: false,
			uniforms: {
				uTexture: { value: null },
				uTexelSize: { value: new THREE.Vector2(1, 1) },
				uDirection: { value: new THREE.Vector2(1, 0) }
			}
		});

		this.compositeMat = new THREE.ShaderMaterial({
			vertexShader: FULLSCREEN_VERTEX_SHADER,
			fragmentShader: COMPOSITE_FRAGMENT_SHADER,
			depthTest: false,
			depthWrite: false,
			// Blend the premultiplied scene and bloom over the skybox in the backbuffer.
			transparent: true,
			premultipliedAlpha: true,
			uniforms: {
				uSceneTexture: { value: this.sceneTarget.texture },
				uBloomTex0: { value: this.mipTargetsV[0].texture },
				uBloomTex1: { value: this.mipTargetsV[1].texture },
				uBloomTex2: { value: this.mipTargetsV[2].texture },
				uBloomTex3: { value: this.mipTargetsV[3].texture },
				uStrength: { value: this.strength }
			}
		});

		this.quadMesh = new THREE.Mesh(this.quadGeo, this.brightPassMat);
		this.quadMesh.frustumCulled = false;
		this.postScene.add(this.quadMesh);
	}

	setSize(width, height, dpr = 1) {
		const pixelWidth = Math.max(1, Math.floor(width * dpr));
		const pixelHeight = Math.max(1, Math.floor(height * dpr));

		if (pixelWidth === this.width && pixelHeight === this.height) {
			return;
		}

		this.width = pixelWidth;
		this.height = pixelHeight;
		this.sceneTarget.setSize(pixelWidth, pixelHeight);

		let mipW = Math.max(1, Math.floor(pixelWidth / 2));
		let mipH = Math.max(1, Math.floor(pixelHeight / 2));

		for (let i = 0; i < MIP_LEVELS; i++) {
			this.mipTargetsH[i].setSize(mipW, mipH);
			this.mipTargetsV[i].setSize(mipW, mipH);
			mipW = Math.max(1, Math.floor(mipW / 2));
			mipH = Math.max(1, Math.floor(mipH / 2));
		}
	}

	render(scene, camera) {
		const renderer = this.webgl;

		renderer.setRenderTarget(this.sceneTarget);
		renderer.clear(true, true, false);
		renderer.render(scene, camera);

		this.brightPassMat.uniforms.uTexture.value = this.sceneTarget.texture;
		this.brightPassMat.uniforms.uThreshold.value = this.threshold;
		this.brightPassMat.uniforms.uSoftKnee.value = this.softKnee;
		this.quadMesh.material = this.brightPassMat;

		renderer.setRenderTarget(this.mipTargetsV[0]);
		renderer.render(this.postScene, this.postCamera);

		this.quadMesh.material = this.blurMat;

		for (let i = 0; i < MIP_LEVELS; i++) {
			const targetH = this.mipTargetsH[i];
			const targetV = this.mipTargetsV[i];
			this.blurMat.uniforms.uTexelSize.value.set(1.0 / targetH.width, 1.0 / targetH.height);

			this.blurMat.uniforms.uTexture.value = (i === 0)
				? targetV.texture
				: this.mipTargetsV[i - 1].texture;
			this.blurMat.uniforms.uDirection.value.set(1.0, 0.0);
			renderer.setRenderTarget(targetH);
			renderer.render(this.postScene, this.postCamera);

			this.blurMat.uniforms.uTexture.value = targetH.texture;
			this.blurMat.uniforms.uDirection.value.set(0.0, 1.0);
			renderer.setRenderTarget(targetV);
			renderer.render(this.postScene, this.postCamera);
		}

		this.compositeMat.uniforms.uSceneTexture.value = this.sceneTarget.texture;
		this.compositeMat.uniforms.uStrength.value = this.strength;
		this.quadMesh.material = this.compositeMat;

		renderer.setRenderTarget(null);
		renderer.render(this.postScene, this.postCamera);
	}
}
