
import * as THREE from "../../dependencies/three.module.min.js";
import * as T from "../../data/types.js";
import * as utils from "../../utils/utils.js";

export const MAX_STARS = 4;
export const MAX_SPHERE_SHADOWS = 12;
export const MAX_RING_SHADOWS = 4;

export const SHADOW_GLSL_UNIFORMS = `
	uniform vec4 uStarShadowInfo[4];
	uniform int uSphOccCount;
	uniform vec4 uSphOccA[12];
	uniform vec4 uSphOccB[12];
	uniform int uRingOccCount;
	uniform vec4 uRingOccA[4];
	uniform vec4 uRingOccB[4];
	uniform vec4 uRingOccC[4];
	uniform bool uAllowSelfSphereShadow;
	uniform bool uAllowSelfRingShadow;
`;

export const SHADOW_GLSL_FUNCTIONS = `
	const float SHADOW_PI = 3.141592653589793;

	float evalDiscVisibility(float r1, float r2, float d) {
		if (r1 <= 1e-8) return 1.0;
		if (d >= r1 + r2) return 1.0;

		float k = r2 / r1;
		float u = d / r1;

		if (u <= k - 1.0) {
			return 0.0;
		}
		if (u <= 1.0 - k) {
			return clamp(1.0 - k * k, 0.0, 1.0);
		}
		if (u <= 1e-6) {
			return clamp(1.0 - k * k, 0.0, 1.0);
		}

		if (k > 50.0) {
			float x = clamp(u - k, -1.0, 1.0);
			float cov = (acos(x) - x * sqrt(max(0.0, 1.0 - x * x))) / SHADOW_PI;
			return clamp(1.0 - cov, 0.0, 1.0);
		}
		if (k < 0.02) {
			float x = clamp(u - 1.0, -k, k) / max(1e-8, k);
			float halfCov = (acos(x) - x * sqrt(max(0.0, 1.0 - x * x))) / SHADOW_PI;
			return clamp(1.0 - (k * k) * halfCov, 0.0, 1.0);
		}

		float u2mk2 = (u - k) * (u + k);
		float cosA = clamp((1.0 + u2mk2) / (2.0 * max(1e-6, u)), -1.0, 1.0);
		float cosB = clamp((u * u + k * k - 1.0) / (2.0 * max(1e-6, u * k)), -1.0, 1.0);

		float triSq = max(0.0, (-u + 1.0 + k) * (u + 1.0 - k) * (u - 1.0 + k) * (u + 1.0 + k));
		float overlap = acos(cosA) + k * k * acos(cosB) - 0.5 * sqrt(triSq);
		float cov = overlap / SHADOW_PI;
		return clamp(1.0 - cov, 0.0, 1.0);
	}

	float evalSphereOcclusion(
		vec3 relPos,
		vec3 lHat,
		float starAngSin,
		float starInvDist,
		vec4 occA,
		vec4 occB
	) {
		vec3 oPerp = occA.xyz;
		float rOcc = occA.w;
		float oPar = occB.x;
		float oneMinusAlphaO = occB.y;

		float pPar = dot(relPos, lHat);
		vec3 pPerp = relPos - lHat * pPar;

		float alphaP = pPar * starInvDist;
		float oneMinusAlphaP = max(1e-5, 1.0 - alphaP);
		float oneMinusTau = oneMinusAlphaO / oneMinusAlphaP;

		vec3 pPerpNorm = pPerp * starInvDist;
		float sScale = sqrt(oneMinusAlphaP * oneMinusAlphaP + dot(pPerpNorm, pPerpNorm));

		float dz = oPar - pPar;
		vec3 dPerpVec = oPerp - pPerp;
		float dOSq = dz * dz + dot(dPerpVec, dPerpVec);
		float dO = sqrt(max(1e-10, dOSq));

		float forwardDot = dz * oneMinusAlphaP - dot(dPerpVec, pPerpNorm);
		if (forwardDot <= 0.0) return 1.0;

		if (dO <= rOcc) return 0.0;

		vec3 delta = oPerp - oneMinusTau * pPerp;
		float deltaDotP = dot(delta, pPerpNorm) / max(1e-5, sScale);
		float dPerpLine = sqrt(max(0.0, dot(delta, delta) - deltaDotP * deltaDotP));

		float thetaSep = asin(clamp(dPerpLine / max(1e-6, dO * sScale), 0.0, 1.0));
		float thetaOcc = asin(clamp(rOcc / dO, 0.0, 1.0));
		float thetaStar = asin(clamp(starAngSin / max(1e-5, sScale), 0.0, 1.0));

		return evalDiscVisibility(thetaStar, thetaOcc, thetaSep);
	}

	float evalRingProfileShadow(float t) {
		if (t <= 0.0 || t >= 1.0) return 0.0;
		if (t < 0.05) return mix(0.0, 0.75, t / 0.05);
		if (t < 0.40) return mix(0.75, 0.96, (t - 0.05) / 0.35);
		if (t < 0.50) return mix(0.96, 0.15, (t - 0.40) / 0.10);
		if (t < 0.60) return mix(0.15, 0.88, (t - 0.50) / 0.10);
		if (t < 0.95) return mix(0.88, 0.55, (t - 0.60) / 0.35);
		return mix(0.55, 0.0, (t - 0.95) / 0.05);
	}

	float evalRingOcclusion(
		vec3 relPos,
		vec3 lHat,
		float starAngSin,
		float starInvDist,
		vec4 ringA,
		vec4 ringB,
		float strength
	) {
		vec3 cRel = ringA.xyz;
		float rInner = ringA.w;
		vec3 n = normalize(ringB.xyz);
		float rOuter = ringB.w;

		vec3 sDir = normalize(lHat - relPos * starInvDist);
		float thetaStar = asin(clamp(starAngSin, 0.0, 1.0));

		vec3 pFromC = relPos - cRel;
		float h = -dot(pFromC, n);

		float sDotN = dot(sDir, n);
		if (h * sDotN <= 0.0 && abs(sDotN) > sin(thetaStar)) {
			return 1.0;
		}

		vec3 pPlane = pFromC - n * dot(pFromC, n);
		vec3 rHit0 = pPlane;
		if (h * sDotN > 0.0 && abs(sDotN) > 1e-4) {
			float t0 = h / sDotN;
			vec3 hit = pFromC + sDir * t0;
			if (length(hit) > 1e-4) rHit0 = hit;
		}
		vec3 fallbackAxis = abs(n.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
		vec3 eR = length(rHit0) > 1e-4 ? normalize(rHit0) : normalize(cross(n, fallbackAxis));

		vec3 wSafe = sDotN * eR - dot(eR, sDir) * n;
		vec3 uRaw = length(wSafe) > 1e-4 ? wSafe : (n - sDir * sDotN);
		uRaw = uRaw - sDir * dot(uRaw, sDir);
		vec3 uDir = length(uRaw) > 1e-5 ? normalize(uRaw) : normalize(cross(sDir, fallbackAxis));

		float blocked = 0.0;
		float totalW = 0.0;
		for (int i = 0; i < 9; i++) {
			float x = (float(i) - 4.0) / 4.5;
			float w = sqrt(max(0.0, 1.0 - x * x));
			totalW += w;

			float ang = thetaStar * x;
			vec3 sK = cos(ang) * sDir + sin(ang) * uDir;
			float sKn = dot(sK, n);

			if (h * sKn > 0.0 && abs(sKn) > 1e-6) {
				float tK = h / sKn;
				vec3 hitK = pFromC + sK * tK;
				float rK = length(hitK);
				if (rK > rInner && rK < rOuter) {
					float rt = (rK - rInner) / max(1e-5, rOuter - rInner);
					float prof = evalRingProfileShadow(rt);
					prof *= 0.92 + 0.08 * sin(rt * 95.0);
					blocked += w * clamp(prof * strength, 0.0, 0.96);
				}
			}
		}

		float occFrac = totalW > 0.0 ? blocked / totalW : 0.0;
		return clamp(1.0 - occFrac, 0.0, 1.0);
	}

	float evalStarShadow(int starIdx, vec3 relPos, vec3 lHat, vec4 starShadowInfo) {
		float starAngSin = starShadowInfo.x;
		float starInvDist = starShadowInfo.y;
		float vis = 1.0;

		for (int k = 0; k < 12; k++) {
			if (k >= uSphOccCount) break;
			int occStarIdx = int(uSphOccB[k].z + 0.5);
			if (occStarIdx != starIdx) continue;
			float packedW = uSphOccB[k].w;
			float isSelfFlag = packedW < 0.0 ? 1.0 : 0.0;
			if (!uAllowSelfSphereShadow && isSelfFlag > 0.5) continue;

			float effAngSin = abs(packedW);
			vis *= evalSphereOcclusion(relPos, lHat, effAngSin, starInvDist, uSphOccA[k], uSphOccB[k]);
			if (vis <= 0.001) return 0.0;
		}

		for (int m = 0; m < 4; m++) {
			if (m >= uRingOccCount) break;
			int ringStarIdx = int(uRingOccC[m].x + 0.5);
			if (ringStarIdx != starIdx) continue;
			float packedRingZ = uRingOccC[m].z;
			float isSelfRing = packedRingZ < 0.0 ? 1.0 : 0.0;
			if (!uAllowSelfRingShadow && isSelfRing > 0.5) continue;

			float effRingAngSin = abs(packedRingZ) > 1e-8 ? abs(packedRingZ) : starAngSin;
			vis *= evalRingOcclusion(relPos, lHat, effRingAngSin, starInvDist, uRingOccA[m], uRingOccB[m], uRingOccC[m].y);
			if (vis <= 0.001) return 0.0;
		}

		return vis;
	}
`;

