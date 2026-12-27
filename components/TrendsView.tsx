import React, { useEffect, useMemo, useState } from 'react';
import { Client, Project, TimeBlock } from '../types';
import { BlockFilters, getActualBlocks } from '../services/api';
import { Heatmap } from './Heatmap';
import { calculateScheduleMetrics, formatDuration, getPeakProductiveHour, getTotalProductiveMinutes } from '../utils/analytics';

interface TrendsViewProps {
    clients: Client[];
    projects: Project[];
    /** Actual blocks for the currently selected day/week (used for adherence). */
    currentActualBlocks: TimeBlock[];
    /** Planned blocks for the currently selected day/week (used for adherence). */
    plannedBlocks: TimeBlock[];
    /** In-memory actual blocks used in Guest Mode (all dates). */
    guestBlocks: TimeBlock[];
    isGuest: boolean;
}

interface BreakdownRow {
    id: string;
    label: string;
    minutes: number;
    percentage: number;
}

const buildBreakdown = (
    blocks: TimeBlock[],
    field: 'projectId' | 'clientId',
    names: Map<string, string>,
    fallbackLabel: string
): BreakdownRow[] => {
    const productive = blocks.filter(b => b.type !== 'break');
    const total = productive.reduce((sum, b) => sum + b.durationMinutes, 0);
    if (total === 0) return [];

    const totals = new Map<string, number>();
    productive.forEach(b => {
        const key = (b[field] as string | null | undefined) || 'none';
        totals.set(key, (totals.get(key) || 0) + b.durationMinutes);
    });

    return Array.from(totals.entries())
        .map(([id, minutes]) => ({
            id,
            label: id === 'none' ? fallbackLabel : (names.get(id) ?? 'Unknown'),
            minutes,
            percentage: Math.round((minutes / total) * 100)
        }))
        .sort((a, b) => b.minutes - a.minutes);
};

const BreakdownCard: React.FC<{ title: string; rows: BreakdownRow[]; emptyLabel: string }> = ({ title, rows, emptyLabel }) => (
    <div className="bg-card border border-border rounded-xl p-6">
        <h3 className="text-lg font-semibold text-white mb-4">{title}</h3>
        {rows.length === 0 ? (
            <p className="text-gray-500 text-sm text-center py-6">{emptyLabel}</p>
        ) : (
            <div className="space-y-4">
                {rows.map(row => (
                    <div key={row.id}>
                        <div className="flex items-center justify-between mb-1.5">
                            <span className="text-sm text-gray-200 truncate pr-3">{row.label}</span>
                            <span className="text-xs text-gray-400 font-mono shrink-0">{formatDuration(row.minutes)} · {row.percentage}%</span>
                        </div>
                        <div className="w-full bg-[#2a2d36] h-2 rounded-full overflow-hidden">
                            <div className="h-full rounded-full bg-accent-focus transition-all duration-700" style={{ width: `${row.percentage}%` }} />
                        </div>
                    </div>
                ))}
            </div>
        )}
    </div>
);

const selectClass = 'bg-[#0f1117] border border-[#2a2d36] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-accent-focus transition-colors';

