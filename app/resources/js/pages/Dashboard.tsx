import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Pause, Play, Radio, Search, X } from 'lucide-react';
import { EarthGlobe } from '../components/orbital/EarthGlobe';
import { SatelliteCloud, type PendingFrameBuffer } from '../components/orbital/SatelliteCloud';
import { OrbitRibbon } from '../components/orbital/OrbitRibbon';
import type {
    CatalogMeta,
    OrbitRegime,
    SatelliteTelemetry,
    SearchHit,
    WorkerOutgoingMessage,
} from '../components/orbital/types';

interface DashboardProps {
    appName: string;
    initialObjectCount: number;
    initialCacheAgeSec: number;
}

const REGIMES: { id: OrbitRegime; bit: number; color: string }[] = [
    { id: 'LEO', bit: 1, color: 'bg-orbit-leo' },
    { id: 'MEO', bit: 2, color: 'bg-orbit-meo' },
    { id: 'GEO', bit: 4, color: 'bg-orbit-geo' },
    { id: 'HEO', bit: 8, color: 'bg-orbit-heo' },
];

const WARP_OPTIONS = [
    { label: 'Real-Time', value: 1 },
    { label: '10x', value: 10 },
    { label: '60x', value: 60 },
    { label: '600x', value: 600 },
];

function PickerBridge({ onPickRay }: { onPickRay: (origin: THREE.Vector3, dir: THREE.Vector3) => void }) {
    const { camera, gl } = useThree();
    const downPosRef = useRef<{ x: number; y: number } | null>(null);

    useEffect(() => {
        const el = gl.domElement;
        const handleDown = (e: PointerEvent) => {
            downPosRef.current = { x: e.clientX, y: e.clientY };
        };
        const handleUp = (e: PointerEvent) => {
            if (!downPosRef.current) return;
            const dx = e.clientX - downPosRef.current.x;
            const dy = e.clientY - downPosRef.current.y;
            if (dx * dx + dy * dy > 25) return; // Dragged camera, not a click

            const rect = el.getBoundingClientRect();
            const ndc = new THREE.Vector2(
                ((e.clientX - rect.left) / rect.width) * 2 - 1,
                -((e.clientY - rect.top) / rect.height) * 2 + 1,
            );
            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(ndc, camera);
            onPickRay(raycaster.ray.origin, raycaster.ray.direction);
        };

        el.addEventListener('pointerdown', handleDown);
        el.addEventListener('pointerup', handleUp);
        return () => {
            el.removeEventListener('pointerdown', handleDown);
            el.removeEventListener('pointerup', handleUp);
        };
    }, [camera, gl, onPickRay]);

    return null;
}

