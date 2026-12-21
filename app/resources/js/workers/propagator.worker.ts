import init, { OrbitalEngine } from '../wasm/orbital-wasm/orbital_wasm.js';
import type { SearchHit, SatelliteTelemetry } from '../components/orbital/types';

let engine: OrbitalEngine | null = null;
let simTimeMs = Date.now();
let lastRealMs = performance.now();
let timeWarp = 1;
let paused = false;
let selectedIndex: number | null = null;
let lastTelemetryUpdateMs = 0;

// Ping-pong transferable buffers (zero SharedArrayBuffer requirement)
let freePositions: Float32Array | null = null;
let freeFlags: Uint8Array | null = null;
let tickScheduled = false;

function scheduleTick(): void {
    if (tickScheduled || !engine) {
        return;
    }
    tickScheduled = true;
    setTimeout(runStep, 16);
}

function postSelectedSnapshot(): void {
    if (!engine) return;
    if (selectedIndex === null) {
        self.postMessage({
            type: 'selectResult',
            telemetry: null,
            pastPath: new Float32Array(0),
            futurePath: new Float32Array(0),
            groundTrack: new Float32Array(0),
        });
        return;
    }

    try {
        const telemetry = engine.satellite_telemetry(selectedIndex, simTimeMs) as SatelliteTelemetry;
        const pastPath = engine.predict_orbit_arc(selectedIndex, simTimeMs, -0.25, 0.0, 48);
        const futurePath = engine.predict_orbit_arc(selectedIndex, simTimeMs, 0.0, 1.0, 144);
        const groundTrack = engine.predict_ground_track(selectedIndex, simTimeMs, 144);
        self.postMessage(
            {
                type: 'selectResult',
                telemetry,
                pastPath,
                futurePath,
                groundTrack,
            },
            { transfer: [pastPath.buffer, futurePath.buffer, groundTrack.buffer] },
        );
    } catch {
        self.postMessage({
            type: 'selectResult',
            telemetry: null,
            pastPath: new Float32Array(0),
            futurePath: new Float32Array(0),
            groundTrack: new Float32Array(0),
        });
    }
}

function runStep(): void {
    tickScheduled = false;
    if (!engine) {
        return;
    }

    const nowReal = performance.now();
    const dtRealMs = Math.min(nowReal - lastRealMs, 100);
    lastRealMs = nowReal;

    if (!paused) {
        simTimeMs += dtRealMs * timeWarp;
    }

    if (freePositions && freeFlags) {
        const positions = freePositions;
        const flags = freeFlags;
        freePositions = null;
        freeFlags = null;

        const t0 = performance.now();
        const validCount = engine.propagate_into(simTimeMs, positions, flags);
        const sunVec = engine.subsolar_scene_dir(simTimeMs);
        const subsolar = engine.subsolar_geodetic(simTimeMs);
        const propMs = performance.now() - t0;

        self.postMessage(
            {
                type: 'frame',
                positions,
                flags,
                validCount,
                totalCount: engine.count(),
                simTimeMs,
                sunDir: [sunVec[0] ?? 1, sunVec[1] ?? 0, sunVec[2] ?? 0],
                subsolarLatLon: [subsolar[0] ?? 0, subsolar[1] ?? 0],
                propMs,
            },
            { transfer: [positions.buffer, flags.buffer] },
        );
    }

    if (selectedIndex !== null && nowReal - lastTelemetryUpdateMs >= 200) {
        lastTelemetryUpdateMs = nowReal;
        postSelectedSnapshot();
    }

    scheduleTick();
}

async function bootstrap(snapshotUrl: string, wasmUrl: string): Promise<void> {
    try {
        await init({ module_or_path: wasmUrl });
        const response = await fetch(snapshotUrl);
        if (!response.ok) {
            throw new Error(`Snapshot HTTP ${response.status}`);
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        engine = new OrbitalEngine(bytes);
        const count = engine.count();
        const featured = engine.featured_targets() as SearchHit[];

        freePositions = new Float32Array(count * 3);
        freeFlags = new Uint8Array(count);
        simTimeMs = Date.now();
        lastRealMs = performance.now();

        self.postMessage({
            type: 'ready',
            count,
            generatedUnixMs: engine.generated_unix_ms(),
            featured,
        });

        scheduleTick();
    } catch (err) {
        self.postMessage({
            type: 'error',
            message: err instanceof Error ? err.message : 'Worker initialization failed',
        });
    }
}

self.onmessage = (event: MessageEvent) => {
    const msg = event.data as
        | { type: 'init'; snapshotUrl: string; wasmUrl: string }
        | { type: 'returnBuffers'; positions: Float32Array; flags: Uint8Array }
        | { type: 'setClock'; timeWarp?: number; paused?: boolean; simTimeMs?: number }
        | {
              type: 'searchWindow';
              query: string;
              regimeMask: number;
              constellation: string;
              offset: number;
              limit: number;
          }
        | { type: 'paletteSearch'; query: string; limit?: number }
        | { type: 'select'; index: number | null }
        | {
              type: 'pick';
              ox: number;
              oy: number;
              oz: number;
              dx: number;
              dy: number;
              dz: number;
              regimeMask: number;
              maxAngleRad: number;
          };

    if (msg.type === 'init') {
        void bootstrap(msg.snapshotUrl, msg.wasmUrl);
        return;
    }

    if (msg.type === 'returnBuffers') {
        freePositions = msg.positions;
        freeFlags = msg.flags;
        scheduleTick();
        return;
    }

    if (msg.type === 'setClock') {
        if (typeof msg.timeWarp === 'number') {
            timeWarp = msg.timeWarp;
        }
        if (typeof msg.paused === 'boolean') {
            paused = msg.paused;
            lastRealMs = performance.now();
        }
        if (typeof msg.simTimeMs === 'number') {
            simTimeMs = msg.simTimeMs;
            if (selectedIndex !== null) {
                postSelectedSnapshot();
            }
        }
        return;
    }

    if (!engine) {
        return;
    }

    if (msg.type === 'searchWindow') {
        const res = engine.search_catalog_window(
            msg.query,
            msg.regimeMask,
            msg.constellation,
            msg.offset,
            msg.limit,
        ) as { total: number; hits: SearchHit[] };
        self.postMessage({
            type: 'searchWindowResult',
            total: res.total,
            offset: msg.offset,
            hits: res.hits,
        });
        return;
    }

    if (msg.type === 'paletteSearch') {
        const hits = engine.search_catalog(msg.query, 0b1111, msg.limit ?? 12) as SearchHit[];
        self.postMessage({ type: 'paletteSearchResult', hits });
        return;
    }

    if (msg.type === 'select') {
        selectedIndex = msg.index;
        lastTelemetryUpdateMs = 0;
        postSelectedSnapshot();
        return;
    }

    if (msg.type === 'pick') {
        const index = engine.pick_nearest(
            msg.ox,
            msg.oy,
            msg.oz,
            msg.dx,
            msg.dy,
            msg.dz,
            simTimeMs,
            msg.regimeMask,
            msg.maxAngleRad,
        );
        self.postMessage({ type: 'pickResult', index });
    }
};

self.postMessage({ type: 'loaded' });
