interface TelemetrySparklineProps {
    altHistory: number[];
    velHistory: number[];
}

function buildSparkPath(values: number[], width: number, height: number): string {
    if (values.length < 2) return '';
    let min = values[0];
    let max = values[0];
    for (const v of values) {
        if (v < min) min = v;
        if (v > max) max = v;
    }
    const span = Math.max(max - min, 1e-4);
    return values
        .map((v, i) => {
            const x = (i / (values.length - 1)) * width;
            const y = height - 4 - ((v - min) / span) * (height - 8);
            return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ');
}

export function TelemetrySparkline({ altHistory, velHistory }: TelemetrySparklineProps) {
    const altPath = buildSparkPath(altHistory, 136, 34);
    const velPath = buildSparkPath(velHistory, 136, 34);

    return (
        <div className="grid grid-cols-2 gap-2">
            <div className="hud-subcard rounded-md p-2">
                <div className="mb-1 flex items-center justify-between font-mono text-[9px] text-[#64748B] uppercase">
                    <span>ALT TREND</span>
                    <span className="text-[#38BDF8] tabular-nums">
                        {altHistory.length > 0 ? `${altHistory[altHistory.length - 1].toFixed(1)} km` : '—'}
                    </span>
                </div>
                <svg viewBox="0 0 136 34" className="h-8 w-full">
                    {altPath && <path d={altPath} fill="none" stroke="#38BDF8" strokeWidth="1.4" />}
                </svg>
            </div>
            <div className="hud-subcard rounded-md p-2">
                <div className="mb-1 flex items-center justify-between font-mono text-[9px] text-[#64748B] uppercase">
                    <span>VEL TREND</span>
                    <span className="text-[#10B981] tabular-nums">
                        {velHistory.length > 0 ? `${velHistory[velHistory.length - 1].toFixed(2)} km/s` : '—'}
                    </span>
                </div>
                <svg viewBox="0 0 136 34" className="h-8 w-full">
                    {velPath && <path d={velPath} fill="none" stroke="#10B981" strokeWidth="1.4" />}
                </svg>
            </div>
        </div>
    );
}
