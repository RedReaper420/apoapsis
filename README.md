
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/Version-2.0.0-crimson.svg)](https://github.com/RedReaper420/apoapsis/releases)
[![Live Demo](https://img.shields.io/badge/Demo-Online-brightgreen.svg)](https://redreaper420.github.io/apoapsis/)
[![GitHub Wiki](https://img.shields.io/badge/Wiki-Documentation-181717)](https://github.com/RedReaper420/apoapsis/wiki)

# Apoapsis

<p align="center">
  <img src="img/logo.webp" alt="Apoapsis logo" width="38%">
</p>

Apoapsis is an interactive web-based star and planetary system generator inspired by Vector-Graphics' [Periapsis](https://github.com/Vector-Graphics/periapsis). It uses astrophysical models to create stars, planets, and moons with broad range of properties. Users can explore each system in interactive 3D, speed up orbital motion, and inspect individual bodies. A seed lets them recreate the same system with the same generation settings.

Apoapsis is designed for science fiction worldbuilding, game prototyping, and astronomy demonstrations. Users can filter generated systems to find specific configurations, such as a rocky planet orbiting two stars or a large moon orbiting a gas giant. They can save systems as JSON or share a standalone HTML report with a system diagram and profiles of its bodies.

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

<details open><summary><b>UI & View modes</b></summary>
<p>
<table>
  <tr>
    <td colspan="2">
      <img alt="Normal view (perspective camera)" src="https://github.com/user-attachments/assets/9c669c2f-4630-47a7-9f39-cf1266d25f0a" />
    </td>
  </tr>
  <tr>
    <td>
      <img alt="Top-down view (orthographic camera)" src="https://github.com/user-attachments/assets/c3aa6448-e905-48ca-95be-3183fac6c79b" />
    </td>
    <td>
      <img alt="Schematic side view" src="https://github.com/user-attachments/assets/67236c0a-a74d-4743-b6de-2c0aa7c2cfd5" />
    </td>
  </tr>
</table>
</p>
</details>

<details><summary><b>Planets</b></summary>
<p>
<table>
  <tr>
    <td>
      <img alt="A Earth-like planet with a water ocean and continents filled with dark purple vegetation." src="https://github.com/user-attachments/assets/5856e0b3-0d2e-4432-b952-72d4a6bb76d0" />
    </td>
    <td>
      <img alt="A Mars-like planet." src="https://github.com/user-attachments/assets/6bec71d7-8236-450c-aba0-06eeca7a4b42" />
    </td>
    <td>
      <img alt="A Jupiter-like planet with Saturn-like rings." src="https://github.com/user-attachments/assets/75bec025-9e4e-4018-9eff-ffa3769f65df" />
    </td>
  </tr>
  <tr>
    <td>
      <img alt="Lava planet." src="https://github.com/user-attachments/assets/ce33a9e5-1926-4e37-95e9-429df4c833ce" />
    </td>
    <td>
      <img alt="Eyeball planet." src="https://github.com/user-attachments/assets/0f5cc9d2-9120-4cb9-a55e-b1a5610da8eb" />
    </td>
    <td>
      <img alt="Double planet system. An Earth-like planet in the foreground shades its twin in the background." src="https://github.com/user-attachments/assets/4f3217e3-ef66-476b-9b01-597ac9d49985" />
    </td>
  </tr>
  <tr>
    <td colspan="3">
      <img alt="Double crescent over a planet made by two close stars." src="https://github.com/user-attachments/assets/4b5d6ad5-a51e-413b-83b1-7e5e30907e7d" />
    </td>
  </tr>
</table>
</p>
</details>

<details><summary><b>Moons & Giants</b></summary>
<p>
<table>
  <tr>
    <td>
      <img alt="Saturn-like giant and its icy moon." src="https://github.com/user-attachments/assets/ddecf9b4-ce20-42d2-9ae2-ff72a60f98ea" />
    </td>
    <td>
      <img alt="An ice moon. In the background, the ringed super-Jupiter's enormous magnetic fields dominate the view." src="https://github.com/user-attachments/assets/b4c286c0-94cf-4344-96bb-92049d161c13" />
    </td>
  </tr>
  <tr>
    <td>
      <img alt="A scene featuring a highly tilted ice giant and its moons." src="https://github.com/user-attachments/assets/6508a205-428c-429d-88cf-19385414ae6f" />
    </td>
    <td>
      <img alt="A scene featuring a highly tilted gas giant and its moons." src="https://github.com/user-attachments/assets/d45a418b-8046-4a39-babc-fb097ded0c40" />
    </td>
  </tr>
  <tr>
    <td>
      <img alt="A white gas giant and its moons." src="https://github.com/user-attachments/assets/c5d5d9f7-b36d-4ab1-8115-0c83ef1cf25f" />
    </td>
    <td>
      <img alt="A gas giant's moon with liquid methane lakes." src="https://github.com/user-attachments/assets/3c71e3f9-39e3-4205-9b2f-db5a5d8a05a9" />
    </td>
  </tr>
</table>
</p>
</details>

<details><summary><b>Small Moons & Terrestrial Planets</b></summary>
<p>
<table>
  <tr>
    <td>
      <img alt="A Venus-like planet and its ellipsoid-shaped rocky moon." src="https://github.com/user-attachments/assets/074f5aff-23d6-411e-95e6-081b6e479596" />
    </td>
    <td>
      <img alt="A super-Earth with thick nitrogen atmosphere and its tiny jagged icy moon." src="https://github.com/user-attachments/assets/845a390a-dadc-487f-b6b6-fb3ba421435a" />
    </td>
    <td>
      <img alt="A methane eyeball planet and its tiny jagged icy moon." src="https://github.com/user-attachments/assets/a58099ee-042b-4eb2-9609-94077bb19745" />
    </td>
  </tr>
  <tr>
    <td colspan="3">
      <img alt="A rocky moon casts shadow down at its eyeball planet host, making the combination of white ice, blue water, and black shadow look like an eye." src="https://github.com/user-attachments/assets/e6279a9a-1386-4f7c-ab6a-e048845b0672" />
    </td>
  </tr>
</table>
</p>
</details>

· · ·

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
