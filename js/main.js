
// --------------------
// Apoapsis entry point
// --------------------

import "../version.js";
import "./generators/system-gen.js";
import "./ui/ui.js";
import "./renderer/renderer.js";

import eventBus from "./dependencies/event-bus.js";
import events from "./data/events.js";

eventBus.emit(events.Generator.Generation.Start);
