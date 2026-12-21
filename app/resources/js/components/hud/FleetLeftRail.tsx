import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { ConstellationFilter, OrbitRegime, SearchHit } from '../orbital/types';

interface FleetLeftRailProps {
    collapsed: boolean;
    onToggleCollapse: () => void;
    regimeMask: number;
    onToggleRegime: (bit: number) => void;
    regimeCounts: { leo: number; meo: number; geo: number; heo: number };
    constellation: ConstellationFilter;
    onSelectConstellation: (c: ConstellationFilter) => void;
    searchQuery: string;
    onSearchQueryChange: (q: string) => void;
    windowOffset: number;
    windowTotal: number;
    windowHits: SearchHit[];
    onRequestWindow: (offset: number) => void;
    selectedIndex: number | null;
    onSelectSatellite: (index: number) => void;
}

const REGIMES: { id: OrbitRegime; bit: number; band: string; color: string; dot: string }[] = [
    { id: 'LEO', bit: 1, band: '<2,000 km', color: '#38BDF8', dot: 'bg-[#38BDF8]' },
    { id: 'MEO', bit: 2, band: '2k–35k km', color: '#F59E0B', dot: 'bg-[#F59E0B]' },
    { id: 'GEO', bit: 4, band: '35,786 km', color: '#A78BFA', dot: 'bg-[#A78BFA]' },
    { id: 'HEO', bit: 8, band: 'e ≥ 0.25', color: '#FB7185', dot: 'bg-[#FB7185]' },
];

const CONSTELLATIONS: ConstellationFilter[] = ['ALL', 'STATIONS', 'STARLINK', 'GNSS', 'WEATHER', 'DEBRIS'];

const ROW_HEIGHT = 44;
const VISIBLE_BUFFER = 28;

