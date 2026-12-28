import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { TimeBlock } from '../types';
import { getActualBlocks } from '../services/api';
import { Dropdown } from './Dropdown';

interface TrendsViewProps {
    /** Actual blocks currently loaded in App (used to refresh when the timer saves a session). */
    currentActualBlocks: TimeBlock[];
    /** In-memory actual blocks used in Guest Mode. */
    guestBlocks: TimeBlock[];
    isGuest: boolean;
}

type TrendTab = 'focus' | 'break';
type Granularity = 'week' | 'month';

const ACCENT = '#00FF94';
const TRACK = '#2a2d36';

const formatLocalDateStr = (date: Date) => {
    const offset = date.getTimezoneOffset();
    const local = new Date(date.getTime() - offset * 60 * 1000);
    return local.toISOString().split('T')[0];
};

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

const getMonday = (date: Date) => {
    const day = date.getDay();
    const diff = date.getDate() - day + (day === 0 ? -6 : 1);
    return startOfDay(new Date(date.getFullYear(), date.getMonth(), diff));
};

const getIsoWeek = (date: Date) => {
    const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = target.getUTCDay() || 7;
    target.setUTCDate(target.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
    return Math.ceil((((target.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
};

const formatLongDate = (date: Date) =>
    date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const formatDurationLabel = (minutes: number) => {
    const rounded = Math.max(0, Math.round(minutes));
    const h = Math.floor(rounded / 60);
    const m = rounded % 60;
    if (h === 0) return `${m} min`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
};

const formatShortDay = (date: Date) =>
    `${date.toLocaleDateString('en-US', { weekday: 'short' })}, ${date.getMonth() + 1}/${date.getDate()}`;

const formatMonthDay = (date: Date) => `${date.getMonth() + 1}/${date.getDate()}`;

const formatAxisValue = (value: number) => {
    if (Math.abs(value) < 1e-9) return '0';
    return String(Number(value.toFixed(2)));
};

/** Returns a "nice" upper bound and evenly-spaced tick values for a chart axis. */
const getNiceAxis = (maxValue: number, targetTicks = 5) => {
    const safeMax = maxValue > 0 ? maxValue : 1;
    const rawStep = safeMax / targetTicks;
    const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
    const residual = rawStep / magnitude;
    const niceResidual = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
    const step = niceResidual * magnitude;
    const max = Number((Math.ceil((safeMax - 1e-9) / step) * step).toFixed(6));
    const ticks: number[] = [];
    for (let value = 0; value <= max + step / 2; value += step) {
        ticks.push(Number(value.toFixed(6)));
    }
    return { max, ticks };
};

const HelpTip: React.FC<{ text: string }> = ({ text }) => (
    <span
        title={text}
        className="inline-flex h-[13px] w-[13px] shrink-0 cursor-help select-none items-center justify-center rounded-full bg-border/80 text-[9px] font-semibold leading-none text-gray-400"
    >
        ?
    </span>
);

const Ring: React.FC<{
    size: number;
    strokeWidth: number;
    progress: number;
    children?: React.ReactNode;
}> = ({ size, strokeWidth, progress, children }) => {
    const radius = (size - strokeWidth) / 2;
    const circumference = 2 * Math.PI * radius;
    const clamped = Math.max(0, Math.min(100, progress));
    const dashOffset = circumference * (1 - clamped / 100);

    return (
        <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
            <svg
                viewBox={`0 0 ${size} ${size}`}
                className="h-full w-full -rotate-90"
                preserveAspectRatio="xMidYMid meet"
            >
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={TRACK}
                    strokeWidth={strokeWidth}
                />
                {clamped > 0 && (
                    <circle
                        cx={size / 2}
                        cy={size / 2}
                        r={radius}
                        fill="none"
                        stroke={ACCENT}
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={dashOffset}
                        style={{ transition: 'stroke-dashoffset 700ms ease-out' }}
                    />
                )}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                {children}
            </div>
        </div>
    );
};

const CumulativeLineChart: React.FC<{ days: Date[]; dailyMinutes: number[]; label: string }> = ({
    days,
    dailyMinutes,
    label,
}) => {
    const W = 820;
    const H = 250;
    const left = 58;
    const right = 18;
    const top = 14;
    const bottom = 38;
    const plotW = W - left - right;
    const plotH = H - top - bottom;

    const cumulative = useMemo(() => {
        let running = 0;
        return dailyMinutes.map(value => (running += value));
    }, [dailyMinutes]);

    const totalHours = (cumulative[cumulative.length - 1] || 0) / 60;
    const { max: yMax, ticks } = getNiceAxis(totalHours, 5);
    const xAt = (index: number) =>
        days.length <= 1 ? left + plotW / 2 : left + (index / (days.length - 1)) * plotW;
    const yAtHours = (hours: number) => top + (1 - hours / yMax) * plotH;
    const linePath = cumulative
        .map((minutes, index) => `${index === 0 ? 'M' : 'L'} ${xAt(index).toFixed(1)} ${yAtHours(minutes / 60).toFixed(1)}`)
        .join(' ');
    const labelStep = days.length > 10 ? Math.ceil(days.length / 6) : 1;

    return (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full font-sans" aria-label={`Cumulative ${label} time chart`}>
            {ticks.map(tick => {
                const y = yAtHours(tick);
                return (
                    <g key={tick}>
                        <line
                            x1={left}
                            x2={W - right}
                            y1={y}
                            y2={y}
                            stroke="#2a2d36"
                            strokeOpacity={0.55}
                            strokeWidth={1}
                        />
                        <text x={left - 10} y={y + 4} textAnchor="end" fontSize={11} fill="#6b7280">
                            {formatAxisValue(tick)}
                        </text>
                    </g>
                );
            })}

            <text
                x={16}
                y={top + plotH / 2}
                transform={`rotate(-90 16 ${top + plotH / 2})`}
                textAnchor="middle"
                fontSize={10}
                fill="#6b7280"
            >
                {label} Time (hours)
            </text>

            {days.map((day, index) => {
                if (index % labelStep !== 0 && index !== days.length - 1) return null;
                const labelText = days.length <= 10 ? formatShortDay(day) : formatMonthDay(day);
                return (
                    <text
                        key={index}
                        x={xAt(index)}
                        y={H - 12}
                        textAnchor="middle"
                        fontSize={10}
                        fill="#6b7280"
                    >
                        {labelText}
                    </text>
                );
            })}

            {cumulative.length > 0 && (
                <path
                    d={linePath}
                    fill="none"
                    stroke={ACCENT}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                />
            )}

            {cumulative.map((minutes, index) => (
                <circle
                    key={index}
                    cx={xAt(index)}
                    cy={yAtHours(minutes / 60)}
                    r={days.length <= 14 ? 3 : 1.8}
                    fill={ACCENT}
                >
                    <title>{`${formatShortDay(days[index])}: ${formatDurationLabel(dailyMinutes[index])} (cumulative ${formatDurationLabel(minutes)})`}</title>
                </circle>
            ))}
        </svg>
    );
};

const DailyBarChart: React.FC<{ days: Date[]; dailyMinutes: number[]; label: string }> = ({
    days,
    dailyMinutes,
    label,
}) => {
    const W = 820;
    const H = 250;
    const left = 58;
    const right = 18;
    const top = 14;
    const bottom = 40;
    const plotW = W - left - right;
    const plotH = H - top - bottom;
    const baseline = top + plotH;

    const totalMinutes = dailyMinutes.reduce((sum, value) => sum + value, 0);
    const maxHours = Math.max(...dailyMinutes.map(value => value / 60), 0);
    const { max: yMax, ticks } = getNiceAxis(maxHours, 5);
    const yAtHours = (hours: number) => top + (1 - hours / yMax) * plotH;
    const slotWidth = days.length > 0 ? plotW / days.length : plotW;
    const barWidth = Math.max(4, Math.min(36, slotWidth * 0.45));
    const averageHours = days.length > 0 ? totalMinutes / days.length / 60 : 0;
    const averageY = yAtHours(averageHours);
    const showEveryDay = days.length <= 10;

    return (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full font-sans" aria-label={`${label} time per day chart`}>
            {ticks.map(tick => {
                const y = yAtHours(tick);
                return (
                    <g key={tick}>
                        <line
                            x1={left}
                            x2={W - right}
                            y1={y}
                            y2={y}
                            stroke="#2a2d36"
                            strokeOpacity={0.55}
                            strokeWidth={1}
                        />
                        <text x={left - 10} y={y + 4} textAnchor="end" fontSize={11} fill="#6b7280">
                            {formatAxisValue(tick)}
                        </text>
                    </g>
                );
            })}

            <text
                x={16}
                y={top + plotH / 2}
                transform={`rotate(-90 16 ${top + plotH / 2})`}
                textAnchor="middle"
                fontSize={10}
                fill="#6b7280"
            >
                {label} Time (hours)
            </text>

            {days.map((day, index) => {
                const minutes = dailyMinutes[index] || 0;
                const hours = minutes / 60;
                const barHeight = minutes > 0 ? Math.max(2, (hours / yMax) * plotH) : 0;
                const centerX = left + slotWidth * (index + 0.5);
                const showLabel = showEveryDay || index % 5 === 0 || index === days.length - 1;
                const labelText = showEveryDay ? formatShortDay(day) : formatMonthDay(day);

                return (
                    <g key={index}>
                        {barHeight > 0 && (
                            <rect
                                x={centerX - barWidth / 2}
                                y={baseline - barHeight}
                                width={barWidth}
                                height={barHeight}
                                rx={Math.min(4, barHeight / 2)}
                                fill={ACCENT}
                            >
                                <title>{`${formatShortDay(day)}: ${formatDurationLabel(minutes)}`}</title>
                            </rect>
                        )}
                        {showLabel && (
                            <text
                                x={centerX}
                                y={H - 14}
                                textAnchor="middle"
                                fontSize={10}
                                fill="#6b7280"
                            >
                                {labelText}
                            </text>
                        )}
                    </g>
                );
            })}

            {totalMinutes > 0 && (
                <>
                    <line
                        x1={left}
                        x2={W - right}
                        y1={averageY}
                        y2={averageY}
                        stroke={ACCENT}
                        strokeOpacity={0.55}
                        strokeWidth={1}
                        strokeDasharray="4 4"
                    />
                    <text
                        x={W - right}
                        y={Math.max(top + 10, averageY - 5)}
                        textAnchor="end"
                        fontSize={10}
                        fill={ACCENT}
                        opacity={0.85}
                    >
                        Average
                    </text>
                </>
            )}
        </svg>
    );
};

const HighlightRow: React.FC<{ label: string; value: string; detail?: string }> = ({ label, value, detail }) => (
    <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
            <div className="text-[12px] text-gray-500">{label}</div>
            {detail && <div className="mt-0.5 text-[10px] text-gray-600">{detail}</div>}
        </div>
        <div className="text-right text-[14px] font-semibold text-white">{value}</div>
    </div>
);

const StatBlock: React.FC<{ label: string; value: string; help: string }> = ({ label, value, help }) => (
    <div>
        <div className="flex items-center gap-1.5 text-[12px] text-gray-500">
            <span>{label}</span>
            <HelpTip text={help} />
        </div>
        <div className="mt-1.5 text-[15px] font-semibold text-white">{value}</div>
    </div>
);

export const TrendsView: React.FC<TrendsViewProps> = ({
    currentActualBlocks,
    guestBlocks,
    isGuest,
}) => {
    const [granularity, setGranularity] = useState<Granularity>('week');
    const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDay(new Date()));
    const [activeTab, setActiveTab] = useState<TrendTab>('focus');
    const [fetchedBlocks, setFetchedBlocks] = useState<TimeBlock[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [loadError, setLoadError] = useState(false);

    const days = useMemo(() => {
        if (granularity === 'week') {
            const monday = getMonday(anchorDate);
            return Array.from(
                { length: 7 },
                (_, index) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index)
            );
        }
        const year = anchorDate.getFullYear();
        const month = anchorDate.getMonth();
        const dayCount = new Date(year, month + 1, 0).getDate();
        return Array.from({ length: dayCount }, (_, index) => new Date(year, month, index + 1));
    }, [anchorDate, granularity]);

    const startStr = formatLocalDateStr(days[0]);
    const endStr = formatLocalDateStr(days[days.length - 1]);

    const periodLabel = useMemo(() => {
        if (granularity === 'week') {
            const monday = days[0];
            return `Week ${getIsoWeek(monday)} - ${formatLongDate(monday)}`;
        }
        return anchorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }, [days, granularity, anchorDate]);

    const refreshSignature = useMemo(
        () =>
            currentActualBlocks
                .map(block => `${block.id}:${block.date ?? ''}:${block.startTime}:${block.durationMinutes}:${block.type}`)
                .join('|'),
        [currentActualBlocks]
    );

    useEffect(() => {
        if (isGuest) {
            setFetchedBlocks([]);
            setIsLoading(false);
            setLoadError(false);
            return;
        }

        let cancelled = false;
        setIsLoading(true);
        setLoadError(false);

        getActualBlocks(startStr, endStr)
            .then(blocks => {
                if (!cancelled) setFetchedBlocks(blocks);
            })
            .catch(() => {
                if (!cancelled) {
                    setFetchedBlocks([]);
                    setLoadError(true);
                }
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [isGuest, startStr, endStr, refreshSignature]);

    const shiftPeriod = (direction: -1 | 1) => {
        setAnchorDate(prev => {
            if (granularity === 'week') {
                return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + direction * 7);
            }
            return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
        });
    };

    const sourceBlocks = isGuest ? guestBlocks : fetchedBlocks;

    const rangeBlocks = useMemo(
        () =>
            sourceBlocks.filter(
                block => !!block.date && block.date >= startStr && block.date <= endStr
            ),
        [sourceBlocks, startStr, endStr]
    );

    const isFocusTab = activeTab === 'focus';
    const tabWord = isFocusTab ? 'Focus' : 'Break';

    const tabBlocks = useMemo(
        () =>
            rangeBlocks.filter(block =>
                isFocusTab ? block.type !== 'break' : block.type === 'break'
            ),
        [rangeBlocks, isFocusTab]
    );

    const dailyMinutes = useMemo(() => {
        const totals = new Map<string, number>();
        tabBlocks.forEach(block => {
            if (!block.date) return;
            totals.set(block.date, (totals.get(block.date) || 0) + (Number(block.durationMinutes) || 0));
        });
        return days.map(day => totals.get(formatLocalDateStr(day)) || 0);
    }, [days, tabBlocks]);

    const totalMinutes = dailyMinutes.reduce((sum, value) => sum + value, 0);
    const totalTrackedMinutes = rangeBlocks.reduce(
        (sum, block) => sum + (Number(block.durationMinutes) || 0),
        0
    );
    const activeDays = dailyMinutes.filter(value => value > 0).length;
    const consistency = days.length > 0 ? Math.round((activeDays / days.length) * 100) : 0;
    const ratioPercent =
        totalTrackedMinutes > 0 ? Math.round((totalMinutes / totalTrackedMinutes) * 100) : 0;

    const sessionMetrics = useMemo(() => {
        const durations = tabBlocks
            .map(block => Number(block.durationMinutes) || 0)
            .filter(duration => duration > 0);
        const sessions = durations.length;
        const total = durations.reduce((sum, duration) => sum + duration, 0);
        const avgPerDay = days.length > 0 ? Math.round(totalMinutes / days.length) : 0;
        const avgSession = sessions > 0 ? Math.round(total / sessions) : 0;

        const sorted = [...durations].sort((a, b) => a - b);
        let median = 0;
        if (sessions > 0) {
            const middle = Math.floor(sessions / 2);
            median = sessions % 2 === 1
                ? sorted[middle]
                : (sorted[middle - 1] + sorted[middle]) / 2;
        }

        return { sessions, avgPerDay, avgSession, median: Math.round(median) };
    }, [tabBlocks, totalMinutes, days.length]);

    const hasActivity = totalMinutes > 0;
    const bestDayIndex = hasActivity
        ? dailyMinutes.reduce((best, value, index) => (value > dailyMinutes[best] ? index : best), 0)
        : -1;
    const bestDay = bestDayIndex >= 0 ? days[bestDayIndex] : null;
    const bestMinutes = bestDayIndex >= 0 ? dailyMinutes[bestDayIndex] : 0;

    const peakHour = useMemo(() => {
        const hourTotals = new Map<number, number>();
        tabBlocks.forEach(block => {
            const hour = parseInt((block.startTime || '').split(':')[0], 10);
            if (Number.isNaN(hour)) return;
            hourTotals.set(hour, (hourTotals.get(hour) || 0) + (Number(block.durationMinutes) || 0));
        });

        let peak: number | null = null;
        let best = 0;
        for (const [hour, value] of hourTotals.entries()) {
            if (value > best) {
                best = value;
                peak = hour;
            }
        }
        if (peak === null) return null;
        const period = peak >= 12 ? 'PM' : 'AM';
        return `${peak % 12 || 12} ${period}`;
    }, [tabBlocks]);

    const cardClass = 'flex min-h-[220px] flex-col overflow-hidden rounded-xl border border-border/60 bg-card/40 p-4 lg:min-h-0';

    return (
        <div className="flex min-h-0 flex-1 flex-col animate-in fade-in duration-300">
            {/* Top bar */}
            <div className="flex shrink-0 flex-wrap items-center gap-4 border-b border-border/60 pb-3">
                <div className="flex min-w-0 items-center gap-2">
                    <button
                        type="button"
                        onClick={() => shiftPeriod(-1)}
                        aria-label={`Previous ${granularity}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card/40 text-gray-400 transition-colors hover:border-accent-focus/40 hover:text-accent-focus"
                    >
                        <ChevronLeft size={16} />
                    </button>
                    <button
                        type="button"
                        onClick={() => shiftPeriod(1)}
                        aria-label={`Next ${granularity}`}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card/40 text-gray-400 transition-colors hover:border-accent-focus/40 hover:text-accent-focus"
                    >
                        <ChevronRight size={16} />
                    </button>
                    <div className="ml-1 flex min-w-0 items-center gap-2 text-[13px] text-gray-300">
                        <Calendar size={14} className="shrink-0 text-accent-focus/70" />
                        <span className="truncate whitespace-nowrap">{periodLabel}</span>
                    </div>
                    <Dropdown
                        className="ml-1 w-[96px] shrink-0"
                        value={granularity}
                        onChange={value => setGranularity(value as Granularity)}
                        options={[
                            { value: 'week', label: 'Week' },
                            { value: 'month', label: 'Month' },
                        ]}
                        ariaLabel="Time range"
                        triggerClassName="px-2.5 py-1.5 text-[12px]"
                    />
                </div>

                <div className="ml-auto flex items-center gap-2 text-[11px] text-gray-500">
                    {isLoading && <Loader2 size={14} className="animate-spin text-accent-focus" />}
                    {!isLoading && loadError && <span className="text-red-400/80">Could not load activity</span>}
                    {!isLoading && !loadError && isGuest && <span>Guest data</span>}
                </div>
            </div>

            {/* Tabs */}
            <div className="flex shrink-0 items-center gap-6 border-b border-border/60 pt-2">
                {(['focus', 'break'] as TrendTab[]).map(tab => (
                    <button
                        key={tab}
                        type="button"
                        onClick={() => setActiveTab(tab)}
                        className={`relative pb-2 text-[13px] font-medium transition-colors ${
                            activeTab === tab ? 'text-accent-focus' : 'text-gray-500 hover:text-gray-300'
                        }`}
                    >
                        {tab === 'focus' ? 'Focus' : 'Breaks'}
                        {activeTab === tab && (
                            <span className="absolute -bottom-px left-0 right-0 h-0.5 bg-accent-focus" />
                        )}
                    </button>
                ))}
            </div>

            {/* Dashboard grid */}
            <div className="mt-3 grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)_minmax(0,1fr)] lg:grid-rows-[repeat(2,minmax(0,1fr))] lg:overflow-hidden">
                {/* Consistency ring */}
                <div className={cardClass}>
                    <div className="flex shrink-0 items-center gap-1.5 text-[12px] text-gray-500">
                        <span>{tabWord} Consistency</span>
                        <HelpTip text={`Percentage of days in this period with recorded ${tabWord.toLowerCase()} time.`} />
                    </div>
                    <Ring size={196} strokeWidth={10} progress={consistency}>
                        <span className="text-[clamp(18px,2.6vh,30px)] font-semibold leading-none text-white">{consistency}%</span>
                        <span className="mt-1.5 text-[clamp(9px,1.3vh,11px)] text-gray-500">
                            {activeDays} of {days.length} days
                        </span>
                    </Ring>
                </div>

                {/* Cumulative line chart */}
                <div className={`${cardClass} min-w-0`}>
                    <div className="mb-2 flex shrink-0 items-center gap-1.5 text-[12px] text-gray-500">
                        <span>Cumulative {tabWord} Time</span>
                        <HelpTip text={`Running total of ${tabWord.toLowerCase()} time across the selected period.`} />
                    </div>
                    <div className="min-h-0 flex-1">
                        <CumulativeLineChart days={days} dailyMinutes={dailyMinutes} label={tabWord} />
                    </div>
                </div>

                {/* Highlights */}
                <div className={cardClass}>
                    <div className="flex shrink-0 items-center gap-1.5 text-[12px] text-gray-500">
                        <span>Highlights</span>
                        <HelpTip text={`Summary of ${tabWord.toLowerCase()} activity in the selected period.`} />
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col justify-around gap-2 py-1">
                        <HighlightRow
                            label="Best Day"
                            value={bestDay ? formatShortDay(bestDay) : '—'}
                            detail={bestDay ? formatDurationLabel(bestMinutes) : 'No activity recorded'}
                        />
                        <HighlightRow
                            label="Peak Hour"
                            value={peakHour ?? '—'}
                            detail={peakHour ? 'Most active start time' : 'No activity recorded'}
                        />
                        <HighlightRow
                            label="Sessions"
                            value={String(sessionMetrics.sessions)}
                            detail={`In this ${granularity}`}
                        />
                    </div>
                </div>

                {/* Total time ring */}
                <div className={cardClass}>
                    <div className="flex shrink-0 items-center gap-1.5 text-[12px] text-gray-500">
                        <span>Total {tabWord} Time</span>
                        <HelpTip text={`Sum of all recorded ${tabWord.toLowerCase()} session durations in the selected period.`} />
                    </div>
                    <Ring size={232} strokeWidth={14} progress={ratioPercent}>
                        <span className="text-[clamp(16px,2.4vh,28px)] font-semibold leading-none text-white">
                            {formatDurationLabel(totalMinutes)}
                        </span>
                        <span className="mt-1.5 text-[clamp(8px,1.2vh,11px)] leading-snug text-gray-500">
                            {ratioPercent}% of your<br />total work hours<br />({formatDurationLabel(totalTrackedMinutes)}).
                        </span>
                    </Ring>
                </div>

                {/* Daily bar chart */}
                <div className={`${cardClass} min-w-0`}>
                    <div className="mb-2 flex shrink-0 items-center gap-1.5 text-[12px] text-gray-500">
                        <span>{tabWord} Time Per Day</span>
                        <HelpTip text={`${tabWord} time recorded each day in the selected period, with the daily average.`} />
                    </div>
                    <div className="min-h-0 flex-1">
                        <DailyBarChart days={days} dailyMinutes={dailyMinutes} label={tabWord} />
                    </div>
                </div>

                {/* Session statistics */}
                <div className={cardClass}>
                    <div className="flex min-h-0 flex-1 flex-col justify-around gap-2 py-1">
                        <StatBlock
                            label={`Average ${tabWord} Time Per Day`}
                            value={formatDurationLabel(sessionMetrics.avgPerDay)}
                            help={`Total ${tabWord.toLowerCase()} time divided by the number of days in the selected period.`}
                        />
                        <StatBlock
                            label={`Average Length of ${tabWord} Sessions`}
                            value={formatDurationLabel(sessionMetrics.avgSession)}
                            help={`Total ${tabWord.toLowerCase()} time divided by the number of ${tabWord.toLowerCase()} sessions.`}
                        />
                        <StatBlock
                            label={`Median Length of ${tabWord} Sessions`}
                            value={formatDurationLabel(sessionMetrics.median)}
                            help={`Middle value of all ${tabWord.toLowerCase()} session lengths in the selected period.`}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
};
