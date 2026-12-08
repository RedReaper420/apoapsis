
import * as THREE from "../../dependencies/three.module.min.js";
import aleaPRNG from "../../dependencies/aleaPRNG-1.1-mod.js";
import * as T from "../../data/types.js";
import prng from "../../utils/prng.js";
import * as utils from "../../utils/utils.js";
import { WATER_ICE_COLOR } from "../../generators/terrestrial/ocean.js";
import { getBodyTiltQuaternion } from "../body-drawers.js";
import { createSimplexNoise } from "../islands-gen.js";
import { SHADOW_GLSL_UNIFORMS, SHADOW_GLSL_FUNCTIONS, createShadowUniforms } from "./shadows.js";

const _zAxis = new THREE.Vector3(0, 0, 1);
const _qTilt = new THREE.Quaternion();
const _qSpin = new THREE.Quaternion();
const waterIce = utils.parseColor(WATER_ICE_COLOR);
const waterIceColor = new THREE.Vector3(waterIce.r / 255, waterIce.g / 255, waterIce.b / 255);

const SPHERICAL_MASS = 1e-4; // Earth masses
const FULL_DEFORMATION_MASS = 1e-6;

let sharedSphereGeo = null;
function getPlanetGeometry(planet) {
	if (!sharedSphereGeo) {
		sharedSphereGeo = new THREE.SphereGeometry(1, 48, 32);
		// Rotate +90 deg around X so poles align with +Z/-Z and equator lies in XY plane
		sharedSphereGeo.rotateX(Math.PI / 2);
	}

	const mass = planet.mass.as(T.units.Mass.M_Earth);
	if (!(mass < SPHERICAL_MASS)) return sharedSphereGeo;

	// The first decade forms a triaxial ellipsoid. The second adds large-scale relief.
	const decades = Math.log10(SPHERICAL_MASS / Math.max(mass, FULL_DEFORMATION_MASS));
	const ellipsoid = Math.min(1, decades);
	const irregularity = Math.max(0, decades - 1);
	const rng = aleaPRNG(prng.getBaseSeed(), planet.genData?.seed || planet.name, 'asteroid-shape');
	const xScale = 1 + rng.range(0.11, 0.16) * ellipsoid + 0.08 * irregularity;
	const yScale = 1 + rng.range(0.02, 0.06) * ellipsoid + 0.025 * irregularity;
	const axes = new THREE.Vector3(xScale, yScale, 1 / (xScale * yScale));
	const { noise3D } = createSimplexNoise(rng);
	const coarse = 0.045 * ellipsoid + 0.22 * irregularity;
	const medium = 0.018 * ellipsoid + 0.032 * irregularity;
	const fine = 0.008 * ellipsoid + 0.005 * irregularity;
	const relief = (x, y, z) =>
		coarse * noise3D(x * 1.1 + 9.2, y * 1.1, z * 1.1) +
		medium * noise3D(x * 2.7, y * 2.7 + 13.7, z * 2.7) +
		fine * noise3D(x * 5.4, y * 5.4, z * 5.4 + 23.1);

	const geometry = sharedSphereGeo.clone();
	const { position, normal } = geometry.attributes;
	const direction = new THREE.Vector3();
	const gradient = new THREE.Vector3();
	const surface = new THREE.Vector3();
	const step = 0.002;
	for (let i = 0; i < position.count; i++) {
		direction.fromBufferAttribute(position, i).normalize();
		const { x, y, z } = direction;
		const radius = 1 + relief(x, y, z);
		surface.copy(direction).multiplyScalar(radius).multiply(axes);
		position.setXYZ(i, surface.x, surface.y, surface.z);

		// Sample the radial slope in 3D so normals agree across the UV seam and poles.
		gradient.set(
			relief(x + step, y, z) - relief(x - step, y, z),
			relief(x, y + step, z) - relief(x, y - step, z),
			relief(x, y, z + step) - relief(x, y, z - step)
		).divideScalar(2 * step);
		surface.copy(direction).multiplyScalar(radius + gradient.dot(direction)).sub(gradient).divide(axes).normalize();
		normal.setXYZ(i, surface.x, surface.y, surface.z);
	}
	geometry.computeBoundingBox();
	geometry.computeBoundingSphere();
	return geometry;
}

