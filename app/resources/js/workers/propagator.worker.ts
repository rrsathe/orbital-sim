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
                propMs,
            },
            { transfer: [positions.buffer, flags.buffer] },
        );
    }

    if (selectedIndex !== null && nowReal - lastTelemetryUpdateMs >= 200) {
        lastTelemetryUpdateMs = nowReal;
        try {
            const telemetry = engine.satellite_telemetry(selectedIndex, simTimeMs) as SatelliteTelemetry;
            const orbitPath = engine.predict_orbit_path(selectedIndex, simTimeMs, 128);
            self.postMessage(
                {
                    type: 'selectResult',
                    telemetry,
                    orbitPath,
                },
                { transfer: [orbitPath.buffer] },
            );
        } catch {
            self.postMessage({ type: 'selectResult', telemetry: null, orbitPath: new Float32Array(0) });
        }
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

        freePositions = new Float32Array(count * 3);
        freeFlags = new Uint8Array(count);
        simTimeMs = Date.now();
        lastRealMs = performance.now();

        self.postMessage({
            type: 'ready',
            count,
            generatedUnixMs: engine.generated_unix_ms(),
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
        | { type: 'search'; query: string; regimeMask: number; limit?: number }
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
        }
        return;
    }

    if (!engine) {
        return;
    }

    if (msg.type === 'search') {
        const hits = engine.search_catalog(msg.query, msg.regimeMask, msg.limit ?? 40) as SearchHit[];
        self.postMessage({ type: 'searchResult', hits });
        return;
    }

    if (msg.type === 'select') {
        selectedIndex = msg.index;
        lastTelemetryUpdateMs = 0;
        if (selectedIndex === null) {
            self.postMessage({ type: 'selectResult', telemetry: null, orbitPath: new Float32Array(0) });
        } else {
            try {
                const telemetry = engine.satellite_telemetry(selectedIndex, simTimeMs) as SatelliteTelemetry;
                const orbitPath = engine.predict_orbit_path(selectedIndex, simTimeMs, 128);
                self.postMessage(
                    {
                        type: 'selectResult',
                        telemetry,
                        orbitPath,
                    },
                    { transfer: [orbitPath.buffer] },
                );
            } catch {
                self.postMessage({ type: 'selectResult', telemetry: null, orbitPath: new Float32Array(0) });
            }
        }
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
