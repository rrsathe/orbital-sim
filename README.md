# ORBITAL // SIM

**Real-time Earth orbital environment simulation and aerospace mission-control HUD** powered by `no_std` Rust/WASM SGP4 propagation, Laravel for Rust, and Three.js / React Three Fiber.

<p align="left">
  <img src="https://img.shields.io/badge/Rust-1.99%2B-000000?style=flat-square&logo=rust&logoColor=white" alt="Rust 1.99+" />
  <img src="https://img.shields.io/badge/WebAssembly-44.5%20kB%20gzip-654FF0?style=flat-square&logo=webassembly&logoColor=white" alt="WebAssembly" />
  <img src="https://img.shields.io/badge/Laravel%20for%20Rust-0.4-FF2D20?style=flat-square&logo=laravel&logoColor=white" alt="Laravel for Rust" />
  <img src="https://img.shields.io/badge/Three.js%20%2F%20R3F-WebGL2-000000?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/Tailwind%20CSS-v4-38BDF8?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS v4" />
  <img src="https://img.shields.io/badge/Vallado%20SGP4-7.27e--9%20km-10B981?style=flat-square" alt="Vallado SGP4 Verified" />
</p>

![ORBITAL // SIM Target Inspector](docs/screenshots/target-inspector.png)

<details>
<summary>Additional Views: Global Constellation &amp; Command Palette</summary>

| Global View (`1920x1080`) | Command Palette (`Ctrl+K`) |
| :---: | :---: |
| ![Global View](docs/screenshots/global-view.png) | ![Command Palette](docs/screenshots/command-palette.png) |

</details>

---

## Key Capabilities

- **60 FPS Client-Side SGP4/SDP4 Propagation:** Pre-initialized `sgp4::Constants` run inside a dedicated Web Worker (`orbital-wasm`) using double-precision `f64` math, normalized to Earth radii (`1.0 = 6378.137 km`) before packing into transferable ping-pong `Float32Array` buffers (zero `SharedArrayBuffer` / COOP-COEP requirement).
- **Custom NASA Blue/Black Marble GLSL Shaders:** Real-time subsolar day/night terminator with warm twilight atmospheric scattering, Black Marble city lights on the night hemisphere, ocean specular glint, Rayleigh atmospheric limb halo, toggleable 30° graticule, and 3,200-star background field.
- **Locked-Target Orbital Triad:** Selecting any spacecraft dims the background constellation to `34%`, renders dual-gradient past/future orbit ribbons, drops a nadir tether to a geometric Earth-Observation sensor swath cone & surface ring (`15°–55°` half-angle), and locks a zero-React-re-render 2D screen-space reticle onto the target.
- **Obsidian Glass Mission-Control HUD:** Proportional regime density bar (`LEO`, `MEO`, `GEO`, `HEO`), quick constellation filters, windowed catalog browser, radial orbit phase gauge (`SUNLIT`/`UMBRA`), 2D equirectangular ground-track minimap with terminator curve, live altitude/velocity sparklines, ±12h timeline scrubber (`1×–1000×` warp), and `Ctrl+K` command palette.
- **Compliant Upstream Ingestion:** `orbital-ingest` fetches CelesTrak OMM/GP JSON over IPv4, enforces a 2-hour minimum cache TTL, trips a zero-retry circuit breaker on `403`/`429`/`301`, deduplicates by `NORAD_CAT_ID`, and serves compact `postcard` + `gzip` snapshots.

---

## Architecture

```mermaid
flowchart LR
    Ingest["orbital-ingest (CelesTrak OMM / Demo Seed)"] -->|"postcard + gzip"| API["Laravel for Rust (/api/catalog/snapshot)"]
    API -->|"Fetch Once"| Worker["Web Worker (orbital-wasm / sgp4)"]
    Worker -->|"Transferable Float32Array (60 FPS)"| Cloud["Three.js + R3F (Single Draw Call)"]
    Worker -->|"Throttled 5 Hz + useFrame DOM Refs"| HUD["Obsidian Glass HUD & 2D Reticle"]
```

### Workspace Layout

| Crate / App | Responsibility | Key Stack |
| :--- | :--- | :--- |
| `crates/orbital-core` | `no_std`-capable SGP4/SDP4 propagation, TEME $\to$ ECEF $\to$ WGS84 transforms, eclipse umbra, batch `f32` packer | `sgp4 2.4`, `hifitime 4.3`, `libm`, `postcard` |
| `crates/orbital-wasm` | `wasm-bindgen` `OrbitalEngine` for Web Worker batch propagation, orbit arcs, ground tracks, and ray-picking | `wasm-bindgen`, `serde-wasm-bindgen` |
| `crates/orbital-ingest` | CelesTrak GP JSON fetcher (IPv4), 2h TTL guard, zero-retry `403` circuit breaker, `orbital:seed-demo` & file import | `reqwest`, `zstd`, `flate2`, `sha2` |
| `app` | Laravel for Rust HTTP/Inertia host, SQLite/PostgreSQL migrations, Artisan-style commands, React 19 + R3F frontend | `laravel-rust 0.4`, `Inertia`, `Vite+`, `R3F v9` |

---

## Verification & Benchmarks

| Check | Result |
| :--- | :--- |
| **Vallado `SGP4-VER.TLE` (`00005`, `06251`, `28057`, `04632`)** | `max_pos_err = 7.267e-9 km`, `max_vel_err = 6.597e-10 km/s` |
| **WGS84 Round-Trip & Umbra Tests** | `cargo test --workspace` — all 10 tests passing |
| **WASM Bundle Size (`wasm-pack --release`)** | `97.23 kB` raw / `44.53 kB` gzipped |
| **Frontend Lint, Typecheck & Build** | `vp check`, `tsc --noEmit`, `vp build` — 0 warnings, 0 errors |

---

## Quickstart

> [!NOTE]
> Prerequisites: **Rust `1.99+`**, `wasm32-unknown-unknown` target, `wasm-pack`, **Laravel CLI**, and **Node.js `22+`**.

```powershell
# 1. Clone and build the Rust/WASM engine
git clone https://github.com/rrsathe/orbital-sim.git
cd orbital-sim
wasm-pack build crates/orbital-wasm --target web --release --out-dir ../../app/resources/js/wasm/orbital-wasm

# 2. Configure environment and run database migrations (SQLite default)
cd app
Copy-Item .env.example .env
# Set DB_CONNECTION=sqlite and DATABASE_URL=sqlite://storage/app/database.sqlite?mode=rwc in .env
npm install
cargo run -- migrate

# 3. Populate catalog (live CelesTrak, offline 2,520-sat demo, or local JSON file)
cargo run -- orbital:sync
# Or offline multi-regime catalog:
cargo run -- orbital:seed-demo
# Or import a local CelesTrak GP JSON file:
cargo run -- orbital:import path\to\active.json

# 4. Start Laravel Rust server, queue worker, and Vite+ dev server
laravel dev
```

Open `http://localhost:8000/`.

### Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Ctrl+K` / `/` | Open global command palette & satellite search |
| `Space` | Play / Pause simulation clock |
| `H` | Toggle Zen Mode (hide all HUD panels) |
| `[` / `]` | Collapse or expand Left Fleet Rail / Right Inspector |
| `Esc` | Close palette or unlock selected satellite |