const PLANET_VERTEX_SHADER = `
	#include <common>
	#include <logdepthbuf_pars_vertex>

	varying vec2 vUv;
	varying vec3 vLocalPos;
	varying vec3 vWorldNormal;
	varying vec3 vWorldPoleDir;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	void main() {
		vUv = uv;
		vLocalPos = position;

		mat3 rotMat = mat3(modelMatrix);
		vWorldNormal = normalize(rotMat * normal);
		// Local poles are along +Z/-Z, equator lies in XY plane
		vWorldPoleDir = normalize(rotMat * vec3(0.0, 0.0, 1.0));

		vRelScenePos = rotMat * position;
		vec4 worldPos = modelMatrix * vec4(position, 1.0);
		vViewDir = normalize(cameraPosition - worldPos.xyz);
		gl_Position = projectionMatrix * viewMatrix * worldPos;
		#include <logdepthbuf_vertex>
	}
`;

const PLANET_FRAGMENT_SHADER = `
	#include <logdepthbuf_pars_fragment>

	uniform sampler2D uMap;
	uniform sampler2D uMaterialMap;
	uniform sampler2D uWaterIceMap;
	uniform sampler2D uVolcanicMap;
	uniform vec3 uBaseColor;
	uniform vec3 uOceanColor;
	uniform vec3 uWaterIceColor;
	uniform bool uHasMap;
	uniform bool uHasMaterialMap;
	uniform bool uHasWaterIceMap;
	uniform bool uHasVolcanicMap;
	uniform bool uEnableLighting;
	uniform int uSurfaceMode; // 0 = Terrestrial, 1 = Gas planet
	uniform int uOceanType;   // 0 = Dry, 1 = Liquid, 2 = Ice (frozen), 3 = Lava
	uniform float uEyeballMeltLine;
	uniform float uEyeballVaporLine;
	uniform float uEyeballBasinEdge;
	uniform vec3 uEyeballStarDir;
	uniform vec3 uEyeballLiquidTint;
	uniform vec2 uLavaTemperatureFourth; // Nightside and substellar temperatures raised to the fourth power
	uniform vec2 uLavaPhaseTemperatures;  // Onset of melting and transition to mobile magma
	uniform float uVolcanicActivity;
	uniform float uLandRoughness;
	uniform float uLandMetalness;
	uniform float uBumpStrength;
	uniform float uAtmFactor;
	uniform float uGasBandContrast;
	uniform vec3 uGasHazeColor;
	uniform int uStarCount;
	uniform vec3 uStarDirs[4];
	uniform vec3 uStarColors[4];
	uniform float uStarIntensities[4];
	uniform vec4 uGlowColor;
	${SHADOW_GLSL_UNIFORMS}

	varying vec2 vUv;
	varying vec3 vLocalPos;
	varying vec3 vWorldNormal;
	varying vec3 vWorldPoleDir;
	varying vec3 vViewDir;
	varying vec3 vRelScenePos;

	${SHADOW_GLSL_FUNCTIONS}

	float substellarRegion(float cosZenith, float line, float detail) {
		if (line < 0.0) return 1.0;
		if (line >= 1.0) return 0.0;
		float variation = min(0.05, 0.75 * min(line, 1.0 - line));
		float cutoff = line + (detail - 0.5) * variation;
		float transition = max(0.00001, 0.3 * variation);
		return smoothstep(cutoff - transition, cutoff + transition, cosZenith);
	}

	void applyEyeballClimate(inout vec3 color, inout float wetMask, out float thawed, float detail) {
		// Use the stellar direction before applying lighting or transient shadows.
		float cosZenith = dot(normalize(vRelScenePos), uEyeballStarDir);
		thawed = substellarRegion(cosZenith, uEyeballMeltLine, detail);
		float vapor = substellarRegion(cosZenith, uEyeballVaporLine, detail);
		float remaining = 1.0 - vapor;
		float newBasin = (1.0 - wetMask) * thawed * substellarRegion(cosZenith, uEyeballBasinEdge, detail);
		float terrainShade = 0.82 + 0.34 * detail;
		color *= mix(vec3(1.0), uEyeballLiquidTint, wetMask * thawed * remaining);
		color = mix(color, uBaseColor * terrainShade, wetMask * vapor);
		color = mix(color, uOceanColor * terrainShade, newBasin * remaining);
		wetMask = (wetMask + newBasin) * remaining;
		if (uHasWaterIceMap) {
			float exposedIce = texture2D(uWaterIceMap, vUv).r * (1.0 - wetMask);
			color = mix(color, uWaterIceColor * terrainShade, exposedIce);
			thawed *= wetMask / max(0.001, wetMask + exposedIce);
			wetMask += exposedIce;
		}
	}

	float fissureLine(float field, float width) {
		float signedDistance = field * 2.0 - 1.0;
		float antialias = clamp(fwidth(signedDistance) * 0.65, 0.004, 0.14);
		return 1.0 - smoothstep(max(0.0, width - antialias), width + antialias, abs(signedDistance));
	}

	float volcanicFissures(vec4 detail) {
		float width = mix(0.045, 0.105, uVolcanicActivity);
		float major = fissureLine(detail.g, width);
		float nearMajor = 1.0 - smoothstep(0.10, 0.38, abs(detail.g * 2.0 - 1.0));
		float minor = fissureLine(detail.b, width * 0.60) * nearMajor;
		// Fade unresolved lines before their mip levels converge on the zero contour.
		float detailFade = 1.0 - smoothstep(0.035, 0.11, length(fwidth(vLocalPos)));
		return max(major, 0.75 * minor) * detailFade;
	}

	void applyLavaClimate(inout vec3 color, out float meltMask, out float emissionMask, out float heatFeature, vec4 detail, float fissures) {
		float cosine = clamp(dot(normalize(vRelScenePos), uEyeballStarDir), 0.0, 1.0);
		float temperature = sqrt(sqrt(mix(uLavaTemperatureFourth.x, uLavaTemperatureFourth.y, cosine)));
		float substellarTemperature = sqrt(sqrt(uLavaTemperatureFourth.y));
		float shoreTemperature = clamp(uLavaPhaseTemperatures.y - 32.0 + (detail.r - 0.5) * 410.0,
			uLavaPhaseTemperatures.x + 8.0, substellarTemperature - 12.0);
		float shoreline = temperature - shoreTemperature;
		float shoreWidth = clamp(fwidth(shoreline) * 0.65, 2.5, 12.0);
		meltMask = smoothstep(-shoreWidth, shoreWidth, shoreline);

		float heat = smoothstep(uLavaPhaseTemperatures.x, uLavaPhaseTemperatures.y + 850.0, temperature);
		float plateThreshold = mix(0.40, 0.60, heat);
		float plates = smoothstep(plateThreshold - 0.055, plateThreshold + 0.055, detail.a + (detail.r - 0.5) * 0.26);
		float crust = plates * (1.0 - 0.90 * fissures);
		heatFeature = mix(0.22 + 0.75 * heat, 0.10 + 0.16 * heat, crust);
		emissionMask = meltMask * mix(1.0, 0.13, crust);
		vec3 moltenColor = uOceanColor * mix(0.24, 0.77, heat);
		vec3 crustColor = color * 0.35 + vec3(0.042, 0.027, 0.020);
		color = mix(color, mix(moltenColor, crustColor, crust), meltMask);
	}

	vec3 shadeTerrestrial(
		vec3 surfaceColor,
		vec3 geomNormal,
		vec3 tangent,
		vec3 bitangent,
		vec3 viewDir,
		float ndotv,
		vec2 grad,
		float featureVal,
		float oceanMask,
		float lavaEmissionMask
	) {
		bool hasFluidOrIce = (uOceanType != 0) && (oceanMask > 0.001);
		float effMask = hasFluidOrIce ? oceanMask : 0.0;

		float waterOrIce = (uOceanType == 1 || uOceanType == 2) ? 1.0 : 0.0;
		float liquid = (uOceanType == 1) ? 1.0 : 0.0;
		if (uOceanType != 3 && dot(uEyeballStarDir, uEyeballStarDir) > 0.5) {
			applyEyeballClimate(surfaceColor, effMask, liquid, featureVal);
		}
		float ice = waterOrIce - liquid;

		float oceanBumpScale = 0.35 * (1.0 - waterOrIce) + 0.05 * liquid + 0.45 * ice;
		float localBump = uBumpStrength * mix(1.0, oceanBumpScale, effMask);
		vec3 bumpedNormal = normalize(geomNormal - (tangent * grad.x + bitangent * grad.y) * localBump);
		vec3 oceanNormal = normalize(mix(bumpedNormal, geomNormal, 0.88 * liquid));

		vec3 shaded = surfaceColor;

		if (uEnableLighting) {
			vec3 landDiffuseAccum = vec3(0.09);
			vec3 landSpecAccum = vec3(0.0);
			vec3 oceanDiffuseAccum = vec3(0.09);
			vec3 oceanSpecAccum = vec3(0.0);

			float landShininess = mix(42.0, 8.0, uLandRoughness);
			float landSpecStrength = mix(0.04, 0.28, uLandMetalness) * (1.0 - 0.65 * uLandRoughness);

			float oceanShininess = 20.0 * (1.0 - waterOrIce) + 96.0 * liquid + 36.0 * ice;
			float oceanF0 = 0.03 * (1.0 - waterOrIce) + 0.035 * liquid + 0.055 * ice;
			float oceanSpecStrength = 0.18 * (1.0 - waterOrIce) + 0.75 * liquid + 0.42 * ice;
			float fresnelOcean = oceanF0 + (1.0 - oceanF0) * pow(1.0 - ndotv, 4.0);

			for (int i = 0; i < 4; i++) {
				if (i >= uStarCount) break;
				vec3 lHat = normalize(uStarDirs[i]);
				vec3 starCol = uStarColors[i];
				float starInt = uStarIntensities[i];

				float ndotlGeom = dot(geomNormal, lHat);
				float terminatorGuard = smoothstep(-0.28, 0.15, ndotlGeom);
				if (terminatorGuard <= 0.0001) continue;

				float starVis = evalStarShadow(i, vRelScenePos, lHat, uStarShadowInfo[i]);
				float activeInt = starInt * starVis;

				float ndotlLand = dot(bumpedNormal, lHat);
				float diffLand = smoothstep(-0.20 - 0.08 * uAtmFactor, 0.85, ndotlLand) * terminatorGuard;
				float airlessBoost = mix(pow(max(0.0, diffLand), 0.82), diffLand, uAtmFactor);
				landDiffuseAccum += starCol * (activeInt * airlessBoost);

				vec3 halfVec = normalize(lHat + viewDir);
				float ndothLand = max(0.0, dot(bumpedNormal, halfVec));
				float specLand = pow(ndothLand, landShininess) * landSpecStrength * max(0.0, ndotlLand) * terminatorGuard;
				landSpecAccum += starCol * (activeInt * specLand);

				if (effMask > 0.001) {
					float ndotlOcean = dot(oceanNormal, lHat);
					float diffOcean = smoothstep(-0.22, 0.85, ndotlOcean) * terminatorGuard;

					if (ice > 0.0) {
						float sssWrap = smoothstep(-0.38, 0.35, ndotlGeom) * (1.0 - smoothstep(0.0, 0.55, ndotlGeom));
						vec3 iceSssColor = mix(starCol, vec3(0.65, 0.88, 1.0) * starCol, 0.55);
						oceanDiffuseAccum += iceSssColor * (activeInt * sssWrap * 0.22 * ice);
					}

					oceanDiffuseAccum += starCol * (activeInt * diffOcean);

					float ndothOcean = max(0.0, dot(oceanNormal, halfVec));
					float specCore = pow(ndothOcean, oceanShininess);
					float specBroad = (waterOrIce > 0.0)
						? 0.18 * pow(ndothOcean, oceanShininess * 0.22)
						: 0.0;
					float specFactor = (specCore + specBroad) * oceanSpecStrength * (0.35 + 0.65 * fresnelOcean);
					specFactor *= smoothstep(-0.05, 0.25, ndotlOcean) * terminatorGuard;
					oceanSpecAccum += starCol * (activeInt * specFactor);
				}
			}

			vec3 landLit = surfaceColor * min(vec3(1.35), landDiffuseAccum) + landSpecAccum;
			vec3 oceanLit = surfaceColor * min(vec3(1.35), oceanDiffuseAccum) + oceanSpecAccum;

			if (liquid > 0.0 && effMask > 0.001) {
				vec3 horizonTint = mix(uOceanColor, vec3(0.75, 0.88, 1.0), 0.35);
				oceanLit = mix(oceanLit, horizonTint * min(vec3(1.2), oceanDiffuseAccum), fresnelOcean * 0.22 * liquid);
			}
			if (ice > 0.0 && effMask > 0.001) {
				oceanLit += vec3(0.80, 0.92, 1.0) * min(vec3(1.2), oceanDiffuseAccum) * (fresnelOcean * 0.16 * ice);
			}

			shaded = mix(landLit, oceanLit, effMask);
		}

		if (uOceanType == 3 && lavaEmissionMask > 0.001) {
			float lavaHeat = clamp(featureVal, 0.0, 1.0);
			vec3 hotLavaCol = mix(uOceanColor, vec3(1.0, 0.72, 0.22), pow(lavaHeat, 1.8));
			float lavaGlow = (0.32 + 0.85 * pow(lavaHeat, 1.5)) * lavaEmissionMask;
			shaded = max(shaded, hotLavaCol * lavaGlow) + hotLavaCol * (lavaGlow * 0.35);
		}

		return shaded;
	}

	vec3 shadeGasPlanet(
		vec3 surfaceColor,
		vec3 geomNormal,
		vec3 tangent,
		vec3 bitangent,
		float ndotv,
		vec2 grad,
		float cloudDeck,
		float storm
	) {
		float relief = (0.16 + 0.10 * storm) * uGasBandContrast;
		vec3 cloudNormal = normalize(geomNormal - (tangent * grad.x + bitangent * grad.y) * relief);
		float limbFactor = pow(ndotv, 0.28);
		float limbHaze = pow(1.0 - ndotv, 2.6);

		if (!uEnableLighting) {
			return surfaceColor * (0.82 + 0.20 * limbFactor);
		}

		vec3 gasLightAccum = vec3(0.10);
		vec3 rimScatterAccum = vec3(0.0);

		for (int i = 0; i < 4; i++) {
			if (i >= uStarCount) break;
			vec3 lHat = normalize(uStarDirs[i]);
			vec3 starCol = uStarColors[i];
			float starInt = uStarIntensities[i];

			float ndotl = dot(cloudNormal, lHat);
			float ndotlSphere = dot(geomNormal, lHat);

			float diff = smoothstep(-0.32, 0.82, ndotl) * (0.94 + 0.12 * cloudDeck);
			float starVis = diff > 0.0001
				? evalStarShadow(i, vRelScenePos, lHat, uStarShadowInfo[i])
				: 1.0;
			float activeInt = starInt * starVis;

			gasLightAccum += starCol * (activeInt * diff);
			float crescentMask = smoothstep(-0.15, 0.45, ndotlSphere);
			rimScatterAccum += starCol * (activeInt * crescentMask * limbHaze * 0.24);
		}

		vec3 finalGasLight = min(vec3(1.35), gasLightAccum);
		vec3 limbAdjustedColor = surfaceColor * (0.76 + 0.28 * limbFactor);
		vec3 gasHazeColor = mix(surfaceColor, uGasHazeColor, 0.30);
		return limbAdjustedColor * finalGasLight + gasHazeColor * rimScatterAccum;
	}

	void main() {
		#include <logdepthbuf_fragment>
		vec3 surfaceColor = uHasMap ? texture2D(uMap, vUv).rgb : uBaseColor;
		vec4 matSample = uHasMaterialMap ? texture2D(uMaterialMap, vUv) : vec4(0.5, 0.5, 0.5, 0.0);

		vec3 geomNormal = normalize(vWorldNormal);
		vec3 poleDir = normalize(vWorldPoleDir);
		vec3 viewDir = normalize(vViewDir);
		float ndotv = clamp(dot(geomNormal, viewDir), 0.0, 1.0);

		// Reconstruct spherical tangent frame per-fragment to avoid vertex-interpolation
		// singularities and cancellation at the north/south poles.
		vec3 rawTangent = cross(poleDir, geomNormal);
		float poleSin = length(rawTangent);
		vec3 fallbackAxis = abs(geomNormal.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
		vec3 tangent = (poleSin > 1e-4)
			? (rawTangent / poleSin)
			: normalize(cross(fallbackAxis, geomNormal));
		vec3 bitangent = normalize(cross(geomNormal, tangent));

		// Smoothly fade bump perturbation right at the polar UV singularity
		float poleFade = smoothstep(0.0, 0.08, poleSin);
		vec2 grad = (matSample.rg - 0.5) * 2.0 * poleFade;
		float featureVal = matSample.b;
		float oceanMask = matSample.a;
		float lavaEmissionMask = oceanMask;
		vec4 volcanicDetail = uHasVolcanicMap ? texture2D(uVolcanicMap, vUv) : vec4(0.5);
		float fissures = uHasVolcanicMap ? volcanicFissures(volcanicDetail) : 0.0;
		bool localLava = uLavaTemperatureFourth.y > 0.0;
		if (localLava) applyLavaClimate(surfaceColor, oceanMask, lavaEmissionMask, featureVal, volcanicDetail, fissures);

		vec3 shaded = (uSurfaceMode == 0)
			? shadeTerrestrial(surfaceColor, geomNormal, tangent, bitangent, viewDir, ndotv, grad, featureVal, oceanMask, lavaEmissionMask)
			: shadeGasPlanet(surfaceColor, geomNormal, tangent, bitangent, ndotv, grad, featureVal, matSample.a);

		// Thermal glow for super-hot (>700K) planets and Brown Dwarfs
		if (!localLava && uGlowColor.a > 0.001) {
			float centerFactor = clamp(ndotv, 0.0, 1.0);
			vec3 hotCore = mix(uGlowColor.rgb, vec3(1.0, 0.95, 0.55), pow(centerFactor, 2.0) * 0.6);
			float trans = (uSurfaceMode == 1) ? mix(1.35, 0.55, featureVal) : mix(1.15, 0.80, featureVal);
			float diffuseGlow = mix(1.0, 0.20, smoothstep(0.0, 0.30, uVolcanicActivity));
			shaded += hotCore * (uGlowColor.a * 0.85 * trans * diffuseGlow);
		}

		if (uVolcanicActivity > 0.0 && fissures > 0.0) {
			float activityThreshold = mix(0.64, 0.24, uVolcanicActivity);
			float region = smoothstep(activityThreshold, activityThreshold + 0.11, volcanicDetail.a);
			float glow = fissures * region * smoothstep(0.0, 0.28, uVolcanicActivity);
			vec3 veinColor = mix(vec3(0.72, 0.10, 0.012), vec3(1.0, 0.44, 0.065), uVolcanicActivity);
			shaded = max(shaded, veinColor * glow) + veinColor * (0.24 * glow);
		}

		gl_FragColor = vec4(shaded, 1.0);
	}
`;