export function createShadowUniforms() {
	const starShadowInfo = [];
	for (let i = 0; i < MAX_STARS; i++) starShadowInfo.push(new THREE.Vector4(0, 0, 0, 0));

	const sphOccA = [];
	const sphOccB = [];
	for (let i = 0; i < MAX_SPHERE_SHADOWS; i++) {
		sphOccA.push(new THREE.Vector4(0, 0, 0, 0));
		sphOccB.push(new THREE.Vector4(0, 0, 0, 0));
	}

	const ringOccA = [];
	const ringOccB = [];
	const ringOccC = [];
	for (let i = 0; i < MAX_RING_SHADOWS; i++) {
		ringOccA.push(new THREE.Vector4(0, 0, 0, 0));
		ringOccB.push(new THREE.Vector4(0, 0, 1, 0));
		ringOccC.push(new THREE.Vector4(0, 0, 0, 0));
	}

	return {
		uStarShadowInfo: { value: starShadowInfo },
		uSphOccCount: { value: 0 },
		uSphOccA: { value: sphOccA },
		uSphOccB: { value: sphOccB },
		uRingOccCount: { value: 0 },
		uRingOccA: { value: ringOccA },
		uRingOccB: { value: ringOccB },
		uRingOccC: { value: ringOccC },
		uAllowSelfSphereShadow: { value: false },
		uAllowSelfRingShadow: { value: true }
	};
}

