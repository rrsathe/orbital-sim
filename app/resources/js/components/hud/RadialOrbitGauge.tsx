interface RadialOrbitGaugeProps {
    phaseDeg: number;
    isEclipsed: boolean;
    periodMin: number;
    eccentricity: number;
}

export function RadialOrbitGauge({ phaseDeg, isEclipsed, periodMin, eccentricity }: RadialOrbitGaugeProps) {
    const r = 34;
    const cx = 44;
    const cy = 44;
    const circ = 2 * Math.PI * r;
    const normalized = ((phaseDeg % 360) + 360) % 360;
    const rad = ((normalized - 90) * Math.PI) / 180;
    const dotX = cx + r * Math.cos(rad);
    const dotY = cy + r * Math.sin(rad);

    // Approximate ~32% orbital shadow arc at bottom-left for LEO/MEO visual context
    const shadowArcLen = circ * 0.28;
    const sunlitArcLen = circ - shadowArcLen;

    return (
        <div className="hud-subcard flex items-center gap-3 rounded-md p-2.5">
            <svg width="88" height="88" viewBox="0 0 88 88" className="shrink-0">
                {/* Base Track */}
                <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(148, 163, 184, 0.14)" strokeWidth="3.5" />
                {/* Sunlit Arc */}
                <circle
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill="none"
                    stroke="#38BDF8"
                    strokeOpacity="0.55"
                    strokeWidth="3.5"
                    strokeDasharray={`${sunlitArcLen} ${shadowArcLen}`}
                    transform={`rotate(-40 ${cx} ${cy})`}
                />
                {/* Shadow Arc */}
                <circle
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill="none"
                    stroke="#64748B"
                    strokeOpacity="0.45"
                    strokeWidth="3.5"
                    strokeDasharray={`${shadowArcLen} ${sunlitArcLen}`}
                    strokeDashoffset={-sunlitArcLen}
                    transform={`rotate(-40 ${cx} ${cy})`}
                />
                {/* Perigee (top) & Apogee (bottom) ticks */}
                <line x1={cx} y1={cy - r - 4} x2={cx} y2={cy - r + 4} stroke="#10B981" strokeWidth="1.5" />
                <line x1={cx} y1={cy + r - 4} x2={cx} y2={cy + r + 4} stroke="#F59E0B" strokeWidth="1.5" />
                {/* Live Phase Marker */}
                <circle
                    cx={dotX}
                    cy={dotY}
                    r="4"
                    fill={isEclipsed ? '#94A3B8' : '#38BDF8'}
                    stroke="#030508"
                    strokeWidth="1.5"
                />
                {/* Center Readout */}
                <text
                    x={cx}
                    y={cy - 1}
                    textAnchor="middle"
                    className="fill-[#F1F5F9] font-mono text-[12px] font-semibold tabular-nums"
                >
                    {normalized.toFixed(0)}°
                </text>
                <text x={cx} y={cy + 11} textAnchor="middle" className="fill-[#64748B] font-mono text-[8px] uppercase">
                    PHASE
                </text>
            </svg>

            <div className="min-w-0 flex-1 space-y-1.5 font-mono text-[10px]">
                <div className="flex items-center justify-between">
                    <span className="text-[#64748B]">ILLUMINATION</span>
                    <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-medium ${
                            isEclipsed ? 'bg-[#64748B]/20 text-[#94A3B8]' : 'bg-[#10B981]/15 text-[#10B981]'
                        }`}
                    >
                        {isEclipsed ? 'UMBRA' : 'SUNLIT'}
                    </span>
                </div>
                <div className="flex items-center justify-between tabular-nums">
                    <span className="text-[#64748B]">ORBIT PERIOD</span>
                    <span className="text-[#F1F5F9]">{periodMin.toFixed(1)} min</span>
                </div>
                <div className="flex items-center justify-between tabular-nums">
                    <span className="text-[#64748B]">ECCENTRICITY</span>
                    <span className="text-[#F1F5F9]">{eccentricity.toFixed(5)}</span>
                </div>
            </div>
        </div>
    );
}
