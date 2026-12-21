import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Eye } from 'lucide-react';
import { Starfield } from '../components/orbital/Starfield';
import { EarthGlobe } from '../components/orbital/EarthGlobe';
import { Atmosphere } from '../components/orbital/Atmosphere';
import { EarthGraticule } from '../components/orbital/EarthGraticule';
import { SatelliteCloud, type PendingFrameBuffer } from '../components/orbital/SatelliteCloud';
import { OrbitRibbon } from '../components/orbital/OrbitRibbon';
import { CameraRig } from '../components/orbital/CameraRig';
import { ReticleProjector, TargetReticleOverlay } from '../components/orbital/TargetReticleOverlay';
import { TopTelemetryBar } from '../components/hud/TopTelemetryBar';
import { FleetLeftRail } from '../components/hud/FleetLeftRail';
import { InspectorRightDrawer } from '../components/hud/InspectorRightDrawer';
import { TimelineDock } from '../components/hud/TimelineDock';
import { CommandPalette } from '../components/hud/CommandPalette';
import workerAssetUrl from '../workers/propagator.worker.ts?worker&url';
import wasmAssetUrl from '../wasm/orbital-wasm/orbital_wasm_bg.wasm?url';
import type {
    CameraPreset,
    CatalogMeta,
    ConstellationFilter,
    SatelliteTelemetry,
    SearchHit,
    WorkerOutgoingMessage,
} from '../components/orbital/types';

interface DashboardProps {
    initialObjectCount: number;
    initialCacheAgeSec: number;
}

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
            if (dx * dx + dy * dy > 25) return;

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

function formatUtcClock(ms: number): { utc: string; doy: string } {
    const d = new Date(ms);
    const iso = d.toISOString();
    const datePart = iso.slice(0, 10).replace(/-/g, '.');
    const timePart = iso.slice(11, 21);
    const startOfYear = Date.UTC(d.getUTCFullYear(), 0, 1);
    const doyNum = Math.floor((ms - startOfYear) / 86_400_000) + 1;
    return {
        utc: `${datePart} · ${timePart} UTC`,
        doy: `DOY ${String(doyNum).padStart(3, '0')}`,
    };
}