function getPlanetaryRoot(body) {
	let cur = body;
	while (cur && cur.parentBody) {
		if (cur.parentBody instanceof T.Star || cur.parentBody instanceof T.BinaryStar) {
			return cur;
		}
		cur = cur.parentBody;
	}
	return cur;
}

/**
 * Computes precision-safe geometric shadow descriptors for a receiving planet/moon
 * across all illuminating stars, checking all physical bodies and rings in the system.
 *
 * @param {T.Planet} receiver
 * @param {Array<{star: T.Star, dirX: number, dirY: number, dirZ: number, distMeters: number, intensity: number}>} starLights
 * @param {Object} rend
 */
export function computeShadowData(receiver, starLights, rend) {
	const mpp = rend.metersPerPixel || 1;
	const recvPos = receiver.position.absolute;
	const recvZ = recvPos.z ?? 0;

	const recvVisR = Math.max(0.05, receiver.sim.radius_vis, receiver.sim.radius_vis_scaled);
	let recvBoundScene = recvVisR;

	const atmPress = receiver.atmosphere?.pressure?.as(T.units.Press.atm) ?? 0;
	if (rend.setting_showAtmospheres && receiver.sim.radius_vis >= 0.1 && atmPress >= 0.001) {
		const rAtm = Math.max(recvVisR * 1.03, receiver.sim.radius_atm_vis);
		if (rAtm > recvBoundScene) recvBoundScene = rAtm;
	}

	const hasVisibleRings = receiver.rings.length > 0 && receiver.sim.radius_vis >= 0.1;
	if (hasVisibleRings) {
		for (const ring of receiver.rings) {
			const outerPx = ring.outerRadius.as(T.units.Dist.m) / mpp;
			if (outerPx > recvBoundScene) recvBoundScene = outerPx;
		}
	}

	const recvBoundMeters = recvBoundScene * mpp;
	const recvRoot = getPlanetaryRoot(receiver);

	const starInfo = [];
	const sphereCandidates = [];
	const ringCandidates = [];

	const bodies = rend.bodyList || [];

	for (let sIdx = 0; sIdx < starLights.length && sIdx < MAX_STARS; sIdx++) {
		const sLight = starLights[sIdx];
		const star = sLight.star;
		const dL_m = sLight.distMeters;
		if (!(dL_m > 0)) {
			starInfo.push({ angSin: 0, invDist: 0 });
			continue;
		}

		const lHatX = sLight.dirX;
		const lHatY = sLight.dirY;
		const lHatZ = sLight.dirZ;
		const dL_scene = dL_m / mpp;
		const rStar_m = star.sim.radius;

		starInfo.push({
			angSin: Math.min(1.0, rStar_m / dL_m),
			invDist: 1.0 / dL_scene
		});

		for (let b = 0; b < bodies.length; b++) {
			const occ = bodies[b];
			if (occ instanceof T.Binary) continue;
			if (occ === star) continue;

			const isSelf = occ === receiver;
			if (isSelf && !hasVisibleRings) continue;

			const occPos = occ.position?.absolute;
			if (!occPos) continue;

			const ox = occPos.x - recvPos.x;
			const oy = occPos.y - recvPos.y;
			const oz = (occPos.z ?? 0) - recvZ;

			const oPar_m = ox * lHatX + oy * lHatY + oz * lHatZ;
			if (oPar_m >= dL_m) continue;

			const oPerpX_m = ox - oPar_m * lHatX;
			const oPerpY_m = oy - oPar_m * lHatY;
			const oPerpZ_m = oz - oPar_m * lHatZ;
			const oPerpDist_m = Math.hypot(oPerpX_m, oPerpY_m, oPerpZ_m);

			const sameFamily = isSelf || (getPlanetaryRoot(occ) === recvRoot);
			const occHasRings = occ instanceof T.Planet && occ.rings.length > 0 && occ.sim.radius_vis >= 0.1;

			let rOcc_m;
			if (occ instanceof T.Star) {
				rOcc_m = occ.sim.radius;
			} else if (sameFamily) {
				const occVisR = Math.max(0.05, occ.sim.radius_vis, occ.sim.radius_vis_scaled);
				rOcc_m = occVisR * mpp;
			} else {
				rOcc_m = occ.sim.radius;
			}

			// Visual scale factor for star angular size when bodies in the local planetary
			// system are visually enlarged (setting_applyScaling while zoomed out).
			const starScaleFactor = sameFamily
				? Math.max(1.0, rOcc_m / Math.max(1.0, occ.sim.radius))
				: 1.0;
			const effStarR_m = rStar_m * starScaleFactor;

			// Sphere occluder test
			if (oPar_m + rOcc_m > -recvBoundMeters) {
				const dFromOcc = Math.max(0, oPar_m + recvBoundMeters);
				const denom = Math.max(1.0, dL_m - oPar_m);
				const rPen_m = rOcc_m + dFromOcc * ((rOcc_m + effStarR_m) / denom);

				if (oPerpDist_m <= rPen_m + recvBoundMeters) {
					const dOccMin_m = Math.max(
						rOcc_m,
						Math.hypot(Math.max(0, oPar_m - recvBoundMeters), Math.max(0, oPerpDist_m - recvBoundMeters))
					);
					const angOccMax = rOcc_m / dOccMin_m;
					const angStarEff = effStarR_m / (dL_m + recvBoundMeters);
					const depthRatio = angStarEff > 0 ? Math.min(1.0, (angOccMax / angStarEff) ** 2) : 1.0;

					if (depthRatio >= 0.004 || isSelf) {
						sphereCandidates.push({
							score: isSelf ? 10.0 : depthRatio * (sLight.intensity + 0.1),
							oPerpX: oPerpX_m / mpp,
							oPerpY: oPerpY_m / mpp,
							oPerpZ: oPerpZ_m / mpp,
							rOcc: rOcc_m / mpp,
							oPar: oPar_m / mpp,
							oneMinusAlphaO: (dL_m - oPar_m) / dL_m,
							starIdx: sIdx,
							isSelf: isSelf ? 1.0 : 0.0,
							starAngSin: Math.min(1.0, effStarR_m / dL_m)
						});
					}
				}
			}

			if (sameFamily && occHasRings) {
				let innerM = Infinity;
				let outerM = 0;
				let totalMassMMoon = 0;

				for (const ring of occ.rings) {
					const rIn = ring.innerRadius.as(T.units.Dist.m);
					const rOut = ring.outerRadius.as(T.units.Dist.m);
					const mass = Math.max(0, ring.originMass?.as(T.units.Mass.M_Moon) ?? 0.1);
					if (rIn < innerM) innerM = rIn;
					if (rOut > outerM) outerM = rOut;
					totalMassMMoon += mass;
				}
				outerM = Math.max(innerM * 1.01, outerM);

				if (oPar_m + outerM > -recvBoundMeters) {
					const dFromRing = Math.max(0, oPar_m + recvBoundMeters);
					const denom = Math.max(1.0, dL_m - oPar_m);
					const rPenRing_m = outerM + dFromRing * ((outerM + effStarR_m) / denom);

					if (oPerpDist_m <= rPenRing_m + recvBoundMeters) {
						const normLogMass = utils.clamp((Math.log10(Math.max(1e-4, totalMassMMoon)) + 2.0) / 2.5, 0.0, 1.0);
						const opacityScale = 0.55 + 0.45 * normLogMass;
						const strength = utils.clamp(opacityScale, 0.50, 0.96);
						const rotAxis = occ.rotationAxis;
						ringCandidates.push({
							score: isSelf ? 10.0 : (sLight.intensity + 0.1),
							cX: ox / mpp,
							cY: oy / mpp,
							cZ: oz / mpp,
							rInner: innerM / mpp,
							nX: rotAxis?.x ?? 0,
							nY: rotAxis?.y ?? 0,
							nZ: rotAxis?.z ?? 1,
							rOuter: outerM / mpp,
							starIdx: sIdx,
							strength,
							isSelf: isSelf ? 1.0 : 0.0,
							starAngSin: Math.min(1.0, effStarR_m / dL_m)
						});
					}
				}
			}
		}
	}

	if (sphereCandidates.length > MAX_SPHERE_SHADOWS) {
		sphereCandidates.sort((a, b) => b.score - a.score);
		sphereCandidates.length = MAX_SPHERE_SHADOWS;
	}
	if (ringCandidates.length > MAX_RING_SHADOWS) {
		ringCandidates.sort((a, b) => b.score - a.score);
		ringCandidates.length = MAX_RING_SHADOWS;
	}

	return {
		starInfo,
		spheres: sphereCandidates,
		rings: ringCandidates
	};
}

