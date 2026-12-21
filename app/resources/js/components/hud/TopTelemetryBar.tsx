import { Eye, EyeOff, Globe, Orbit, Radar, Search, Sun } from 'lucide-react';
import type { CameraPreset } from '../orbital/types';

interface TopTelemetryBarProps {
    trackedCount: number;
    catalogSource: string;
    cacheAgeMin: number;
    showTerminator: boolean;
    onToggleTerminator: () => void;
    showGraticule: boolean;
    onToggleGraticule: () => void;
    showSwath: boolean;
    onToggleSwath: () => void;
    showOrbit: boolean;
    onToggleOrbit: () => void;
    cameraPreset: CameraPreset;
    onSelectPreset: (preset: CameraPreset) => void;
    hasSelection: boolean;
    perfTextRef: React.RefObject<HTMLSpanElement | null>;
    onOpenPalette: () => void;
    onToggleZen: () => void;
    workerError: string | null;
}

const PRESETS: { id: CameraPreset; label: string; title: string }[] = [
    { id: 'GLOBAL', label: 'GLB', title: 'Global Oblique View' },
    { id: 'POLAR', label: 'POL', title: 'Polar Top-Down View' },
    { id: 'GEO', label: 'GEO', title: 'Geostationary Belt View' },
    { id: 'FOCUS', label: 'FOC', title: 'Focus Selected Target' },
];

export function TopTelemetryBar({
    trackedCount,
    catalogSource,
    cacheAgeMin,
    showTerminator,
    onToggleTerminator,
    showGraticule,
    onToggleGraticule,
    showSwath,
    onToggleSwath,
    showOrbit,
    onToggleOrbit,
    cameraPreset,
    onSelectPreset,
    hasSelection,
    perfTextRef,
    onOpenPalette,
    onToggleZen,
    workerError,
}: TopTelemetryBarProps) {
    const isDemo = catalogSource.startsWith('demo');

    return (
        <header className="hud-glass hud-brackets pointer-events-auto absolute top-3 right-3 left-3 z-20 flex h-11 items-center justify-between gap-3 rounded-md px-3.5">
            {/* Left: Brand + Live Status + Tracked Counter */}
            <div className="flex min-w-0 items-center gap-3">
                <div className="flex items-center gap-2">
                    <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#10B981] opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-[#10B981]" />
                    </span>
                    <span className="font-[family-name:var(--font-display)] text-xs font-semibold tracking-[0.14em] text-[#F1F5F9] uppercase">
                        ORBITAL // SIM
                    </span>
                </div>

                <div className="hidden h-4 w-px bg-white/10 sm:block" />

                <div className="hidden items-center gap-2 font-mono text-[11px] tabular-nums sm:flex">
                    <span className="text-[#64748B]">TRACKED</span>
                    <span className="font-medium text-[#38BDF8]">{trackedCount.toLocaleString()}</span>
                </div>

                <span
                    className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] tracking-wider uppercase md:inline-block ${
                        isDemo
                            ? 'border border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]'
                            : 'border border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]'
                    }`}
                >
                    {isDemo ? 'DEMO CATALOG' : `SYNC ${cacheAgeMin}M AGO`}
                </span>

                {workerError && (
                    <span className="truncate rounded border border-[#F43F5E]/40 bg-[#F43F5E]/15 px-2 py-0.5 font-mono text-[10px] text-[#F43F5E]">
                        {workerError}
                    </span>
                )}
            </div>

            {/* Center: Command Palette Trigger */}
            <button
                type="button"
                onClick={onOpenPalette}
                className="hud-subcard hidden max-w-xs flex-1 items-center justify-between rounded px-3 py-1 text-left transition hover:border-[#38BDF8]/40 lg:flex"
            >
                <span className="flex items-center gap-2 text-[11px] text-[#94A3B8]">
                    <Search className="h-3.5 w-3.5 text-[#64748B]" />
                    <span className="truncate">Search NORAD ID, satellite, constellation...</span>
                </span>
                <kbd className="ml-2 shrink-0 whitespace-nowrap rounded border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-[#7C8DA6]">
                    Ctrl K
                </kbd>
            </button>

            {/* Right: Layer Toggles, Camera Presets, Perf Pill, Zen */}
            <div className="flex items-center gap-2">
                <div className="flex items-center gap-0.5 rounded border border-white/10 bg-[#0F1622]/70 p-0.5">
                    <button
                        type="button"
                        onClick={onToggleTerminator}
                        title="Toggle Day/Night Terminator"
                        className={`rounded p-1 transition ${
                            showTerminator ? 'bg-[#38BDF8]/20 text-[#38BDF8]' : 'text-[#64748B] hover:text-[#CBD5E1]'
                        }`}
                    >
                        <Sun className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={onToggleGraticule}
                        title="Toggle Lat/Lon Graticule"
                        className={`rounded p-1 transition ${
                            showGraticule ? 'bg-[#38BDF8]/20 text-[#38BDF8]' : 'text-[#64748B] hover:text-[#CBD5E1]'
                        }`}
                    >
                        <Globe className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={onToggleSwath}
                        title="Toggle Sensor Swath Cone"
                        className={`rounded p-1 transition ${
                            showSwath ? 'bg-[#38BDF8]/20 text-[#38BDF8]' : 'text-[#64748B] hover:text-[#CBD5E1]'
                        }`}
                    >
                        <Radar className="h-3.5 w-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={onToggleOrbit}
                        title="Toggle Orbit Trajectory Ribbon"
                        className={`rounded p-1 transition ${
                            showOrbit ? 'bg-[#38BDF8]/20 text-[#38BDF8]' : 'text-[#64748B] hover:text-[#CBD5E1]'
                        }`}
                    >
                        <Orbit className="h-3.5 w-3.5" />
                    </button>
                </div>

                <div className="hidden items-center rounded border border-white/10 bg-[#0F1622]/70 p-0.5 font-mono text-[10px] sm:flex">
                    {PRESETS.map((p) => {
                        const disabled = p.id === 'FOCUS' && !hasSelection;
                        const active = cameraPreset === p.id;
                        return (
                            <button
                                key={p.id}
                                type="button"
                                disabled={disabled}
                                title={p.title}
                                onClick={() => onSelectPreset(p.id)}
                                className={`rounded px-2 py-0.5 transition ${
                                    active
                                        ? 'bg-[#38BDF8] font-semibold text-[#030508]'
                                        : disabled
                                          ? 'cursor-not-allowed text-[#475569]'
                                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                }`}
                            >
                                {p.label}
                            </button>
                        );
                    })}
                </div>

                <span
                    ref={perfTextRef}
                    className="hidden rounded border border-white/10 bg-[#0F1622]/70 px-2 py-1 font-mono text-[10px] text-[#94A3B8] tabular-nums xl:inline-block"
                >
                    60 FPS · 0.0ms
                </span>

                <button
                    type="button"
                    onClick={onToggleZen}
                    title="Zen Mode (H)"
                    className="rounded border border-white/10 bg-[#0F1622]/70 p-1.5 text-[#94A3B8] transition hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]"
                >
                    {showTerminator || showOrbit ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
            </div>
        </header>
    );
}