export default function Dashboard({ initialObjectCount, initialCacheAgeSec }: DashboardProps) {
    const workerRef = useRef<Worker | null>(null);
    const pendingFrameRef = useRef<PendingFrameBuffer | null>(null);
    const sunDirRef = useRef<[number, number, number]>([1, 0, 0]);
    const selectedPosRef = useRef<THREE.Vector3 | null>(null);
    const reticleDomRef = useRef<HTMLDivElement | null>(null);
    const perfTextRef = useRef<HTMLSpanElement | null>(null);
    const clockTextRef = useRef<HTMLSpanElement | null>(null);
    const doyTextRef = useRef<HTMLSpanElement | null>(null);
    const simTimeMsRef = useRef(Date.now());
    const fpsFramesRef = useRef(0);
    const fpsLastRef = useRef(performance.now());
    const lastClockDomRef = useRef(0);

    const [objectCount, setObjectCount] = useState(initialObjectCount);
    const [catalogMeta, setCatalogMeta] = useState<CatalogMeta | null>(null);
    const [workerError, setWorkerError] = useState<string | null>(null);
    const [subsolarLatLon, setSubsolarLatLon] = useState<[number, number]>([0, 0]);

    // Layer & HUD toggles
    const [showTerminator, setShowTerminator] = useState(true);
    const [showGraticule, setShowGraticule] = useState(true);
    const [showSwath, setShowSwath] = useState(true);
    const [showOrbit, setShowOrbit] = useState(true);
    const [zenMode, setZenMode] = useState(false);
    const [leftCollapsed, setLeftCollapsed] = useState(false);
    const [rightCollapsed, setRightCollapsed] = useState(false);
    const [paletteOpen, setPaletteOpen] = useState(false);

    // Camera state
    const [cameraPreset, setCameraPreset] = useState<CameraPreset>('GLOBAL');
    const [presetSeq, setPresetSeq] = useState(0);
    const [chaseMode, setChaseMode] = useState(false);

    // Filter & Search state
    const [regimeMask, setRegimeMask] = useState(0b1111);
    const [constellation, setConstellation] = useState<ConstellationFilter>('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const [windowOffset, setWindowOffset] = useState(0);
    const [windowTotal, setWindowTotal] = useState(0);
    const [windowHits, setWindowHits] = useState<SearchHit[]>([]);
    const [paletteHits, setPaletteHits] = useState<SearchHit[]>([]);
    const [featuredTargets, setFeaturedTargets] = useState<SearchHit[]>([]);

    // Selection & Telemetry state
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    const [telemetry, setTelemetry] = useState<SatelliteTelemetry | null>(null);
    const [pastPath, setPastPath] = useState<Float32Array>(new Float32Array(0));
    const [futurePath, setFuturePath] = useState<Float32Array>(new Float32Array(0));
    const [groundTrack, setGroundTrack] = useState<Float32Array>(new Float32Array(0));
    const [altHistory, setAltHistory] = useState<number[]>([]);
    const [velHistory, setVelHistory] = useState<number[]>([]);
    const [swathHalfAngleDeg, setSwathHalfAngleDeg] = useState(28);

    // Clock state
    const [paused, setPaused] = useState(false);
    const [timeWarp, setTimeWarp] = useState(1);
    const [scrubOffsetHours, setScrubOffsetHours] = useState(0);

    useEffect(() => {
        void fetch('/api/catalog/meta')
            .then((r) => (r.ok ? r.json() : null))
            .then((data: CatalogMeta | null) => {
                if (data) setCatalogMeta(data);
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        const workerUrl = new URL(workerAssetUrl, window.location.origin);
        const wasmUrl = new URL(wasmAssetUrl, window.location.origin).href;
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
                setFeaturedTargets(msg.featured);
                worker.postMessage({
                    type: 'searchWindow',
                    query: '',
                    regimeMask: 0b1111,
                    constellation: 'ALL',
                    offset: 0,
                    limit: 56,
                });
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
                simTimeMsRef.current = msg.simTimeMs;

                // Imperative 60 FPS DOM updates (zero React re-renders)
                fpsFramesRef.current += 1;
                const now = performance.now();
                if (now - fpsLastRef.current >= 500) {
                    const computedFps = Math.round((fpsFramesRef.current * 1000) / (now - fpsLastRef.current));
                    if (perfTextRef.current) {
                        perfTextRef.current.textContent = `${computedFps} FPS · ${msg.propMs.toFixed(1)}ms`;
                    }
                    fpsFramesRef.current = 0;
                    fpsLastRef.current = now;
                    setSubsolarLatLon(msg.subsolarLatLon);
                }
                if (now - lastClockDomRef.current >= 100) {
                    lastClockDomRef.current = now;
                    const { utc, doy } = formatUtcClock(msg.simTimeMs);
                    if (clockTextRef.current) clockTextRef.current.textContent = utc;
                    if (doyTextRef.current) doyTextRef.current.textContent = doy;
                }
            } else if (msg.type === 'searchWindowResult') {
                setWindowTotal(msg.total);
                setWindowOffset(msg.offset);
                setWindowHits(msg.hits);
            } else if (msg.type === 'paletteSearchResult') {
                setPaletteHits(msg.hits);
            } else if (msg.type === 'selectResult') {
                setTelemetry(msg.telemetry);
                setPastPath(msg.pastPath);
                setFuturePath(msg.futurePath);
                setGroundTrack(msg.groundTrack);
                if (msg.telemetry) {
                    const alt = msg.telemetry.altKm;
                    const vel = msg.telemetry.speedKms;
                    setAltHistory((prev) => [...prev.slice(-39), alt]);
                    setVelHistory((prev) => [...prev.slice(-39), vel]);
                }
            } else if (msg.type === 'pickResult') {
                if (msg.index >= 0) {
                    setSelectedIndex(msg.index);
                    setRightCollapsed(false);
                    setAltHistory([]);
                    setVelHistory([]);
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
            type: 'searchWindow',
            query: searchQuery,
            regimeMask,
            constellation,
            offset: 0,
            limit: 56,
        });
    }, [searchQuery, regimeMask, constellation]);

    const handleRequestWindow = useCallback(
        (offset: number) => {
            workerRef.current?.postMessage({
                type: 'searchWindow',
                query: searchQuery,
                regimeMask,
                constellation,
                offset,
                limit: 56,
            });
        },
        [searchQuery, regimeMask, constellation],
    );

    const handlePaletteQuery = useCallback((q: string) => {
        workerRef.current?.postMessage({ type: 'paletteSearch', query: q, limit: 12 });
    }, []);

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
                maxAngleRad: 0.028,
            });
        },
        [regimeMask],
    );

    const selectSatellite = useCallback((idx: number | null) => {
        setSelectedIndex(idx);
        setAltHistory([]);
        setVelHistory([]);
        if (idx === null) {
            setChaseMode(false);
        } else {
            setRightCollapsed(false);
            setCameraPreset('FOCUS');
            setPresetSeq((s) => s + 1);
        }
        workerRef.current?.postMessage({ type: 'select', index: idx });
    }, []);

    const togglePause = useCallback(() => {
        setPaused((prev) => {
            const next = !prev;
            workerRef.current?.postMessage({ type: 'setClock', paused: next });
            return next;
        });
    }, []);

    const changeWarp = useCallback((warp: number) => {
        setTimeWarp(warp);
        workerRef.current?.postMessage({ type: 'setClock', timeWarp: warp });
    }, []);

    const stepMinutes = useCallback((deltaMin: number) => {
        const nextMs = simTimeMsRef.current + deltaMin * 60_000;
        simTimeMsRef.current = nextMs;
        workerRef.current?.postMessage({ type: 'setClock', simTimeMs: nextMs });
    }, []);

    const snapLive = useCallback(() => {
        const now = Date.now();
        simTimeMsRef.current = now;
        setScrubOffsetHours(0);
        setTimeWarp(1);
        setPaused(false);
        workerRef.current?.postMessage({ type: 'setClock', simTimeMs: now, timeWarp: 1, paused: false });
    }, []);

    const handleScrubHours = useCallback((hours: number) => {
        setScrubOffsetHours(hours);
        const targetMs = Date.now() + hours * 3_600_000;
        simTimeMsRef.current = targetMs;
        workerRef.current?.postMessage({ type: 'setClock', simTimeMs: targetMs });
    }, []);

    const selectPreset = useCallback((preset: CameraPreset) => {
        setChaseMode(false);
        setCameraPreset(preset);
        setPresetSeq((s) => s + 1);
    }, []);

    // Global Keyboard Shortcuts
    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            const typing = tag === 'INPUT' || tag === 'TEXTAREA';

            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault();
                setPaletteOpen((p) => !p);
                return;
            }
            if (e.key === '/' && !typing) {
                e.preventDefault();
                setPaletteOpen(true);
                return;
            }
            if (e.key === 'Escape') {
                if (paletteOpen) {
                    setPaletteOpen(false);
                } else if (selectedIndex !== null) {
                    selectSatellite(null);
                }
                return;
            }
            if (typing) return;

            if (e.code === 'Space') {
                e.preventDefault();
                togglePause();
            } else if (e.key.toLowerCase() === 'h') {
                setZenMode((z) => !z);
            } else if (e.key === '[') {
                setLeftCollapsed((c) => !c);
            } else if (e.key === ']') {
                setRightCollapsed((c) => !c);
            }
        };

        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [paletteOpen, selectedIndex, selectSatellite, togglePause]);

    const regimeCounts = catalogMeta?.regime_counts ?? { leo: objectCount, meo: 0, geo: 0, heo: 0 };
    const ageMin = Math.round((catalogMeta?.cache_age_sec ?? initialCacheAgeSec) / 60);
    const reticleLabel = telemetry
        ? `${telemetry.name} · ${telemetry.altKm.toFixed(1)} KM · ${telemetry.speedKms.toFixed(2)} KM/S`
        : null;

    return (
        <div className="relative h-screen w-screen overflow-hidden bg-[#030508] text-[#F1F5F9] select-none">
            {/* Full-Bleed 3D Canvas */}
            <div className="absolute inset-0 z-0">
                <Canvas dpr={[1, 2]} camera={{ position: [0.9, 1.25, 2.95], fov: 42, near: 0.05, far: 160 }}>
                    <color attach="background" args={['#030508']} />
                    <Starfield count={3200} />
                    <EarthGlobe sunDirRef={sunDirRef} showTerminator={showTerminator} />
                    <Atmosphere sunDirRef={sunDirRef} showTerminator={showTerminator} />
                    <EarthGraticule visible={showGraticule} />
                    <SatelliteCloud
                        count={objectCount}
                        pendingFrameRef={pendingFrameRef}
                        selectedPosRef={selectedPosRef}
                        onConsumedFrame={handleConsumedFrame}
                        regimeMask={regimeMask}
                        selectedIndex={selectedIndex}
                    />
                    <OrbitRibbon
                        pastPath={pastPath}
                        futurePath={futurePath}
                        regime={telemetry?.regime ?? null}
                        selectedPosRef={selectedPosRef}
                        swathHalfAngleDeg={swathHalfAngleDeg}
                        showOrbit={showOrbit}
                        showSwath={showSwath}
                    />
                    <CameraRig
                        preset={cameraPreset}
                        presetSeq={presetSeq}
                        chaseMode={chaseMode}
                        selectedPosRef={selectedPosRef}
                    />
                    <ReticleProjector selectedPosRef={selectedPosRef} reticleDomRef={reticleDomRef} />
                    <PickerBridge onPickRay={handlePickRay} />
                </Canvas>
            </div>

            {/* 2D Screen-Space Target Lock Reticle */}
            <TargetReticleOverlay reticleDomRef={reticleDomRef} label={reticleLabel} />

            {/* Mission-Control HUD */}
            {!zenMode ? (
                <>
                    <TopTelemetryBar
                        trackedCount={objectCount}
                        catalogSource={catalogMeta?.source ?? 'demo:synthetic'}
                        cacheAgeMin={ageMin}
                        showTerminator={showTerminator}
                        onToggleTerminator={() => setShowTerminator((v) => !v)}
                        showGraticule={showGraticule}
                        onToggleGraticule={() => setShowGraticule((v) => !v)}
                        showSwath={showSwath}
                        onToggleSwath={() => setShowSwath((v) => !v)}
                        showOrbit={showOrbit}
                        onToggleOrbit={() => setShowOrbit((v) => !v)}
                        cameraPreset={cameraPreset}
                        onSelectPreset={selectPreset}
                        hasSelection={selectedIndex !== null}
                        perfTextRef={perfTextRef}
                        onOpenPalette={() => setPaletteOpen(true)}
                        onToggleZen={() => setZenMode(true)}
                        workerError={workerError}
                    />

                    <FleetLeftRail
                        collapsed={leftCollapsed}
                        onToggleCollapse={() => setLeftCollapsed((c) => !c)}
                        regimeMask={regimeMask}
                        onToggleRegime={(bit) => setRegimeMask((prev) => (prev & bit ? prev & ~bit : prev | bit))}
                        regimeCounts={regimeCounts}
                        constellation={constellation}
                        onSelectConstellation={setConstellation}
                        searchQuery={searchQuery}
                        onSearchQueryChange={setSearchQuery}
                        windowOffset={windowOffset}
                        windowTotal={windowTotal}
                        windowHits={windowHits}
                        onRequestWindow={handleRequestWindow}
                        selectedIndex={selectedIndex}
                        onSelectSatellite={(idx) => selectSatellite(idx)}
                    />

                    <InspectorRightDrawer
                        collapsed={rightCollapsed}
                        onToggleCollapse={() => setRightCollapsed((c) => !c)}
                        telemetry={telemetry}
                        groundTrack={groundTrack}
                        subsolarLatLon={subsolarLatLon}
                        altHistory={altHistory}
                        velHistory={velHistory}
                        swathHalfAngleDeg={swathHalfAngleDeg}
                        onSwathAngleChange={setSwathHalfAngleDeg}
                        chaseMode={chaseMode}
                        onToggleChase={() => setChaseMode((c) => !c)}
                        onClearSelection={() => selectSatellite(null)}
                        featuredTargets={featuredTargets}
                        onSelectSatellite={(idx) => selectSatellite(idx)}
                        totalTracked={objectCount}
                        regimeCounts={regimeCounts}
                    />

                    <TimelineDock
                        paused={paused}
                        onTogglePause={togglePause}
                        timeWarp={timeWarp}
                        onChangeWarp={changeWarp}
                        onStepMinutes={stepMinutes}
                        onSnapLive={snapLive}
                        scrubOffsetHours={scrubOffsetHours}
                        onScrubHours={handleScrubHours}
                        clockTextRef={clockTextRef}
                        doyTextRef={doyTextRef}
                    />
                </>
            ) : (
                <button
                    type="button"
                    onClick={() => setZenMode(false)}
                    className="hud-glass pointer-events-auto absolute top-4 right-4 z-20 flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-[10px] tracking-wider text-[#CBD5E1] uppercase hover:border-[#38BDF8]/50"
                >
                    <Eye className="h-3.5 w-3.5 text-[#38BDF8]" />
                    <span>RESTORE HUD (H)</span>
                </button>
            )}

            <CommandPalette
                open={paletteOpen}
                onClose={() => setPaletteOpen(false)}
                hits={paletteHits}
                onQueryChange={handlePaletteQuery}
                onSelectSatellite={(idx) => selectSatellite(idx)}
                onSelectPreset={selectPreset}
                onToggleZen={() => setZenMode((z) => !z)}
                onSnapLive={snapLive}
            />
        </div>
    );
}
