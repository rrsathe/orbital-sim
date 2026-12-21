import { useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Crosshair, X } from 'lucide-react';
import type { SatelliteTelemetry, SearchHit } from '../orbital/types';
import { RadialOrbitGauge } from './RadialOrbitGauge';
import { GroundTrackMinimap } from './GroundTrackMinimap';
import { TelemetrySparkline } from './TelemetrySparkline';

interface InspectorRightDrawerProps {
    collapsed: boolean;
    onToggleCollapse: () => void;
    telemetry: SatelliteTelemetry | null;
    groundTrack: Float32Array;
    subsolarLatLon: [number, number];
    altHistory: number[];
    velHistory: number[];
    swathHalfAngleDeg: number;
    onSwathAngleChange: (deg: number) => void;
    chaseMode: boolean;
    onToggleChase: () => void;
    onClearSelection: () => void;
    featuredTargets: SearchHit[];
    onSelectSatellite: (index: number) => void;
    totalTracked: number;
    regimeCounts: { leo: number; meo: number; geo: number; heo: number };
}

function computeSwathDiameterKm(altKm: number, halfAngleDeg: number): { diameterKm: number; areaKm2: number } {
    const re = 6378.137;
    const rSat = re + Math.max(altKm, 100);
    const eta = (halfAngleDeg * Math.PI) / 180;
    const maxEta = Math.asin(Math.min(re / rSat, 0.9999));
    const clamped = Math.min(eta, maxEta * 0.96);
    const sinSum = Math.min((rSat / re) * Math.sin(clamped), 0.9999);
    const lambdaC = Math.max(Math.asin(sinSum) - clamped, 0.005);
    const radiusKm = re * lambdaC;
    return {
        diameterKm: 2 * radiusKm,
        areaKm2: Math.PI * radiusKm * radiusKm,
    };
}