export function applyShadowUniforms(uniforms, shadowData, allowSelfSphere, allowSelfRing) {
	uniforms.uAllowSelfSphereShadow.value = allowSelfSphere;
	uniforms.uAllowSelfRingShadow.value = allowSelfRing;

	if (!shadowData) {
		uniforms.uSphOccCount.value = 0;
		uniforms.uRingOccCount.value = 0;
		return;
	}

	const starInfo = shadowData.starInfo;
	for (let i = 0; i < MAX_STARS; i++) {
		if (i < starInfo.length) {
			uniforms.uStarShadowInfo.value[i].set(starInfo[i].angSin, starInfo[i].invDist, 0, 0);
		} else {
			uniforms.uStarShadowInfo.value[i].set(0, 0, 0, 0);
		}
	}

	const spheres = shadowData.spheres;
	uniforms.uSphOccCount.value = spheres.length;
	for (let i = 0; i < spheres.length; i++) {
		const s = spheres[i];
		const packedAng = Math.max(1e-7, s.starAngSin || 1e-7) * (s.isSelf > 0.5 ? -1.0 : 1.0);
		uniforms.uSphOccA.value[i].set(s.oPerpX, s.oPerpY, s.oPerpZ, s.rOcc);
		uniforms.uSphOccB.value[i].set(s.oPar, s.oneMinusAlphaO, s.starIdx, packedAng);
	}

	const rings = shadowData.rings;
	uniforms.uRingOccCount.value = rings.length;
	for (let i = 0; i < rings.length; i++) {
		const r = rings[i];
		const packedAng = Math.max(1e-7, r.starAngSin || 1e-7) * (r.isSelf > 0.5 ? -1.0 : 1.0);
		uniforms.uRingOccA.value[i].set(r.cX, r.cY, r.cZ, r.rInner);
		uniforms.uRingOccB.value[i].set(r.nX, r.nY, r.nZ, r.rOuter);
		uniforms.uRingOccC.value[i].set(r.starIdx, r.strength, packedAng, 0);
	}
}