export function FleetLeftRail({
    collapsed,
    onToggleCollapse,
    regimeMask,
    onToggleRegime,
    regimeCounts,
    constellation,
    onSelectConstellation,
    searchQuery,
    onSearchQueryChange,
    windowOffset,
    windowTotal,
    windowHits,
    onRequestWindow,
    selectedIndex,
    onSelectSatellite,
}: FleetLeftRailProps) {
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const [scrollTop, setScrollTop] = useState(0);

    const totalAll = Math.max(regimeCounts.leo + regimeCounts.meo + regimeCounts.geo + regimeCounts.heo, 1);

    const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const top = e.currentTarget.scrollTop;
        setScrollTop(top);
        const firstIdx = Math.max(0, Math.floor(top / ROW_HEIGHT) - 6);
        if (Math.abs(firstIdx - windowOffset) >= 12) {
            onRequestWindow(firstIdx);
        }
    };

    if (collapsed) {
        return (
            <button
                type="button"
                onClick={onToggleCollapse}
                title="Expand Fleet Browser ([)"
                className="hud-glass pointer-events-auto absolute top-16 left-3 z-20 flex items-center gap-1.5 rounded-md px-2.5 py-2 font-mono text-[10px] tracking-wider text-[#94A3B8] uppercase transition hover:border-[#38BDF8]/40 hover:text-[#F1F5F9]"
            >
                <ChevronRight className="h-3.5 w-3.5 text-[#38BDF8]" />
                <span>FLEET</span>
            </button>
        );
    }

    const totalHeight = windowTotal * ROW_HEIGHT;

    return (
        <aside className="hud-glass hud-brackets pointer-events-auto absolute top-16 bottom-16 left-3 z-20 flex w-[276px] flex-col rounded-md p-3">
            {/* Header */}
            <div className="mb-2.5 flex items-center justify-between">
                <span className="font-mono text-[10px] font-medium tracking-[0.14em] text-[#CBD5E1] uppercase">
                    01 // ORBIT REGIMES
                </span>
                <button
                    type="button"
                    onClick={onToggleCollapse}
                    title="Collapse Fleet Rail ([)"
                    className="rounded p-0.5 text-[#64748B] transition hover:bg-white/5 hover:text-[#F1F5F9]"
                >
                    <ChevronLeft className="h-3.5 w-3.5" />
                </button>
            </div>

            {/* Proportional Stacked Density Bar */}
            <div className="mb-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-white/5">
                <div style={{ width: `${(regimeCounts.leo / totalAll) * 100}%` }} className="bg-[#38BDF8]" />
                <div style={{ width: `${(regimeCounts.meo / totalAll) * 100}%` }} className="bg-[#F59E0B]" />
                <div style={{ width: `${(regimeCounts.geo / totalAll) * 100}%` }} className="bg-[#A78BFA]" />
                <div style={{ width: `${(regimeCounts.heo / totalAll) * 100}%` }} className="bg-[#FB7185]" />
            </div>

            {/* 4 Interactive Regime Rows */}
            <div className="mb-3 space-y-1">
                {REGIMES.map((r) => {
                    const active = (regimeMask & r.bit) !== 0;
                    const count =
                        r.id === 'LEO'
                            ? regimeCounts.leo
                            : r.id === 'MEO'
                              ? regimeCounts.meo
                              : r.id === 'GEO'
                                ? regimeCounts.geo
                                : regimeCounts.heo;

                    return (
                        <button
                            key={r.id}
                            type="button"
                            onClick={() => onToggleRegime(r.bit)}
                            className={`flex w-full items-center justify-between rounded px-2 py-1 text-left transition ${
                                active
                                    ? 'hud-subcard text-[#F1F5F9] hover:border-[#38BDF8]/40'
                                    : 'border border-transparent bg-transparent text-[#64748B] opacity-55 hover:opacity-80'
                            }`}
                        >
                            <span className="flex items-center gap-2">
                                <span className={`h-2 w-2 rounded-full ${r.dot}`} />
                                <span className="font-mono text-[11px] font-medium">{r.id}</span>
                                <span className="text-[10px] text-[#64748B]">{r.band}</span>
                            </span>
                            <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                                {count.toLocaleString()}
                            </span>
                        </button>
                    );
                })}
            </div>

            {/* Section 02: Quick Constellations */}
            <div className="mb-1.5 font-mono text-[10px] font-medium tracking-[0.14em] text-[#CBD5E1] uppercase">
                02 // CONSTELLATIONS
            </div>
            <div className="mb-3 flex flex-wrap gap-1">
                {CONSTELLATIONS.map((c) => {
                    const active = constellation === c;
                    return (
                        <button
                            key={c}
                            type="button"
                            onClick={() => {
                                onSelectConstellation(c);
                                if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
                            }}
                            className={`rounded px-2 py-0.5 font-mono text-[10px] tracking-wider transition ${
                                active
                                    ? 'border border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]'
                                    : 'border border-white/10 bg-[#0F1622]/50 text-[#7C8DA6] hover:text-[#F1F5F9]'
                            }`}
                        >
                            {c}
                        </button>
                    );
                })}
            </div>

            {/* Section 03: Catalog Index + Windowed List */}
            <div className="mb-1.5 flex items-center justify-between">
                <span className="font-mono text-[10px] font-medium tracking-[0.14em] text-[#CBD5E1] uppercase">
                    03 // CATALOG INDEX
                </span>
                <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                    {windowTotal.toLocaleString()}
                </span>
            </div>

            <div className="relative mb-2">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-[#64748B]" />
                <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                        onSearchQueryChange(e.target.value);
                        if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
                    }}
                    placeholder="Filter name or NORAD ID..."
                    className="w-full rounded border border-white/10 bg-[#030508]/75 py-1.5 pr-2.5 pl-8 font-mono text-[11px] text-[#F1F5F9] placeholder:text-[#64748B] focus:border-[#38BDF8]/60 focus:outline-none"
                />
            </div>

            <div
                ref={scrollContainerRef}
                onScroll={handleScroll}
                className="hud-scroll relative flex-1 overflow-y-auto pr-1"
            >
                <div style={{ height: `${totalHeight}px`, position: 'relative' }}>
                    {windowHits.slice(0, VISIBLE_BUFFER * 2).map((hit, i) => {
                        const rowIndex = windowOffset + i;
                        const isSelected = selectedIndex === hit.index;
                        const accent =
                            hit.regime === 'LEO'
                                ? 'bg-[#38BDF8]'
                                : hit.regime === 'MEO'
                                  ? 'bg-[#F59E0B]'
                                  : hit.regime === 'GEO'
                                    ? 'bg-[#A78BFA]'
                                    : 'bg-[#FB7185]';

                        return (
                            <button
                                key={`${hit.noradId}-${rowIndex}`}
                                type="button"
                                onClick={() => onSelectSatellite(hit.index)}
                                style={{
                                    position: 'absolute',
                                    top: `${rowIndex * ROW_HEIGHT}px`,
                                    left: 0,
                                    right: 0,
                                    height: `${ROW_HEIGHT - 4}px`,
                                }}
                                className={`flex items-center justify-between overflow-hidden rounded border px-2 text-left transition ${
                                    isSelected
                                        ? 'border-[#38BDF8]/70 bg-[#38BDF8]/12 text-[#F1F5F9]'
                                        : 'border-white/5 bg-[#0F1622]/45 text-[#CBD5E1] hover:border-white/20 hover:bg-[#0F1622]/80'
                                }`}
                            >
                                <span className={`mr-2 h-5 w-0.5 shrink-0 rounded-full ${accent}`} />
                                <div className="min-w-0 flex-1">
                                    <div className="truncate text-[11px] font-medium">{hit.name}</div>
                                    <div className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                        #{hit.noradId}
                                    </div>
                                </div>
                                <span className="ml-2 rounded border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[9px] text-[#94A3B8]">
                                    {hit.regime}
                                </span>
                            </button>
                        );
                    })}
                </div>
                {scrollTop >= 0 && windowTotal === 0 && (
                    <div className="py-6 text-center font-mono text-[11px] text-[#64748B]">NO MATCHING OBJECTS</div>
                )}
            </div>
        </aside>
    );
}