export const TrendsView: React.FC<TrendsViewProps> = ({
    clients,
    projects,
    currentActualBlocks,
    plannedBlocks,
    guestBlocks,
    isGuest
}) => {
    const [clientFilter, setClientFilter] = useState('all');
    const [projectFilter, setProjectFilter] = useState('all');
    const [trendBlocks, setTrendBlocks] = useState<TimeBlock[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [loadError, setLoadError] = useState(false);

    const matchesFilters = (block: TimeBlock) => {
        if (clientFilter === 'none') {
            if (block.clientId) return false;
        } else if (clientFilter !== 'all' && block.clientId !== clientFilter) {
            return false;
        }
        if (projectFilter === 'none') {
            if (block.projectId) return false;
        } else if (projectFilter !== 'all' && block.projectId !== projectFilter) {
            return false;
        }
        return true;
    };

    // Fetch all-time actual blocks for the selected filters (server-side filtering).
    useEffect(() => {
        if (isGuest) return;
        let cancelled = false;
        const load = async () => {
            setIsLoading(true);
            setLoadError(false);
            try {
                const filters: BlockFilters = {};
                if (clientFilter !== 'all') filters.clientId = clientFilter;
                if (projectFilter !== 'all') filters.projectId = projectFilter;
                const blocks = await getActualBlocks(undefined, undefined, filters);
                if (!cancelled) setTrendBlocks(blocks);
            } catch (e) {
                if (!cancelled) {
                    setTrendBlocks([]);
                    setLoadError(true);
                }
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        };
        load();
        return () => { cancelled = true; };
    }, [isGuest, clientFilter, projectFilter, currentActualBlocks]);

    const filteredBlocks = useMemo(() => {
        if (isGuest) return guestBlocks.filter(matchesFilters);
        return trendBlocks;
    }, [isGuest, guestBlocks, trendBlocks, clientFilter, projectFilter]);

    const history = useMemo(() => {
        const byDate = new Map<string, number>();
        filteredBlocks.forEach(b => {
            if (b.type === 'break' || !b.date) return;
            byDate.set(b.date, (byDate.get(b.date) || 0) + b.durationMinutes);
        });
        return Array.from(byDate.entries()).map(([date, totalMinutes]) => ({ date, totalMinutes }));
    }, [filteredBlocks]);

    const productiveMinutes = getTotalProductiveMinutes(filteredBlocks);
    const peakHour = getPeakProductiveHour(filteredBlocks);

    const filteredAdherence = useMemo(() => {
        const planned = plannedBlocks.filter(matchesFilters);
        const actual = currentActualBlocks.filter(matchesFilters);
        return calculateScheduleMetrics(planned, actual).adherenceRate;
    }, [plannedBlocks, currentActualBlocks, clientFilter, projectFilter]);

    const projectNames = useMemo(() => new Map(projects.map(p => [p.id, p.name])), [projects]);
    const clientNames = useMemo(() => new Map(clients.map(c => [c.id, c.name])), [clients]);
    const projectRows = useMemo(() => buildBreakdown(filteredBlocks, 'projectId', projectNames, 'No project'), [filteredBlocks, projectNames]);
    const clientRows = useMemo(
        () => buildBreakdown(filteredBlocks, 'clientId', clientNames, 'No client').filter(row => row.id !== 'none'),
        [filteredBlocks, clientNames]
    );

    const hasFilters = clientFilter !== 'all' || projectFilter !== 'all';

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Filters */}
            <div className="bg-card border border-border rounded-xl p-4 flex flex-wrap items-center gap-3">
                <span className="text-xs uppercase tracking-wider font-bold text-gray-500 mr-1">Filters</span>
                <select
                    value={clientFilter}
                    onChange={(e) => setClientFilter(e.target.value)}
                    className={selectClass}
                    aria-label="Filter by client"
                >
                    <option value="all">All clients</option>
                    <option value="none">No client</option>
                    {clients.map(c => (
                        <option key={c.id} value={c.id}>{c.name}{c.isDeleted ? ' (deleted)' : ''}</option>
                    ))}
                </select>
                <select
                    value={projectFilter}
                    onChange={(e) => setProjectFilter(e.target.value)}
                    className={selectClass}
                    aria-label="Filter by project"
                >
                    <option value="all">All projects</option>
                    <option value="none">No project</option>
                    {projects.map(p => (
                        <option key={p.id} value={p.id}>{p.name}{p.isDeleted ? ' (deleted)' : ''}</option>
                    ))}
                </select>
                {hasFilters && (
                    <button
                        onClick={() => { setClientFilter('all'); setProjectFilter('all'); }}
                        className="text-xs text-gray-400 hover:text-white px-3 py-2 rounded-lg hover:bg-white/5 transition-colors"
                    >
                        Clear filters
                    </button>
                )}
                <span className="text-xs text-gray-500 ml-auto">
                    {isLoading ? 'Loading…' : loadError ? 'Could not load filtered history' : `${filteredBlocks.length} sessions`}
                </span>
            </div>

            <Heatmap history={history} />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-card border border-border p-6 rounded-xl">
                    <h3 className="text-gray-400 text-sm mb-2">Productivity</h3>
                    <p className="text-2xl font-bold text-white">{formatDuration(productiveMinutes)}</p>
                    <p className="text-xs text-accent-focus mt-1">Total Work Recorded</p>
                </div>
                <div className="bg-card border border-border p-6 rounded-xl">
                    <h3 className="text-gray-400 text-sm mb-2">Peak Productive Hour</h3>
                    <p className="text-2xl font-bold text-white">{peakHour}</p>
                    <p className="text-xs text-gray-500 mt-1">Most active time</p>
                </div>
                <div className="bg-card border border-border p-6 rounded-xl">
                    <h3 className="text-gray-400 text-sm mb-2">Schedule Adherence</h3>
                    <p className="text-2xl font-bold text-white">{filteredAdherence}%</p>
                    <p className="text-xs text-accent-focus mt-1">Plan Execution Score</p>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <BreakdownCard title="Time by Project" rows={projectRows} emptyLabel="No productive time for this filter." />
                <BreakdownCard title="Time by Client" rows={clientRows} emptyLabel="No productive time for this filter." />
            </div>
        </div>
    );
};
