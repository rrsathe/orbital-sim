import { useEffect, useRef, useState } from 'react';
import { Compass, EyeOff, RotateCcw, Search, X } from 'lucide-react';
import type { CameraPreset, SearchHit } from '../orbital/types';

interface CommandPaletteProps {
    open: boolean;
    onClose: () => void;
    hits: SearchHit[];
    onQueryChange: (q: string) => void;
    onSelectSatellite: (index: number) => void;
    onSelectPreset: (preset: CameraPreset) => void;
    onToggleZen: () => void;
    onSnapLive: () => void;
}

export function CommandPalette({
    open,
    onClose,
    hits,
    onQueryChange,
    onSelectSatellite,
    onSelectPreset,
    onToggleZen,
    onSnapLive,
}: CommandPaletteProps) {
    const [query, setQuery] = useState('');
    const [activeIdx, setActiveIdx] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);

    const actions = [
        { id: 'glb', label: 'Switch to Global Oblique View', icon: Compass, run: () => onSelectPreset('GLOBAL') },
        { id: 'pol', label: 'Switch to Polar Top-Down View', icon: Compass, run: () => onSelectPreset('POLAR') },
        { id: 'geo', label: 'Switch to GEO Ring View', icon: Compass, run: () => onSelectPreset('GEO') },
        { id: 'zen', label: 'Toggle Zen Mode (Hide HUD)', icon: EyeOff, run: onToggleZen },
        { id: 'live', label: 'Reset Simulation Clock to Live UTC', icon: RotateCcw, run: onSnapLive },
    ];

    useEffect(() => {
        if (open) {
            setQuery('');
            setActiveIdx(0);
            onQueryChange('');
            setTimeout(() => inputRef.current?.focus(), 20);
        }
    }, [open, onQueryChange]);

    if (!open) return null;

    const totalItems = hits.length + actions.length;

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
        } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActiveIdx((prev) => (totalItems > 0 ? (prev + 1) % totalItems : 0));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActiveIdx((prev) => (totalItems > 0 ? (prev - 1 + totalItems) % totalItems : 0));
        } else if (e.key === 'Enter' && totalItems > 0) {
            e.preventDefault();
            if (activeIdx < hits.length) {
                onSelectSatellite(hits[activeIdx].index);
                onClose();
            } else {
                const action = actions[activeIdx - hits.length];
                action?.run();
                onClose();
            }
        }
    };

    return (
        <div
            className="fixed inset-0 z-40 flex items-start justify-center bg-black/55 pt-20 backdrop-blur-xs"
            onClick={onClose}
        >
            <div
                className="hud-glass hud-brackets w-full max-w-lg overflow-hidden rounded-lg"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={handleKeyDown}
            >
                <div className="flex items-center border-b border-white/10 px-3.5 py-2.5">
                    <Search className="mr-2.5 h-4 w-4 text-[#38BDF8]" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(e) => {
                            const val = e.target.value;
                            setQuery(val);
                            setActiveIdx(0);
                            onQueryChange(val);
                        }}
                        placeholder="Search NORAD ID, satellite name, or command..."
                        className="flex-1 bg-transparent font-mono text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none"
                    />
                    <button type="button" onClick={onClose} className="rounded p-1 text-[#64748B] hover:text-[#F1F5F9]">
                        <X className="h-4 w-4" />
                    </button>
                </div>

                <div className="hud-scroll max-h-80 overflow-y-auto p-2">
                    {hits.length > 0 && (
                        <div className="mb-2">
                            <div className="px-2 py-1 font-mono text-[10px] tracking-[0.14em] text-[#64748B] uppercase">
                                Spacecraft & Debris
                            </div>
                            {hits.map((hit, i) => (
                                <button
                                    key={hit.noradId}
                                    type="button"
                                    onClick={() => {
                                        onSelectSatellite(hit.index);
                                        onClose();
                                    }}
                                    className={`flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left transition ${
                                        activeIdx === i
                                            ? 'bg-[#38BDF8]/18 text-[#F1F5F9]'
                                            : 'text-[#CBD5E1] hover:bg-white/5'
                                    }`}
                                >
                                    <span className="truncate text-xs font-medium">{hit.name}</span>
                                    <span className="ml-2 flex items-center gap-2 font-mono text-[10px] text-[#7C8DA6] tabular-nums">
                                        <span>#{hit.noradId}</span>
                                        <span className="rounded border border-white/10 px-1.5 py-0.5 text-[#38BDF8]">
                                            {hit.regime}
                                        </span>
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}

                    <div>
                        <div className="px-2 py-1 font-mono text-[10px] tracking-[0.14em] text-[#64748B] uppercase">
                            Quick Commands
                        </div>
                        {actions.map((act, idx) => {
                            const globalIdx = hits.length + idx;
                            const Icon = act.icon;
                            return (
                                <button
                                    key={act.id}
                                    type="button"
                                    onClick={() => {
                                        act.run();
                                        onClose();
                                    }}
                                    className={`flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-xs transition ${
                                        activeIdx === globalIdx
                                            ? 'bg-[#38BDF8]/18 text-[#F1F5F9]'
                                            : 'text-[#94A3B8] hover:bg-white/5 hover:text-[#F1F5F9]'
                                    }`}
                                >
                                    <Icon className="h-3.5 w-3.5 text-[#38BDF8]" />
                                    <span>{act.label}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}