export function InspectorRightDrawer({
    collapsed,
    onToggleCollapse,
    telemetry,
    groundTrack,
    subsolarLatLon,
    altHistory,
    velHistory,
    swathHalfAngleDeg,
    onSwathAngleChange,
    chaseMode,
    onToggleChase,
    onClearSelection,
    featuredTargets,
    onSelectSatellite,
    totalTracked,
    regimeCounts,
}: InspectorRightDrawerProps) {
    const [elementsOpen, setElementsOpen] = useState(false);

    if (collapsed) {
        return (
            <button
                type="button"
                onClick={onToggleCollapse}
                title="Expand Telemetry Inspector (])"
                className="hud-glass pointer-events-auto absolute top-16 right-3 z-20 flex items-center gap-1.5 rounded-md px-2.5 py-2 font-mono text-[10px] tracking-wider text-[#94A3B8] uppercase transition hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]"
            >
                <ChevronLeft className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span>INSPECTOR</span>
            </button>
        );
    }

    // State A: No Satellite Selected — Compact Orbital Environment Overview
    if (!telemetry) {
        return (
            <aside className="hud-glass hud-brackets pointer-events-auto absolute top-16 right-3 z-20 w-[336px] rounded-md p-3.5">
                <div className="mb-3 flex items-center justify-between">
                    <span className="font-mono text-[10px] font-medium tracking-[0.14em] text-[#CBD5E1] uppercase">
                        02 // ENVIRONMENT OVERVIEW
                    </span>
                    <button
                        type="button"
                        onClick={onToggleCollapse}
                        title="Collapse Inspector (])"
                        className="rounded p-0.5 text-[#64748B] hover:bg-white/5 hover:text-[#F1F5F9]"
                    >
                        <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                </div>

                <div className="mb-3 grid grid-cols-2 gap-2 font-mono tabular-nums">
                    <div className="hud-subcard rounded p-2.5">
                        <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">ACTIVE OBJECTS</div>
                        <div className="mt-0.5 text-lg font-medium text-[#F1F5F9]">{totalTracked.toLocaleString()}</div>
                    </div>
                    <div className="hud-subcard rounded p-2.5">
                        <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">SUBSOLAR PT</div>
                        <div className="mt-1 text-xs text-[#F1F5F9]">
                            {subsolarLatLon[0].toFixed(1)}°, {subsolarLatLon[1].toFixed(1)}°
                        </div>
                    </div>
                </div>

                <div className="mb-3 grid grid-cols-4 gap-1.5 font-mono text-[10px] tabular-nums">
                    <div className="hud-subcard rounded px-2 py-1.5 text-center">
                        <div className="text-[#38BDF8]">LEO</div>
                        <div className="text-[#CBD5E1]">{regimeCounts.leo}</div>
                    </div>
                    <div className="hud-subcard rounded px-2 py-1.5 text-center">
                        <div className="text-[#F59E0B]">MEO</div>
                        <div className="text-[#CBD5E1]">{regimeCounts.meo}</div>
                    </div>
                    <div className="hud-subcard rounded px-2 py-1.5 text-center">
                        <div className="text-[#A78BFA]">GEO</div>
                        <div className="text-[#CBD5E1]">{regimeCounts.geo}</div>
                    </div>
                    <div className="hud-subcard rounded px-2 py-1.5 text-center">
                        <div className="text-[#FB7185]">HEO</div>
                        <div className="text-[#CBD5E1]">{regimeCounts.heo}</div>
                    </div>
                </div>

                <div className="mb-1.5 font-mono text-[10px] tracking-[0.14em] text-[#7C8DA6] uppercase">
                    FEATURED TARGETS
                </div>
                <div className="space-y-1.5">
                    {featuredTargets.map((t) => (
                        <button
                            key={t.noradId}
                            type="button"
                            onClick={() => onSelectSatellite(t.index)}
                            className="hud-subcard flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left transition hover:border-[#38BDF8]/45"
                        >
                            <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-[#F1F5F9]">{t.name}</div>
                                <div className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                    NORAD #{t.noradId}
                                </div>
                            </div>
                            <span className="ml-2 rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9px] text-[#38BDF8]">
                                {t.regime}
                            </span>
                        </button>
                    ))}
                </div>
                <div className="mt-3 text-center font-mono text-[10px] text-[#64748B]">
                    Click any satellite on the globe to lock telemetry
                </div>
            </aside>
        );
    }

    const swath = computeSwathDiameterKm(telemetry.altKm, swathHalfAngleDeg);

    // State B: Satellite Selected — Full Aerospace Telemetry Inspector
    return (
        <aside className="hud-glass hud-brackets hud-scroll pointer-events-auto absolute top-16 right-3 bottom-16 z-20 flex w-[336px] flex-col gap-2.5 overflow-y-auto rounded-md p-3.5 [&>*]:shrink-0">
            {/* Target Header */}
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] tracking-[0.14em] uppercase">
                        <span className="text-[#38BDF8]">{telemetry.regime}</span>
                        <span className="text-[#64748B]">//</span>
                        <span className="text-[#94A3B8] tabular-nums">#{telemetry.noradId}</span>
                    </div>
                    <h2 className="mt-0.5 truncate font-[family-name:var(--font-display)] text-base font-semibold text-[#F1F5F9]">
                        {telemetry.name}
                    </h2>
                    {telemetry.objectId && (
                        <div className="font-mono text-[10px] text-[#64748B]">COSPAR {telemetry.objectId}</div>
                    )}
                </div>

                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={onToggleChase}
                        title="Lock Camera Chase"
                        className={`flex items-center gap-1 rounded border px-2 py-1 font-mono text-[10px] transition ${
                            chaseMode
                                ? 'border-[#38BDF8] bg-[#38BDF8]/20 text-[#38BDF8]'
                                : 'border-white/10 bg-[#0F1622]/70 text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                    >
                        <Crosshair className="h-3 w-3" />
                        <span>CHASE</span>
                    </button>
                    <button
                        type="button"
                        onClick={onClearSelection}
                        title="Unlock Target (Esc)"
                        className="rounded border border-white/10 bg-[#0F1622]/70 p-1 text-[#94A3B8] hover:text-[#F1F5F9]"
                    >
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            </div>

            {/* Radial Orbit Phase Gauge */}
            <RadialOrbitGauge
                phaseDeg={telemetry.meanAnomalyDeg}
                isEclipsed={telemetry.isEclipsed}
                periodMin={telemetry.periodMin}
                eccentricity={telemetry.eccentricity}
            />

            {/* 2x3 Primary Telemetry Matrix */}
            <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                <div className="hud-subcard rounded p-2">
                    <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">ALTITUDE</div>
                    <div className="mt-0.5 text-lg font-medium text-[#F1F5F9]">
                        {telemetry.altKm.toFixed(1)} <span className="text-[10px] font-normal text-[#64748B]">km</span>
                    </div>
                </div>
                <div className="hud-subcard rounded p-2">
                    <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">VELOCITY</div>
                    <div className="mt-0.5 text-lg font-medium text-[#F1F5F9]">
                        {telemetry.speedKms.toFixed(2)}{' '}
                        <span className="text-[10px] font-normal text-[#64748B]">km/s</span>
                    </div>
                </div>
                <div className="hud-subcard rounded p-2">
                    <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">LATITUDE</div>
                    <div className="mt-0.5 text-xs text-[#F1F5F9]">{telemetry.latDeg.toFixed(4)}°</div>
                </div>
                <div className="hud-subcard rounded p-2">
                    <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">LONGITUDE</div>
                    <div className="mt-0.5 text-xs text-[#F1F5F9]">{telemetry.lonDeg.toFixed(4)}°</div>
                </div>
                <div className="hud-subcard rounded p-2">
                    <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">INCLINATION</div>
                    <div className="mt-0.5 text-xs text-[#F1F5F9]">{telemetry.inclinationDeg.toFixed(2)}°</div>
                </div>
                <div className="hud-subcard rounded p-2">
                    <div className="text-[9px] tracking-[0.14em] text-[#64748B] uppercase">PERIOD</div>
                    <div className="mt-0.5 text-xs text-[#F1F5F9]">{telemetry.periodMin.toFixed(1)} min</div>
                </div>
            </div>

            {/* 2D Ground Track Minimap */}
            <GroundTrackMinimap
                groundTrack={groundTrack}
                latDeg={telemetry.latDeg}
                lonDeg={telemetry.lonDeg}
                subsolarLatLon={subsolarLatLon}
            />

            {/* Live Sparklines */}
            <TelemetrySparkline altHistory={altHistory} velHistory={velHistory} />

            {/* EO Footprint / Swath Control */}
            <div className="hud-subcard rounded-md p-2.5">
                <div className="mb-1.5 flex items-center justify-between font-mono text-[10px]">
                    <span className="tracking-[0.14em] text-[#64748B] uppercase">SENSOR HALF-ANGLE</span>
                    <span className="text-[#38BDF8] tabular-nums">{swathHalfAngleDeg}°</span>
                </div>
                <input
                    type="range"
                    min={15}
                    max={55}
                    step={1}
                    value={swathHalfAngleDeg}
                    onChange={(e) => onSwathAngleChange(Number(e.target.value))}
                    aria-label="Sensor half-angle degrees"
                    className="mb-2 h-1 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-[#38BDF8]"
                />
                <div className="flex items-center justify-between font-mono text-[10px] text-[#94A3B8] tabular-nums">
                    <span>SWATH Ø {swath.diameterKm.toFixed(0)} km</span>
                    <span>AREA {(swath.areaKm2 / 1e6).toFixed(2)}M km²</span>
                </div>
            </div>

            {/* Classical Elements Accordion */}
            <div className="hud-subcard rounded-md">
                <button
                    type="button"
                    onClick={() => setElementsOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between px-2.5 py-2 font-mono text-[10px] tracking-[0.14em] text-[#94A3B8] uppercase hover:text-[#F1F5F9]"
                >
                    <span>CLASSICAL ELEMENTS (OMM)</span>
                    <ChevronDown className={`h-3.5 w-3.5 transition-transform ${elementsOpen ? 'rotate-180' : ''}`} />
                </button>
                {elementsOpen && (
                    <div className="space-y-1 border-t border-white/10 px-2.5 py-2 font-mono text-[10px] tabular-nums">
                        <div className="flex justify-between">
                            <span className="text-[#64748B]">RAAN (Ω)</span>
                            <span>{telemetry.raanDeg.toFixed(3)}°</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-[#64748B]">ARG PERIGEE (ω)</span>
                            <span>{telemetry.argPericenterDeg.toFixed(3)}°</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-[#64748B]">MEAN MOTION</span>
                            <span>{telemetry.meanMotion.toFixed(6)} rev/d</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-[#64748B]">BSTAR DRAG</span>
                            <span>{telemetry.bstar.toExponential(3)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-[#64748B]">EPOCH UTC</span>
                            <span>{new Date(telemetry.epochUnixMs).toISOString().slice(0, 19)}Z</span>
                        </div>
                    </div>
                )}
            </div>
        </aside>
    );
}
