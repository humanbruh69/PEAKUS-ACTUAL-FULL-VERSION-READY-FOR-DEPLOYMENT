import React, { useState, useMemo, useId } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { Session, Settings, Task } from '../types';
import { dayKey, startOfDay, addDays, fmtDur } from '../lib/utils';
import { computeTaskBreakdown } from '../lib/statsEngine';
import { DAY_MS, splitSessionByDay } from '../lib/sessionLog';
import { t } from '../lib/i18n';
import { Icon } from './Icons';

interface FocusAnalyticsGraphProps {
  sessions: Session[];
  tasks?: Task[];
  settings: Settings;
  lang: string;
}

type ChartMode = 'bars' | 'area';

interface DayPoint {
  date: Date;
  key: string;
  dayStr: string;
  label: string;
  minutes: number;
  ms: number;
  sessionsCount: number;
  metGoal: boolean;
}

function resolveSessionTaskKey(s: Session): string {
  return s.taskId || `title:${(s.title || 'General Focus').trim().toLowerCase() || 'general'}`;
}

function formatCompactMinutes(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** Smooth horizontal-tangent cubic bezier path so curves never overshoot below zero. */
function buildSmoothLinePath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = (p1.x - p0.x) * 0.45;
    d += ` C ${(p0.x + dx).toFixed(2)} ${p0.y.toFixed(2)}, ${(p1.x - dx).toFixed(2)} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
  }
  return d;
}

export const FocusAnalyticsGraph: React.FC<FocusAnalyticsGraphProps> = ({
  sessions,
  tasks = [],
  settings,
  lang,
}) => {
  const uid = useId().replace(/:/g, '');
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(7);
  const [chartMode, setChartMode] = useState<ChartMode>('bars');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const goalMinutes = settings.timer.streakGoal || 25;
  const goalMs = goalMinutes * 60000;

  const taskBreakdown = useMemo(
    () => computeTaskBreakdown(sessions, tasks, rangeDays),
    [sessions, tasks, rangeDays]
  );

  const selectedTaskItem = useMemo(
    () => taskBreakdown.items.find(item => item.taskId === selectedTaskId) || null,
    [taskBreakdown.items, selectedTaskId]
  );

  const activeTaskFilterId = selectedTaskItem ? selectedTaskItem.taskId : null;

  const chartData = useMemo<DayPoint[]>(() => {
    const focusSessions = sessions.filter(s => {
      if (s.kind !== 'focus') return false;
      if (activeTaskFilterId && resolveSessionTaskKey(s) !== activeTaskFilterId) return false;
      return true;
    });

    const today = startOfDay(Date.now());
    const dayMap = new Map<string, { ms: number; count: number }>();

    focusSessions.forEach(s => {
      // Split across midnight so a long session never inflates a single day.
      for (const [k, v] of splitSessionByDay(s)) {
        const existing = dayMap.get(k) || { ms: 0, count: 0 };
        existing.ms = Math.min(DAY_MS, existing.ms + v);
        dayMap.set(k, existing);
      }
      const endKey = dayKey(s.end);
      const ended = dayMap.get(endKey) || { ms: 0, count: 0 };
      if (s.completed) ended.count++;
      dayMap.set(endKey, ended);
    });

    const locale = lang === 'ta' ? 'ta-IN' : 'en-US';
    const days: DayPoint[] = [];

    for (let i = rangeDays - 1; i >= 0; i--) {
      const dTime = addDays(today, -i);
      const d = new Date(dTime);
      const k = dayKey(dTime);
      const record = dayMap.get(k) || { ms: 0, count: 0 };
      const minutes = Math.round(record.ms / 60000);
      const dayName =
        rangeDays === 30
          ? i % 5 === 0 || i === 0
            ? d.toLocaleDateString(locale, { day: 'numeric' })
            : ''
          : d.toLocaleDateString(locale, {
              weekday: rangeDays === 7 ? 'short' : 'narrow',
            });
      const dateLabel = d.toLocaleDateString(locale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      });

      days.push({
        date: d,
        key: k,
        dayStr: dayName,
        label: dateLabel,
        minutes,
        ms: record.ms,
        sessionsCount: record.count,
        metGoal: record.ms >= goalMs,
      });
    }

    return days;
  }, [sessions, rangeDays, goalMs, lang, activeTaskFilterId]);

  const maxMinutes = useMemo(() => {
    const highest = Math.max(...chartData.map(d => d.minutes), goalMinutes);
    return Math.max(60, Math.ceil((highest * 1.12) / 30) * 30);
  }, [chartData, goalMinutes]);

  const totalMinutes = useMemo(
    () => chartData.reduce((acc, d) => acc + d.minutes, 0),
    [chartData]
  );

  const totalMs = useMemo(
    () => chartData.reduce((acc, d) => acc + d.ms, 0),
    [chartData]
  );

  const avgMinutes = useMemo(
    () => Math.round(totalMinutes / rangeDays),
    [totalMinutes, rangeDays]
  );

  const activeDaysCount = useMemo(
    () => chartData.filter(d => d.minutes > 0).length,
    [chartData]
  );

  const peakDay = useMemo(() => {
    let peak = chartData[0];
    for (const d of chartData) {
      if (d.minutes > peak.minutes) {
        peak = d;
      }
    }
    return peak;
  }, [chartData]);

  const metGoalCount = useMemo(
    () => chartData.filter(d => d.metGoal).length,
    [chartData]
  );

  const goalHitPct = Math.round((metGoalCount / rangeDays) * 100);

  // SVG Chart geometry
  const svgWidth = 640;
  const svgHeight = 232;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 24;
  const padBottom = 32;
  const innerW = svgWidth - padLeft - padRight;
  const innerH = svgHeight - padTop - padBottom;
  const slotW = innerW / rangeDays;
  const barWidth =
    rangeDays === 7
      ? Math.min(44, slotW * 0.56)
      : rangeDays === 14
      ? Math.min(24, slotW * 0.6)
      : Math.min(13, slotW * 0.68);

  const points = useMemo(
    () =>
      chartData.map((d, idx) => {
        const cx = padLeft + slotW * idx + slotW / 2;
        const h = (d.minutes / maxMinutes) * innerH;
        const cy = padTop + innerH - h;
        return { x: cx, y: cy, h, d };
      }),
    [chartData, maxMinutes, innerH, slotW]
  );

  const linePath = useMemo(() => buildSmoothLinePath(points), [points]);
  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    const baseY = padTop + innerH;
    const first = points[0];
    const last = points[points.length - 1];
    return `${linePath} L ${last.x.toFixed(2)} ${baseY.toFixed(2)} L ${first.x.toFixed(2)} ${baseY.toFixed(2)} Z`;
  }, [linePath, points, innerH]);

  const goalY = padTop + innerH - (goalMinutes / maxMinutes) * innerH;
  const avgY = padTop + innerH - (avgMinutes / maxMinutes) * innerH;
  const showAvgLine = avgMinutes > 0 && Math.abs(avgY - goalY) > 16;

  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;
  const tooltipLeftPct = hoveredPoint
    ? Math.max(12, Math.min(88, (hoveredPoint.x / svgWidth) * 100))
    : 50;
  const tooltipAlignRight = hoveredPoint ? hoveredPoint.x > svgWidth * 0.62 : false;

  const barGradId = `peakusBarGrad-${uid}`;
  const barPeakGradId = `peakusBarPeakGrad-${uid}`;
  const areaGradId = `peakusAreaGrad-${uid}`;

  return (
    <div className="sga-card">
      {/* Header Row */}
      <div className="sga-head">
        <div className="sga-title-wrap">
          <h3 className="sga-title">
            <Icon name="chart" style={{ color: 'var(--accent-text)' }} />
            <span>{t('analyticsTitle', lang as any)}</span>
          </h3>
          <p className="sga-sub">
            {selectedTaskItem
              ? `Filtered: ${selectedTaskItem.title}`
              : activeDaysCount > 0
              ? `${activeDaysCount} active ${activeDaysCount === 1 ? 'day' : 'days'} in last ${rangeDays} days`
              : `Daily study & deep work breakdown`}
          </p>
        </div>

        <div className="sga-controls">
          {activeTaskFilterId && (
            <button
              type="button"
              data-testid="analyticsClearTaskFilter"
              onClick={() => setSelectedTaskId(null)}
              className="sga-clear-filter"
            >
              All tasks ×
            </button>
          )}

          {/* Chart mode toggle */}
          <div className="seg sga-seg" role="group" aria-label="Chart style">
            <button
              type="button"
              aria-pressed={chartMode === 'bars'}
              onClick={() => setChartMode('bars')}
            >
              Bars
            </button>
            <button
              type="button"
              aria-pressed={chartMode === 'area'}
              onClick={() => setChartMode('area')}
            >
              Trend
            </button>
          </div>

          {/* Range toggle */}
          <div className="seg sga-seg" role="group" aria-label="Range">
            <button
              type="button"
              aria-pressed={rangeDays === 7}
              onClick={() => setRangeDays(7)}
            >
              {t('analytics7d', lang as any)}
            </button>
            <button
              type="button"
              aria-pressed={rangeDays === 14}
              onClick={() => setRangeDays(14)}
            >
              {t('analytics14d', lang as any)}
            </button>
            <button
              type="button"
              aria-pressed={rangeDays === 30}
              onClick={() => setRangeDays(30)}
            >
              30d
            </button>
          </div>
        </div>
      </div>

      {/* Hairline-Divided KPI Summary Strip */}
      <div className="sga-kpi-strip">
        <div className="sga-kpi">
          <span className="sga-kpi-label">{t('totalMinutes', lang as any)}</span>
          <span className="sga-kpi-value tabular-nums">
            {totalMs > 0 ? formatCompactMinutes(totalMinutes) : '0m'}
          </span>
          <span className="sga-kpi-meta tabular-nums">{totalMinutes} min total</span>
        </div>

        <div className="sga-kpi">
          <span className="sga-kpi-label">{t('dailyAverage', lang as any)}</span>
          <span className="sga-kpi-value tabular-nums">
            {formatCompactMinutes(avgMinutes)}
          </span>
          <span className="sga-kpi-meta tabular-nums">per day ({rangeDays}d)</span>
        </div>

        <div className="sga-kpi">
          <span className="sga-kpi-label">{t('peakFocusDay', lang as any)}</span>
          <span className="sga-kpi-value tabular-nums sga-accent">
            {peakDay && peakDay.minutes > 0 ? formatCompactMinutes(peakDay.minutes) : '0m'}
          </span>
          <span className="sga-kpi-meta">
            {peakDay && peakDay.minutes > 0 ? peakDay.label : 'No peak yet'}
          </span>
        </div>

        <div className="sga-kpi">
          <span className="sga-kpi-label">{t('goalAchieved', lang as any)}</span>
          <span className="sga-kpi-value tabular-nums">
            {metGoalCount}
            <span className="sga-kpi-denom"> / {rangeDays}</span>
          </span>
          <div className="sga-goal-bar-wrap">
            <div className="sga-goal-track">
              <div
                className="sga-goal-fill"
                style={{ width: `${goalHitPct}%` }}
              />
            </div>
            <span className="sga-kpi-meta tabular-nums">{goalHitPct}%</span>
          </div>
        </div>
      </div>

      {/* Interactive Chart Viewport */}
      <div
        className="sga-chart-wrap"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {/* Dynamic Floating Tooltip */}
        <AnimatePresence>
          {hoveredPoint && (
            <motion.div
              key={`tip-${hoveredPoint.d.key}`}
              initial={{ opacity: 0, y: 4, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 3, scale: 0.97 }}
              transition={{ duration: 0.12 }}
              className={`sga-tooltip ${tooltipAlignRight ? 'is-right' : ''}`}
              style={{
                left: `${tooltipLeftPct}%`,
              }}
            >
              <div className="sga-tip-top">
                <span className="sga-tip-date">{hoveredPoint.d.label}</span>
                {hoveredPoint.d.metGoal && (
                  <span className="sga-tip-goal">✓ Goal</span>
                )}
              </div>
              <div className="sga-tip-main tabular-nums">
                <span className="sga-tip-val">
                  {formatCompactMinutes(hoveredPoint.d.minutes)}
                </span>
                <span className="sga-tip-sub">
                  {hoveredPoint.d.sessionsCount > 0
                    ? `· ${hoveredPoint.d.sessionsCount} done`
                    : hoveredPoint.d.minutes > 0
                    ? `· ${Math.round((hoveredPoint.d.minutes / Math.max(1, goalMinutes)) * 100)}% of goal`
                    : '· Rest day'}
                </span>
              </div>
              {avgMinutes > 0 && hoveredPoint.d.minutes > 0 && (
                <div className="sga-tip-delta tabular-nums">
                  {hoveredPoint.d.minutes >= avgMinutes ? '+' : ''}
                  {hoveredPoint.d.minutes - avgMinutes}m vs avg
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <svg
          key={`${rangeDays}-${chartMode}-${activeTaskFilterId || 'all'}`}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="sga-svg"
          role="img"
          aria-label="Focus time analytics chart"
        >
          <defs>
            <linearGradient id={barGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.95" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.32" />
            </linearGradient>
            <linearGradient id={barPeakGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent-text, var(--accent))" stopOpacity="1" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.58" />
            </linearGradient>
            <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.36" />
              <stop offset="70%" stopColor="var(--accent)" stopOpacity="0.08" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Horizontal Y-Axis Gridlines */}
          {[0.25, 0.5, 0.75, 1].map((pct, idx) => {
            const y = padTop + innerH * (1 - pct);
            const val = Math.round(maxMinutes * pct);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={svgWidth - padRight}
                  y2={y}
                  stroke="rgba(255, 255, 255, 0.06)"
                  strokeWidth="1"
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="rgba(255, 255, 255, 0.42)"
                  fontSize="10"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {val >= 60 ? `${(val / 60).toFixed(val % 60 === 0 ? 0 : 1)}h` : `${val}m`}
                </text>
              </g>
            );
          })}

          {/* Baseline */}
          <line
            x1={padLeft}
            y1={padTop + innerH}
            x2={svgWidth - padRight}
            y2={padTop + innerH}
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth="1"
          />

          {/* Daily Average Reference Line */}
          {showAvgLine && (
            <g>
              <line
                x1={padLeft}
                y1={avgY}
                x2={svgWidth - padRight}
                y2={avgY}
                stroke="rgba(255, 255, 255, 0.22)"
                strokeDasharray="2 4"
                strokeWidth="1"
              />
              <text
                x={padLeft + 4}
                y={avgY - 5}
                textAnchor="start"
                fill="rgba(255, 255, 255, 0.48)"
                fontSize="9.5"
                fontWeight="600"
              >
                Avg {avgMinutes}m
              </text>
            </g>
          )}

          {/* Goal Target Reference Line */}
          <g>
            <line
              x1={padLeft}
              y1={goalY}
              x2={svgWidth - padRight}
              y2={goalY}
              stroke="var(--accent-border, var(--accent))"
              strokeDasharray="5 4"
              strokeWidth="1.25"
              opacity="0.85"
            />
            <text
              x={svgWidth - padRight}
              y={goalY - 6}
              textAnchor="end"
              fill="var(--accent-text, var(--accent))"
              fontSize="10"
              fontWeight="600"
            >
              {t('dailyTarget', lang as any)} · {goalMinutes}m
            </text>
          </g>

          {/* Chart Body: Bars Mode */}
          {chartMode === 'bars' &&
            points.map(({ x, y, h, d }, idx) => {
              const isHovered = hoveredIdx === idx;
              const isPeak = d === peakDay && d.minutes > 0;
              const bx = x - barWidth / 2;
              const barH = d.minutes > 0 ? Math.max(5, h) : 0;
              const by = padTop + innerH - barH;
              const delay = Math.min(0.28, idx * (rangeDays === 7 ? 0.035 : 0.012));

              return (
                <g key={d.key}>
                  {/* Subtle full-height hover column */}
                  {isHovered && (
                    <rect
                      x={x - slotW / 2 + 2}
                      y={padTop}
                      width={Math.max(4, slotW - 4)}
                      height={innerH}
                      rx="6"
                      fill="rgba(255, 255, 255, 0.045)"
                    />
                  )}

                  {/* Subtle bar rail for empty days */}
                  {d.minutes === 0 && (
                    <rect
                      x={bx}
                      y={padTop + innerH - 3}
                      width={barWidth}
                      height="3"
                      rx="1.5"
                      fill="rgba(255, 255, 255, 0.08)"
                    />
                  )}

                  {/* Animated filled bar */}
                  {d.minutes > 0 && (
                    <motion.rect
                      x={bx}
                      y={by}
                      width={barWidth}
                      height={barH}
                      rx={rangeDays === 30 ? 3.5 : 6}
                      fill={isPeak ? `url(#${barPeakGradId})` : `url(#${barGradId})`}
                      initial={{ scaleY: 0, opacity: 0.35 }}
                      animate={{
                        scaleY: 1,
                        opacity: hoveredIdx === null || isHovered ? 1 : 0.55,
                      }}
                      transition={{
                        scaleY: { duration: 0.36, delay, ease: [0.22, 1, 0.36, 1] },
                        opacity: { duration: 0.16 },
                      }}
                      style={{
                        transformBox: 'fill-box',
                        transformOrigin: 'bottom',
                        filter: isHovered ? 'brightness(1.18)' : 'none',
                      }}
                    />
                  )}

                  {/* Peak diamond cap */}
                  {isPeak && (
                    <motion.circle
                      cx={x}
                      cy={Math.max(padTop + 4, by - 7)}
                      r="2.6"
                      fill="var(--accent-text, var(--accent))"
                      initial={{ scale: 0, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.24, delay: delay + 0.18 }}
                    />
                  )}

                  {/* Value above bar on 7d/14d or when hovered */}
                  {d.minutes > 0 && (rangeDays === 7 || (rangeDays === 14 && (isPeak || isHovered)) || (rangeDays === 30 && isHovered)) && (
                    <text
                      x={x}
                      y={Math.max(padTop + 10, by - (isPeak ? 13 : 6))}
                      textAnchor="middle"
                      fill={isPeak || isHovered ? 'var(--accent-text, #fff)' : 'rgba(255, 255, 255, 0.78)'}
                      fontSize={rangeDays === 7 ? '10.5' : '9.5'}
                      fontWeight="650"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {d.minutes}
                    </text>
                  )}

                  {/* X-Axis label */}
                  {d.dayStr && (
                    <text
                      x={x}
                      y={svgHeight - 10}
                      textAnchor="middle"
                      fill={isHovered ? '#fff' : isPeak ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.5)'}
                      fontSize={rangeDays === 7 ? '11' : '10'}
                      fontWeight={isHovered || isPeak ? '650' : '500'}
                    >
                      {d.dayStr}
                    </text>
                  )}

                  {/* Generous invisible hit area */}
                  <rect
                    x={x - slotW / 2}
                    y={padTop}
                    width={slotW}
                    height={innerH + padBottom}
                    fill="transparent"
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setHoveredIdx(idx)}
                  />
                </g>
              );
            })}

          {/* Chart Body: Area / Trend Mode */}
          {chartMode === 'area' && points.length > 0 && (
            <g>
              <motion.path
                d={areaPath}
                fill={`url(#${areaGradId})`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
              />
              <motion.path
                d={linePath}
                fill="none"
                stroke="var(--accent-text, var(--accent))"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: 0, opacity: 0.4 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
              />

              {/* Hover Crosshair */}
              {hoveredPoint && (
                <line
                  x1={hoveredPoint.x}
                  y1={padTop}
                  x2={hoveredPoint.x}
                  y2={padTop + innerH}
                  stroke="rgba(255, 255, 255, 0.2)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              )}

              {/* Data Nodes & Hit Areas */}
              {points.map(({ x, y, d }, idx) => {
                const isHovered = hoveredIdx === idx;
                const isPeak = d === peakDay && d.minutes > 0;
                return (
                  <g key={d.key}>
                    {(d.minutes > 0 || isHovered) && (
                      <circle
                        cx={x}
                        cy={y}
                        r={isHovered ? 5 : isPeak ? 4 : rangeDays === 7 ? 3.2 : 2.2}
                        fill={isHovered ? '#fff' : 'var(--accent)'}
                        stroke={isHovered ? 'var(--accent)' : 'rgba(10, 12, 18, 0.9)'}
                        strokeWidth={isHovered ? 2.5 : 1.5}
                        style={{ transition: 'r 0.14s ease, fill 0.14s ease' }}
                      />
                    )}
                    {d.dayStr && (
                      <text
                        x={x}
                        y={svgHeight - 10}
                        textAnchor="middle"
                        fill={isHovered ? '#fff' : isPeak ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.5)'}
                        fontSize={rangeDays === 7 ? '11' : '10'}
                        fontWeight={isHovered || isPeak ? '650' : '500'}
                      >
                        {d.dayStr}
                      </text>
                    )}
                    <rect
                      x={x - slotW / 2}
                      y={padTop}
                      width={slotW}
                      height={innerH + padBottom}
                      fill="transparent"
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHoveredIdx(idx)}
                    />
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      </div>

      {/* Task-Tagged Breakdown */}
      <div data-testid="analyticsTaskBreakdown" className="sga-tasks-section">
        <div className="sga-tasks-head">
          <span className="sga-tasks-title">
            Time by task ({rangeDays}d)
          </span>
          <span className="sga-tasks-hint">
            {taskBreakdown.items.length > 0
              ? 'Click a row to filter chart'
              : 'Assign a task when focusing to track hours'}
          </span>
        </div>

        {taskBreakdown.items.length === 0 ? (
          <div className="sga-empty">
            No focus sessions logged in the last {rangeDays} days.
          </div>
        ) : (
          <div className="sga-task-list">
            {taskBreakdown.items.slice(0, 8).map(item => {
              const isSelected = activeTaskFilterId === item.taskId;
              return (
                <button
                  key={item.taskId}
                  type="button"
                  data-testid={`analyticsTaskRow-${item.taskId}`}
                  aria-pressed={isSelected}
                  onClick={() =>
                    setSelectedTaskId(prev => (prev === item.taskId ? null : item.taskId))
                  }
                  className={`sga-task-row ${isSelected ? 'is-selected' : ''}`}
                >
                  <div className="sga-task-top">
                    <span className="sga-task-name">
                      {item.done ? '✓ ' : ''}
                      {item.title}
                    </span>
                    <span className="sga-task-meta tabular-nums">
                      <span>{fmtDur(item.ms)}</span>
                      <span className="sga-dot" aria-hidden="true">·</span>
                      <span>
                        {item.totalCount} {item.totalCount === 1 ? 'session' : 'sessions'}
                      </span>
                      <span className="sga-dot" aria-hidden="true">·</span>
                      <span className="sga-task-pct">{item.sharePct}%</span>
                    </span>
                  </div>
                  <div className="sga-task-track">
                    <div
                      className="sga-task-fill"
                      style={{
                        width: `${Math.max(2, Math.min(100, item.sharePct))}%`,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