/**
 * Resolves shader material constants from physical planet properties.
 * @param {T.Planet} planet
 */
function getPlanetMaterialParams(planet) {
	const isTerrestrial = planet.type === T.planetTypes.Terrestrial;
	const surfaceMode = isTerrestrial ? 0 : 1;

	let oceanType = 0; // 0 = Dry
	if (isTerrestrial && planet.ocean && planet.ocean !== 'Dry' && (planet.oceanCover > 0)) {
		if (planet.ocean === 'Lava') {
			oceanType = 3;
		} else if (planet.ocean.includes('frozen')) {
			oceanType = 2;
		} else {
			oceanType = 1;
		}
	}

	const fIron = planet.core?.composition?.iron ?? 0.2;
	const fIce = planet.core?.composition?.ice ?? 0.0;
	const nonIce = Math.max(0.01, 1.0 - fIce);
	const ironRatio = utils.clamp(fIron / nonIce, 0.0, 1.0);

	const landMetalness = utils.clamp(0.05 + ironRatio * 0.75, 0.0, 0.85);
	const landRoughness = utils.clamp(0.88 - ironRatio * 0.30, 0.45, 0.92);

	let bumpStrength = 0.28;
	if (isTerrestrial && planet.mountainHeight && planet.radius) {
		const mHeight = planet.mountainHeight.as(T.units.Dist.m);
		const pRadius = Math.max(1.0, planet.radius.as(T.units.Dist.m));
		const relRelief = mHeight / pRadius;
		bumpStrength = utils.clamp(0.18 + Math.pow(relRelief * 450.0, 0.45) * 0.35, 0.14, 0.65);
	}

	const atmPress = planet.atmosphere?.pressure?.as(T.units.Press.atm) ?? 0;
	const atmFactor = utils.clamp(1.0 - Math.exp(-atmPress * 1.2), 0.0, 1.0);

	const isIceGiant = planet.type === T.planetTypes.IceGiant || planet.type === T.planetTypes.MiniNeptune;
	const gasBandContrast = isIceGiant ? 0.55 : 1.0;

	return {
		surfaceMode,
		oceanType,
		landRoughness,
		landMetalness,
		bumpStrength,
		atmFactor,
		gasBandContrast
	};
}

