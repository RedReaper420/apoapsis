
import * as T from "../../data/types.js";

export default function drawBarycenter() {
	if (!(this instanceof T.Binary))
		return;

	const rend = this.renderer;
	const coords = this.position.screen;
	if (!rend.setting_showMarkers || coords.visible === false)
		return;

	const ctx = rend.ctx;

	const scaleFactor = coords.scaleFactor ?? 1.0;
	const visualRadius = Math.max(this.sim.radius_vis, this.sim.radius_vis_scaled) * scaleFactor;

	ctx.beginPath();
		ctx.arc(coords.x, coords.y, Math.max(1.5, visualRadius), 0, Math.PI * 2);
	ctx.closePath();
	ctx.fillStyle = 'rgba(255,255,255,0.5)';
	ctx.fill();
}
