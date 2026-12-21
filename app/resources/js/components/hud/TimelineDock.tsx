import { Pause, Play, Rewind, StepForward } from 'lucide-react';

interface TimelineDockProps {
    paused: boolean;
    onTogglePause: () => void;
    timeWarp: number;
    onChangeWarp: (warp: number) => void;
    onStepMinutes: (deltaMin: number) => void;
    onSnapLive: () => void;
    scrubOffsetHours: number;
    onScrubHours: (hours: number) => void;
    clockTextRef: React.RefObject<HTMLSpanElement | null>;
    doyTextRef: React.RefObject<HTMLSpanElement | null>;
}

const WARP_PRESETS = [1, 10, 60, 300, 1000];

export function TimelineDock({
    paused,
    onTogglePause,
    timeWarp,
    onChangeWarp,
    onStepMinutes,
    onSnapLive,
    scrubOffsetHours,
    onScrubHours,
    clockTextRef,
    doyTextRef,
}: TimelineDockProps) {
    return (
        <footer className="hud-glass hud-brackets pointer-events-auto absolute bottom-3 left-1/2 z-20 flex w-[calc(100%-24px)] max-w-[680px] -translate-x-1/2 flex-col gap-1.5 rounded-md px-3.5 py-2">
            {/* Top row: Transport + Warp + UTC Clock */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                    <button
                        type="button"
                        onClick={() => onChangeWarp(-60)}
                        title="Reverse 60x"
                        className={`rounded border p-1 transition ${
                            timeWarp < 0
                                ? 'border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]'
                                : 'border-white/10 bg-[#0F1622]/70 text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                    >
                        <Rewind className="h-3.5 w-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={onTogglePause}
                        title="Play / Pause (Space)"
                        className="flex h-7 w-7 items-center justify-center rounded border border-[#38BDF8]/50 bg-[#38BDF8]/15 text-[#38BDF8] transition hover:bg-[#38BDF8]/25"
                    >
                        {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                    </button>

                    <button
                        type="button"
                        onClick={() => onStepMinutes(1)}
                        title="Step +1 Minute"
                        className="rounded border border-white/10 bg-[#0F1622]/70 p-1 text-[#94A3B8] transition hover:text-[#F1F5F9]"
                    >
                        <StepForward className="h-3.5 w-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={onSnapLive}
                        className="ml-1 flex items-center gap-1.5 rounded border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-0.5 font-mono text-[10px] font-medium text-[#10B981] transition hover:bg-[#10B981]/20"
                    >
                        <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                        LIVE
                    </button>
                </div>

                {/* Warp Selector */}
                <div className="flex items-center gap-0.5 rounded border border-white/10 bg-[#0F1622]/70 p-0.5 font-mono text-[10px]">
                    {WARP_PRESETS.map((w) => (
                        <button
                            key={w}
                            type="button"
                            onClick={() => onChangeWarp(w)}
                            className={`rounded px-2 py-0.5 transition ${
                                timeWarp === w
                                    ? 'bg-[#38BDF8] font-semibold text-[#030508]'
                                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                        >
                            {w}×
                        </button>
                    ))}
                </div>

                {/* UTC Clock + DOY */}
                <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span ref={clockTextRef} className="font-medium text-[#F1F5F9]">
                        ----.--.-- · --:--:--.- UTC
                    </span>
                    <span
                        ref={doyTextRef}
                        className="hidden rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-[10px] text-[#7C8DA6] sm:inline-block"
                    >
                        DOY ---
                    </span>
                </div>
            </div>

            {/* Bottom row: ±12h Epoch Scrubber */}
            <div className="flex items-center gap-2.5">
                <span className="font-mono text-[9px] text-[#64748B] tabular-nums">-12H</span>
                <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.1}
                    value={scrubOffsetHours}
                    onChange={(e) => onScrubHours(Number(e.target.value))}
                    aria-label="Simulation time offset hours"
                    className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-white/10 accent-[#38BDF8]"
                />
                <span className="font-mono text-[9px] text-[#64748B] tabular-nums">+12H</span>
            </div>
        </footer>
    );
}