function createSurfaceDataTexture({ data, width, height }, format) {
	const texture = new THREE.DataTexture(data, width, height, format);
	texture.wrapS = THREE.RepeatWrapping;
	texture.wrapT = THREE.ClampToEdgeWrapping;
	texture.magFilter = THREE.LinearFilter;
	texture.minFilter = THREE.LinearMipmapLinearFilter;
	texture.generateMipmaps = true;
	texture.flipY = true;
	texture.premultiplyAlpha = false;
	texture.needsUpdate = true;
	return texture;
}

/**
 * Updates or creates the 3D surface mesh for a planet.
 * @param {number} simTime
 */
export default function drawPlanet(simTime = 0) {
	if (!(this instanceof T.Planet))
		return;

	const rend = this.renderer;
	const b3d = rend.getBody3D(this);

	if (!b3d.planetMesh) {
		const eyeballOcean = this.sim.eyeballOcean;
		const lavaClimate = eyeballOcean?.lavaClimate;
		const c = utils.parseColor(this.color);
		const oc = utils.parseColor(eyeballOcean?.liquidColor ?? (this.oceanColor || this.color));
		const liquidTint = new THREE.Vector3(1, 1, 1);
		if (eyeballOcean?.iceColor) {
			// Recolor the ice texture where the ocean is liquid while retaining surface detail.
			const iceColor = utils.parseColor(eyeballOcean.iceColor);
			liquidTint.set(oc.r / iceColor.r, oc.g / iceColor.g, oc.b / iceColor.b);
		}

		let mapTexture = null;
		let materialTexture = null;
		let waterIceTexture = null;
		let volcanicTexture = null;

		if (this.sim.islandMap) {
			mapTexture = new THREE.CanvasTexture(this.sim.islandMap);
			mapTexture.wrapS = THREE.RepeatWrapping;
			mapTexture.wrapT = THREE.ClampToEdgeWrapping;
			mapTexture.needsUpdate = true;

			if (this.sim.islandMap.materialMap) {
				materialTexture = createSurfaceDataTexture(this.sim.islandMap.materialMap, THREE.RGBAFormat);
			}
			if (this.sim.islandMap.waterIceMap) {
				waterIceTexture = createSurfaceDataTexture(this.sim.islandMap.waterIceMap, THREE.RedFormat);
			}
			if (this.sim.islandMap.volcanicMap) {
				volcanicTexture = createSurfaceDataTexture(this.sim.islandMap.volcanicMap, THREE.RGBAFormat);
			}
		}

		const matParams = getPlanetMaterialParams(this);
		const giantHaze = this.sim.islandMap?.giantHaze;
		const gasHazeColor = giantHaze
			? new THREE.Vector3(giantHaze.r / 255, giantHaze.g / 255, giantHaze.b / 255)
			: new THREE.Vector3(0.88, 0.94, 1.0);

		const mat = new THREE.ShaderMaterial({
			vertexShader: PLANET_VERTEX_SHADER,
			fragmentShader: PLANET_FRAGMENT_SHADER,
			uniforms: {
				uMap: { value: mapTexture },
				uMaterialMap: { value: materialTexture },
				uWaterIceMap: { value: waterIceTexture },
				uVolcanicMap: { value: volcanicTexture },
				uBaseColor: { value: new THREE.Vector3(c.r / 255, c.g / 255, c.b / 255) },
				uOceanColor: { value: new THREE.Vector3(oc.r / 255, oc.g / 255, oc.b / 255) },
				uWaterIceColor: { value: waterIceColor },
				uHasMap: { value: Boolean(mapTexture) },
				uHasMaterialMap: { value: Boolean(materialTexture) },
				uHasWaterIceMap: { value: Boolean(waterIceTexture) },
				uHasVolcanicMap: { value: Boolean(volcanicTexture) },
				uEnableLighting: { value: Boolean(rend.setting_enableLighting) },
				uSurfaceMode: { value: matParams.surfaceMode },
				uOceanType: { value: lavaClimate ? 3 : (eyeballOcean ? 2 : matParams.oceanType) },
				uEyeballMeltLine: { value: eyeballOcean?.meltLine ?? 2 },
				uEyeballVaporLine: { value: eyeballOcean?.vaporLine ?? 2 },
				uEyeballBasinEdge: { value: eyeballOcean?.basinEdge ?? 2 },
				uEyeballStarDir: { value: new THREE.Vector3() },
				uEyeballLiquidTint: { value: liquidTint },
				uLavaTemperatureFourth: { value: new THREE.Vector2(lavaClimate?.coldFourth ?? 0, lavaClimate?.hotFourth ?? 0) },
				uLavaPhaseTemperatures: { value: new THREE.Vector2(lavaClimate?.solidus ?? 0, lavaClimate?.flowTemperature ?? 0) },
				uVolcanicActivity: { value: this.sim.volcanicActivity ?? 0 },
				uLandRoughness: { value: matParams.landRoughness },
				uLandMetalness: { value: matParams.landMetalness },
				uBumpStrength: { value: matParams.bumpStrength },
				uAtmFactor: { value: matParams.atmFactor },
				uGasBandContrast: { value: matParams.gasBandContrast },
				uGasHazeColor: { value: gasHazeColor },
				uStarCount: { value: 1 },
				uStarDirs: { value: [new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(1, 0, 0)] },
				uStarColors: { value: [new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1), new THREE.Vector3(1, 1, 1)] },
				uStarIntensities: { value: [1.0, 0.0, 0.0, 0.0] },
				uGlowColor: { value: new THREE.Vector4(0, 0, 0, 0) },
				...createShadowUniforms()
			}
		});

		const geometry = getPlanetGeometry(this);
		const mesh = new THREE.Mesh(geometry, mat);
		mesh.userData.disposeGeometry = geometry !== sharedSphereGeo;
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
