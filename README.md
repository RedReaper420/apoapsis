
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/Version-2.0.0-crimson.svg)](https://github.com/RedReaper420/apoapsis/releases)
[![Live Demo](https://img.shields.io/badge/Demo-Online-brightgreen.svg)](https://redreaper420.github.io/apoapsis/)
[![GitHub Wiki](https://img.shields.io/badge/Wiki-Documentation-181717)](https://github.com/RedReaper420/apoapsis/wiki)

# Apoapsis

<p align="center">
  <img src="img/logo.webp" alt="Apoapsis logo" width="38%">
</p>

Apoapsis is an interactive web-based star and planetary system generator inspired by Vector-Graphics' [Periapsis](https://github.com/Vector-Graphics/periapsis).

**Live demo:** https://redreaper420.github.io/apoapsis/

## Features

- Astrophysics-based seeded procedural generation of systems of main-sequence stars and planets (from tiny moons to brown dwarfs).
- Configurable generation parameters (star properties, planetary migration simulation regimes, etc.)
- Interactive 3D visualization with time warp.
- Detailed body properties inspector.
- Scriptable generation filter.
- Saving & loading of systems and settings in JSON files.
- Total system report generation in HTML format.

## Screenshots

<details open><summary>3D release (v2+) screenshots</summary>
<p>

|<img alt="1" src="#" />|<img alt="1" src="#" />|
|-|-|
|<img alt="1" src="#" />|<img alt="1" src="#" />|
|<img alt="1" src="#" />|<img alt="1" src="#" />|

</p>
</details>

<details><summary>Old 2D release (v1) screenshots</summary>
<p>

|<img alt="Screenshot - UI" src="https://github.com/user-attachments/assets/6620398b-f32b-4d80-a96e-03c6c852d37e" />|<img alt="Screenshot - Rocky planet w/ magnetic field and its moon, illuminated from two sides" src="https://github.com/user-attachments/assets/4bc21ac6-1b96-4129-8392-78d4e842bd2b" />|
|-|-|
|<img alt="Screenshot - Saturn-like view" src="https://github.com/user-attachments/assets/b625824b-0196-4b16-b98b-97da5c3b01df" />|<img alt="Screenshot - Lava world" src="https://github.com/user-attachments/assets/3972d43e-1053-49a6-b907-f74bd332e07a" />|
|<img alt="Screenshot - Binary Earths" src="https://github.com/user-attachments/assets/dee79590-1ad8-4512-ac00-dc2990115e25" />|<img alt="Screenshot - Close binary star system" src="https://github.com/user-attachments/assets/4a6d8029-a57d-4d0d-a9fd-fbec479a2672" />|

</p>
</details>

## Getting Started

### Online
Just open the [live demo](https://redreaper420.github.io/apoapsis/).

### Local / Self-hosting
1. Clone or download the repository (or a release).
2. Serve the files with any static HTTP server. Examples:

> **Python 3**
```bash
python -m http.server 8000
```

> **Node.js (npx)**
```bash
npx serve .
```

3. In a modern browser, open the URL leading to `index.html` at your server (i.e., `http://localhost:8000` with Python server).

> [!TIP]
> When hosting on your own server you can change the "Home" button destination by editing `home_url.txt`.

## Quick Usage

|Action|How|
|---|---|
|Generate a new system|Click `♻️ Generate` at the top|
|Change seed / settings|Click `⚙️` at the top and navigate the opened settings overlay|
|Inspect a body|Click it in the view or use the navigation panel at the left|
|Change the view|Choose `Normal view` for perspective, `Top-down view` for an orthographic view from above, or `Schematic view` for a system diagram|
|Frame the parent system|Double-click empty space with a mouse or tap it on a touchscreen. Repeat to move up the hierarchy to the full system|
|Toggle renderer settings|Click buttons at the bottom (`🌗` `💡` `🧲` `☁️` `🌐` and so on)|
|Time warp|Click `▶️`/`⏸️` to toggle pause; drag the slider at the bottom to control simulation speed|
|Save / load system|Click `💾` / `📂` at the top|
|Export HTML report|Click `📄` at the top to save the system schematic and body profiles in a standalone HTML file|
|Search generated systems|Open Settings (`⚙️`) → `Filter`. In `Builder`, choose a body and add conditions. Use `Add alternatives` to require any one condition in a group. Use the controls below the conditions to count matching moons or filter related bodies. In `Script`, select or enter a trusted JavaScript filter. Check `Enable filter` and click `Generate`.|

## Credits & License

Special thanks to [@Vector-Graphics](https://github.com/Vector-Graphics) for inspiring this project through [Periapsis](https://github.com/Vector-Graphics/periapsis) and for allowing the use of original assets and concepts.

This project is licensed under the [MIT License](LICENSE).  

For third-party libraries, assets, and attributions, see [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
