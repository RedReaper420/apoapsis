import * as THREE from "../dependencies/three.module.min.js";
import * as utils from "../utils/utils.js";

/**
 * Manages 3D Perspective and 2D Top-Down cameras in a floating-origin system
 * where 1 world unit = metersPerPixel meters at the focus point (0, 0, 0).
 */
export default class CameraController {
	constructor(canvas) {
		this.canvas = canvas;
		this.viewportWidth = canvas?.clientWidth || canvas?.width || 1;
		this.viewportHeight = canvas?.clientHeight || canvas?.height || 1;

		this.fov = 50;
		this.perspectiveCamera = new THREE.PerspectiveCamera(this.fov, 1, 0.5, 1e7);
		this.orthoCamera = new THREE.OrthographicCamera(-500, 500, 500, -500, -1e6, 1e6);

		this.azimuth = 0;
		this.elevation = 0.48; // ~27.5 deg above ecliptic plane
		this.targetAzimuth = 0;
		this.targetElevation = 0.48;

		this.savedAzimuth = 0;
		this.savedElevation = 0.48;

		this.is3D = true;

		this.right = new THREE.Vector3(1, 0, 0);
		this.up = new THREE.Vector3(0, 1, 0);
		this.forward = new THREE.Vector3(0, 0, -1);

		this._projVec = new THREE.Vector3();
	}

	setViewportSize(width, height) {
		this.viewportWidth = Math.max(1, width);
		this.viewportHeight = Math.max(1, height);
	}

	get activeCamera() {
		return this.is3D ? this.perspectiveCamera : this.orthoCamera;
	}

	get cameraDistance() {
		const height = Math.max(1, this.viewportHeight || this.canvas?.clientHeight || this.canvas?.height || 1);
		const fovRad = (this.fov * Math.PI) / 180;
		return (height * 0.5) / Math.tan(fovRad * 0.5);
	}

	set3DMode(enabled) {
		this.is3D = enabled;

		if (!enabled) {
			this.savedAzimuth = this.targetAzimuth;
			this.savedElevation = this.targetElevation;
			this.targetAzimuth = 0;
			this.targetElevation = Math.PI / 2;
		} else {
			if (Math.abs(this.targetElevation - Math.PI / 2) < 0.05) {
				this.targetElevation = Math.abs(this.savedElevation - Math.PI / 2) < 0.05
					? 0.48
					: this.savedElevation;
			}
		}
	}

	addAzimuthImmediate(deltaRad) {
		this.azimuth += deltaRad;
		this.targetAzimuth += deltaRad;
	}

	rotate(deltaX, deltaY) {
		const sensitivity = 0.0055;
		this.targetAzimuth -= deltaX * sensitivity;
		this.targetElevation = utils.clamp(
			this.targetElevation + deltaY * sensitivity,
			-Math.PI / 2 + 0.01,
			Math.PI / 2
		);
	}

	screenDeltaToWorldMeters(deltaX_px, deltaY_px, metersPerPixel) {
		const dxUnits = -deltaX_px * this.right.x + deltaY_px * this.up.x;
		const dyUnits = -deltaX_px * this.right.y + deltaY_px * this.up.y;
		const dzUnits = -deltaX_px * this.right.z + deltaY_px * this.up.z;

		return {
			x: dxUnits * metersPerPixel,
			y: dyUnits * metersPerPixel,
			z: dzUnits * metersPerPixel
		};
	}

	update() {
		const width = Math.max(1, this.viewportWidth || this.canvas?.clientWidth || this.canvas?.width || 1);
		const height = Math.max(1, this.viewportHeight || this.canvas?.clientHeight || this.canvas?.height || 1);
		const aspect = width / height;

		const angleLerp = 0.22;
		this.azimuth += (this.targetAzimuth - this.azimuth) * angleLerp;
		this.elevation += (this.targetElevation - this.elevation) * angleLerp;

		const dist = this.cameraDistance;

		const cosPhi = Math.cos(this.elevation);
		const sinPhi = Math.sin(this.elevation);
		const cosTheta = Math.cos(this.azimuth);
		const sinTheta = Math.sin(this.azimuth);

		this.right.set(cosTheta, sinTheta, 0);
		this.up.set(-sinPhi * sinTheta, sinPhi * cosTheta, cosPhi);
		this.forward.set(-cosPhi * sinTheta, cosPhi * cosTheta, -sinPhi);

		const camX = dist * cosPhi * sinTheta;
		const camY = -dist * cosPhi * cosTheta;
		const camZ = dist * sinPhi;

		this.perspectiveCamera.aspect = aspect;
		this.perspectiveCamera.near = Math.max(0.1, dist * 1e-4);
		this.perspectiveCamera.far = Math.max(1e7, dist * 1e5);
		this.perspectiveCamera.position.set(camX, camY, camZ);
		this.perspectiveCamera.up.copy(this.up);
		this.perspectiveCamera.lookAt(0, 0, 0);
		this.perspectiveCamera.updateProjectionMatrix();
		this.perspectiveCamera.updateMatrixWorld();

		this.orthoCamera.left = -width / 2;
		this.orthoCamera.right = width / 2;
		this.orthoCamera.top = height / 2;
		this.orthoCamera.bottom = -height / 2;
		this.orthoCamera.near = -1e7;
		this.orthoCamera.far = 1e7;
		this.orthoCamera.position.set(camX, camY, camZ);
		this.orthoCamera.up.copy(this.up);
		this.orthoCamera.lookAt(0, 0, 0);
		this.orthoCamera.updateProjectionMatrix();
		this.orthoCamera.updateMatrixWorld();
	}

	projectToScreen(x, y, z) {
		const width = Math.max(1, this.viewportWidth || this.canvas?.clientWidth || this.canvas?.width || 1);
		const height = Math.max(1, this.viewportHeight || this.canvas?.clientHeight || this.canvas?.height || 1);
		const camera = this.activeCamera;

		this._projVec.set(x, y, z);
		this._projVec.project(camera);

		const screenX = (this._projVec.x * 0.5 + 0.5) * width;
		const screenY = (-this._projVec.y * 0.5 + 0.5) * height;

		let scaleFactor = 1.0;
		let visible = this._projVec.z >= -1.0 && this._projVec.z <= 1.0;

		if (this.is3D) {
			const dx = x - this.perspectiveCamera.position.x;
			const dy = y - this.perspectiveCamera.position.y;
			const dz = z - this.perspectiveCamera.position.z;
			const viewZ = dx * this.forward.x + dy * this.forward.y + dz * this.forward.z;
			if (viewZ <= this.perspectiveCamera.near) {
				visible = false;
			} else {
				scaleFactor = this.cameraDistance / viewZ;
			}
		}

		return {
			x: screenX,
			y: screenY,
			z: this._projVec.z,
			visible,
			scaleFactor
		};
	}
}