export default function Dashboard({ appName, initialObjectCount, initialCacheAgeSec }: DashboardProps) {
    const workerRef = useRef<Worker | null>(null);
    const pendingFrameRef = useRef<PendingFrameBuffer | null>(null);
    const sunDirRef = useRef<[number, number, number]>([1, 0, 0]);
    const fpsFramesRef = useRef(0);
    const fpsLastRef = useRef(performance.now());
    const lastClockUiRef = useRef(0);

    const [objectCount, setObjectCount] = useState(initialObjectCount);
    const [validCount, setValidCount] = useState(0);
    const [catalogMeta, setCatalogMeta] = useState<CatalogMeta | null>(null);
    const [fps, setFps] = useState(60);
    const [propMs, setPropMs] = useState(0);
    const [workerError, setWorkerError] = useState<string | null>(null);

    const [regimeMask, setRegimeMask] = useState(0b1111);
    const [searchQuery, setSearchQuery] = useState('');
    const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    const [telemetry, setTelemetry] = useState<SatelliteTelemetry | null>(null);
    const [orbitPath, setOrbitPath] = useState<Float32Array>(new Float32Array(0));

    const [paused, setPaused] = useState(false);
    const [timeWarp, setTimeWarp] = useState(1);
    const [simTimeMs, setSimTimeMs] = useState(() => Date.now());

    useEffect(() => {
        void fetch('/api/catalog/meta')
            .then((r) => (r.ok ? r.json() : null))
            .then((data: CatalogMeta | null) => {
                if (data) setCatalogMeta(data);
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        const workerUrl = new URL('../workers/propagator.worker.ts', import.meta.url);
        const wasmUrl = new URL('../wasm/orbital-wasm/orbital_wasm_bg.wasm', import.meta.url).href;
        const snapshotUrl = `${window.location.origin}/api/catalog/snapshot`;

        let worker: Worker;
        let blobUrl: string | null = null;
        try {
            if (workerUrl.origin !== window.location.origin) {
                const blob = new Blob([`import ${JSON.stringify(workerUrl.href)};`], {
                    type: 'text/javascript',
                });
                blobUrl = URL.createObjectURL(blob);
                worker = new Worker(blobUrl, { type: 'module' });
            } else {
                worker = new Worker(workerUrl, { type: 'module' });
            }
        } catch (err) {
            setWorkerError(err instanceof Error ? err.message : 'Failed to start propagator worker');
            return undefined;
        }

        workerRef.current = worker;

        worker.onerror = (ev: ErrorEvent) => {
            setWorkerError(ev.message || 'Propagator worker error');
        };

        worker.onmessage = (e: MessageEvent<WorkerOutgoingMessage>) => {
            const msg = e.data;
            if (msg.type === 'loaded') {
                worker.postMessage({ type: 'init', snapshotUrl, wasmUrl });
            } else if (msg.type === 'ready') {
                setObjectCount(msg.count);
                worker.postMessage({ type: 'search', query: '', regimeMask: 0b1111, limit: 25 });
            } else if (msg.type === 'frame') {
                if (pendingFrameRef.current) {
                    const prev = pendingFrameRef.current;
                    worker.postMessage(
                        { type: 'returnBuffers', positions: prev.positions, flags: prev.flags },
                        { transfer: [prev.positions.buffer, prev.flags.buffer] },
                    );
                }
                pendingFrameRef.current = { positions: msg.positions, flags: msg.flags };
                sunDirRef.current = msg.sunDir;

                fpsFramesRef.current += 1;
                const now = performance.now();
                if (now - fpsLastRef.current >= 500) {
                    setFps(Math.round((fpsFramesRef.current * 1000) / (now - fpsLastRef.current)));
                    setPropMs(Number(msg.propMs.toFixed(2)));
                    setValidCount(msg.validCount);
                    fpsFramesRef.current = 0;
                    fpsLastRef.current = now;
                }
                if (now - lastClockUiRef.current >= 200) {
                    lastClockUiRef.current = now;
                    setSimTimeMs(msg.simTimeMs);
                }
            } else if (msg.type === 'searchResult') {
                setSearchHits(msg.hits);
            } else if (msg.type === 'selectResult') {
                setTelemetry(msg.telemetry);
                setOrbitPath(msg.orbitPath);
            } else if (msg.type === 'pickResult') {
                if (msg.index >= 0) {
                    setSelectedIndex(msg.index);
                    worker.postMessage({ type: 'select', index: msg.index });
                }
            } else if (msg.type === 'error') {
                setWorkerError(msg.message);
            }
        };

        return () => {
            worker.terminate();
            workerRef.current = null;
            if (blobUrl) {
                URL.revokeObjectURL(blobUrl);
            }
        };
    }, []);

    useEffect(() => {
        workerRef.current?.postMessage({
            type: 'search',
            query: searchQuery,
            regimeMask,
            limit: 30,
        });
    }, [searchQuery, regimeMask]);

    const handleConsumedFrame = useCallback((positions: Float32Array, flags: Uint8Array) => {
        workerRef.current?.postMessage(
            { type: 'returnBuffers', positions, flags },
            { transfer: [positions.buffer, flags.buffer] },
        );
    }, []);

    const handlePickRay = useCallback(
        (origin: THREE.Vector3, dir: THREE.Vector3) => {
            workerRef.current?.postMessage({
                type: 'pick',
                ox: origin.x,
                oy: origin.y,
                oz: origin.z,
                dx: dir.x,
                dy: dir.y,
                dz: dir.z,
                regimeMask,
                maxAngleRad: 0.025,
            });
        },
        [regimeMask],
    );

    const selectSatellite = (idx: number | null) => {
        setSelectedIndex(idx);
        workerRef.current?.postMessage({ type: 'select', index: idx });
    };

    const toggleRegime = (bit: number) => {
        setRegimeMask((prev) => (prev & bit ? prev & ~bit : prev | bit));
    };

    const togglePause = () => {
        const next = !paused;
        setPaused(next);
        workerRef.current?.postMessage({ type: 'setClock', paused: next });
    };

    const changeWarp = (warp: number) => {
        setTimeWarp(warp);
        workerRef.current?.postMessage({ type: 'setClock', timeWarp: warp });
    };

    const ageMin = Math.round((catalogMeta?.cache_age_sec ?? initialCacheAgeSec) / 60);

    return (
        <div className="relative h-screen w-screen overflow-hidden bg-void-950 font-sans text-text-primary select-none">
            {/* Full-bleed 3D WebGL Canvas */}
            <div className="absolute inset-0 z-0">
                <Canvas camera={{ position: [0, 1.35, 3.1], fov: 42, near: 0.05, far: 100 }}>
                    <color attach="background" args={['#030304']} />
                    <EarthGlobe sunDirRef={sunDirRef} />
                    <SatelliteCloud
                        count={objectCount}
                        pendingFrameRef={pendingFrameRef}
                        onConsumedFrame={handleConsumedFrame}
                        regimeMask={regimeMask}
                        selectedIndex={selectedIndex}
                    />
                    <OrbitRibbon pathPoints={orbitPath} />
                    <OrbitControls enableDamping dampingFactor={0.07} minDistance={1.25} maxDistance={16} />
                    <PickerBridge onPickRay={handlePickRay} />
                </Canvas>
            </div>

            {/* Top-Left System Status Badge */}
            <header className="pointer-events-auto absolute top-4 left-4 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-slate-border/70 bg-void-900/80 px-4 py-2.5 shadow-2xl backdrop-blur-md">
                <div className="flex items-center gap-2">
                    <Radio className="h-4 w-4 text-cyan-glow" />
                    <span className="text-xs font-semibold tracking-[0.12em] text-text-primary uppercase">
                        {appName}
                    </span>
                </div>
                <div className="h-4 w-px bg-slate-border" />
                <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
                    <span>
                        <span className="text-text-muted">TRACKED </span>
                        <span className="text-cyan-glow">{(validCount || objectCount).toLocaleString()}</span>
                    </span>
                    <span>
                        <span className="text-text-muted">EPOCH AGE </span>
                        <span>{ageMin}m</span>
                    </span>
                    <span>
                        <span className="text-text-muted">FPS </span>
                        <span>{fps}</span>
                    </span>
                    <span>
                        <span className="text-text-muted">WASM </span>
                        <span>{propMs.toFixed(2)}ms</span>
                    </span>
                </div>
                {workerError && (
                    <span className="rounded bg-alert-crit/20 px-2 py-0.5 text-xs text-alert-crit">{workerError}</span>
                )}
            </header>

            {/* Left Catalog Search & Regime Filter Rail */}
            <aside className="pointer-events-auto absolute top-20 bottom-20 left-4 z-20 flex w-76 flex-col rounded-lg border border-slate-border/70 bg-void-900/80 p-3 shadow-2xl backdrop-blur-md">
                <div className="relative mb-2.5">
                    <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-text-muted" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search NORAD ID or Name..."
                        className="w-full rounded border border-slate-border bg-void-950/90 py-1.5 pr-3 pl-8 font-mono text-xs text-text-primary placeholder:text-text-muted focus:border-cyan-signal focus:outline-none"
                    />
                </div>

                <div className="mb-3 grid grid-cols-4 gap-1.5">
                    {REGIMES.map((r) => {
                        const active = (regimeMask & r.bit) !== 0;
                        return (
                            <button
                                key={r.id}
                                type="button"
                                onClick={() => toggleRegime(r.bit)}
                                className={`flex items-center justify-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] transition ${
                                    active
                                        ? 'border-cyan-signal/70 bg-slate-panel/50 text-text-primary'
                                        : 'border-slate-border/40 bg-void-950/50 text-text-muted opacity-60'
                                }`}
                            >
                                <span className={`h-1.5 w-1.5 rounded-full ${r.color}`} />
                                {r.id}
                            </button>
                        );
                    })}
                </div>

                <div className="mb-1.5 text-[10px] tracking-[0.12em] text-text-muted uppercase">
                    Catalog Objects ({searchHits.length})
                </div>
                <div className="flex-1 space-y-1 overflow-y-auto pr-1">
                    {searchHits.map((hit) => {
                        const isSelected = selectedIndex === hit.index;
                        return (
                            <button
                                key={hit.noradId}
                                type="button"
                                onClick={() => selectSatellite(hit.index)}
                                className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left transition ${
                                    isSelected
                                        ? 'border-cyan-glow bg-slate-panel/60 text-text-primary'
                                        : 'border-transparent bg-void-950/40 text-text-secondary hover:border-slate-border'
                                }`}
                            >
                                <div className="min-w-0">
                                    <div className="truncate text-xs font-medium">{hit.name}</div>
                                    <div className="font-mono text-[10px] text-text-muted tabular-nums">
                                        NORAD {hit.noradId}
                                    </div>
                                </div>
                                <span className="ml-2 rounded bg-slate-border/60 px-1.5 py-0.5 font-mono text-[10px] text-cyan-glow">
                                    {hit.regime}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </aside>

            {/* Right Satellite Telemetry Inspector Drawer */}
            {telemetry && (
                <aside className="pointer-events-auto absolute top-20 right-4 z-20 w-80 rounded-lg border border-slate-border/70 bg-void-900/85 p-4 shadow-2xl backdrop-blur-md">
                    <div className="mb-3 flex items-start justify-between">
                        <div>
                            <div className="text-[10px] tracking-[0.12em] text-cyan-glow uppercase">
                                {telemetry.regime} // NORAD {telemetry.noradId}
                            </div>
                            <h2 className="mt-0.5 text-base font-semibold text-text-primary">{telemetry.name}</h2>
                            {telemetry.objectId && (
                                <div className="font-mono text-[11px] text-text-muted">COSPAR {telemetry.objectId}</div>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => selectSatellite(null)}
                            className="rounded p-1 text-text-muted hover:bg-slate-border/40 hover:text-text-primary"
                            aria-label="Close inspector"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 font-mono tabular-nums">
                        <div className="rounded border border-slate-border/50 bg-void-950/70 p-2.5">
                            <div className="text-[10px] text-text-muted uppercase">Altitude</div>
                            <div className="mt-0.5 text-lg font-semibold text-text-primary">
                                {telemetry.altKm.toFixed(1)}{' '}
                                <span className="text-xs font-normal text-text-muted">km</span>
                            </div>
                        </div>
                        <div className="rounded border border-slate-border/50 bg-void-950/70 p-2.5">
                            <div className="text-[10px] text-text-muted uppercase">Velocity</div>
                            <div className="mt-0.5 text-lg font-semibold text-text-primary">
                                {telemetry.speedKms.toFixed(2)}{' '}
                                <span className="text-xs font-normal text-text-muted">km/s</span>
                            </div>
                        </div>
                        <div className="rounded border border-slate-border/50 bg-void-950/70 p-2.5">
                            <div className="text-[10px] text-text-muted uppercase">Latitude</div>
                            <div className="mt-0.5 text-sm text-text-primary">{telemetry.latDeg.toFixed(4)}°</div>
                        </div>
                        <div className="rounded border border-slate-border/50 bg-void-950/70 p-2.5">
                            <div className="text-[10px] text-text-muted uppercase">Longitude</div>
                            <div className="mt-0.5 text-sm text-text-primary">{telemetry.lonDeg.toFixed(4)}°</div>
                        </div>
                        <div className="rounded border border-slate-border/50 bg-void-950/70 p-2.5">
                            <div className="text-[10px] text-text-muted uppercase">Inclination</div>
                            <div className="mt-0.5 text-sm text-text-primary">
                                {telemetry.inclinationDeg.toFixed(2)}°
                            </div>
                        </div>
                        <div className="rounded border border-slate-border/50 bg-void-950/70 p-2.5">
                            <div className="text-[10px] text-text-muted uppercase">Period</div>
                            <div className="mt-0.5 text-sm text-text-primary">{telemetry.periodMin.toFixed(1)} min</div>
                        </div>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between rounded border border-slate-border/40 bg-void-950/50 px-3 py-1.5 font-mono text-[11px] tabular-nums">
                        <span className="text-text-muted">ECCENTRICITY</span>
                        <span className="text-text-secondary">{telemetry.eccentricity.toFixed(6)}</span>
                    </div>
                </aside>
            )}

            {/* Bottom Timeline & Warp Controls */}
            <footer className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-slate-border/70 bg-void-900/85 px-4 py-2 shadow-2xl backdrop-blur-md">
                <button
                    type="button"
                    onClick={togglePause}
                    className="flex h-8 w-8 items-center justify-center rounded border border-cyan-signal/60 bg-slate-panel/50 text-cyan-glow hover:bg-slate-panel"
                    aria-label={paused ? 'Play simulation' : 'Pause simulation'}
                >
                    {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                </button>

                <div className="flex items-center gap-1">
                    {WARP_OPTIONS.map((w) => (
                        <button
                            key={w.value}
                            type="button"
                            onClick={() => changeWarp(w.value)}
                            className={`rounded px-2.5 py-1 font-mono text-xs transition ${
                                timeWarp === w.value
                                    ? 'bg-cyan-signal text-void-950 font-semibold'
                                    : 'bg-void-950/60 text-text-secondary hover:text-text-primary'
                            }`}
                        >
                            {w.label}
                        </button>
                    ))}
                </div>

                <div className="h-4 w-px bg-slate-border" />
                <div className="font-mono text-xs text-text-primary tabular-nums">
                    {new Date(simTimeMs).toISOString().replace('T', ' ').slice(0, 19)} UTC
                </div>
            </footer>
        </div>
    );
}
