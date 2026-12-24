"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, AlertTriangle, Cpu, DollarSign, Layers, Timer } from "lucide-react";

import { trpc } from "~/trpc/client";
import { SkeletonList } from "~/components/app/skeleton-list";

const DAY_WINDOWS = [7, 14, 30] as const;

export function AnalyticsStatCard({
  label,
  value,
  icon: Icon,
  accent,
  suffix,
}: Readonly<{
  label: string;
  value: string | number;
  icon: React.ElementType;
  accent?: string;
  suffix?: string;
}>) {
  return (
    <div className="mailos-analytics-stat">
      <div
        className="mailos-analytics-stat-head"
        style={accent ? { color: accent } : undefined}
      >
        <Icon size={13} aria-hidden="true" />
        <span>{label}</span>
      </div>
      <span className="mailos-analytics-stat-val">
        {value}
        {suffix ? <span className="mailos-analytics-stat-suffix">{suffix}</span> : null}
      </span>
    </div>
  );
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

function formatUsd(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

/**
 * AI Usage, Latency, Provider Routing & Cost Telemetry section for /analytics.
 * Reuses AnalyticsStatCard and existing MailOS surface tokens.
 */
export function AiUsagePanel() {
  const [days, setDays] = useState<(typeof DAY_WINDOWS)[number]>(14);
  const query = trpc.observability.aiUsageSummary.useQuery(
    { days },
    { staleTime: 30_000, refetchInterval: 60_000 },
  );

  const data = query.data;
  const totalTokens = (data?.totalPromptTokens ?? 0) + (data?.totalCompletionTokens ?? 0);
  const fallbackRate =
    data && data.totalCalls > 0 ? Math.round((data.fallbackCalls / data.totalCalls) * 100) : 0;

  const renderPanelBody = () => {
    if (query.isLoading) {
      return <SkeletonList count={3} />;
    }
    if (!data || data.totalCalls === 0) {
      return (
        <output className="mailos-empty-panel" style={{ display: "block" }}>
          <p style={{ margin: 0, fontSize: 13 }}>
            No AI telemetry recorded in the last {days} days yet. Use Agent, Smart Reply, Brief, or
            Tone check to populate live metrics.
          </p>
        </output>
      );
    }

    return (
      <>
        <div className="mailos-analytics-stat-grid">
          <AnalyticsStatCard label="AI calls" value={data.totalCalls} icon={Activity} accent="#60a5fa" />
          <AnalyticsStatCard label="Tokens" value={formatCompactTokens(totalTokens)} icon={Layers} />
          <AnalyticsStatCard label="Avg latency" value={data.avgLatencyMs} icon={Timer} suffix="ms" />
          <AnalyticsStatCard label="p95 latency" value={data.p95LatencyMs} icon={Timer} accent="#fbbf24" suffix="ms" />
          <AnalyticsStatCard
            label="Fallback rate"
            value={fallbackRate}
            icon={AlertTriangle}
            accent={fallbackRate > 0 ? "#fbbf24" : "#34d399"}
            suffix="%"
          />
          <AnalyticsStatCard
            label="Est. cost"
            value={formatUsd(data.totalCostUsd)}
            icon={DollarSign}
            accent="#34d399"
          />
        </div>

        {data.timeline.length > 0 ? (
          <div className="mailos-ai-chart-wrap">
            <ResponsiveContainer width="100%" height={150}>
              <AreaChart data={data.timeline} margin={{ top: 4, right: 4, bottom: 0, left: -28 }}>
                <defs>
                  <linearGradient id="mailosAiCalls" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#60a5fa" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#60a5fa" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 10, fill: "var(--mailos-dim)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10, fill: "var(--mailos-dim)" }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: "#0d0d0d",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 8,
                    fontSize: 12,
                    color: "var(--mailos-text)",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="calls"
                  name="AI calls"
                  stroke="#60a5fa"
                  strokeWidth={1.5}
                  fill="url(#mailosAiCalls)"
                  dot={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : null}

        {data.byFeature.length > 0 ? (
          <div className="mailos-ai-table-wrap">
            <table className="mailos-ai-table">
              <thead>
                <tr>
                  <th>Feature</th>
                  <th>Calls</th>
                  <th>Tokens</th>
                  <th>Avg ms</th>
                  <th>Est. cost</th>
                </tr>
              </thead>
              <tbody>
                {data.byFeature.map((row) => (
                  <tr key={row.feature}>
                    <td className="mailos-mono-tag">{row.feature}</td>
                    <td>{row.calls}</td>
                    <td>{formatCompactTokens(row.tokens)}</td>
                    <td>{row.avgLatencyMs}</td>
                    <td>{formatUsd(row.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </>
    );
  };

  return (
    <section className="mailos-ai-usage-panel">
      <div className="mailos-ai-panel-head">
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <Cpu size={14} style={{ color: "var(--mailos-accent-bright)" }} aria-hidden="true" />
          <h2 className="mailos-ai-panel-title">AI Usage &amp; Provider Routing</h2>
        </div>

        <div className="mailos-ai-window-tabs" aria-label="AI telemetry time range">
          {DAY_WINDOWS.map((win) => (
            <button
              key={win}
              type="button"
              className="mailos-bundle-chip"
              data-active={days === win}
              onClick={() => setDays(win)}
            >
              {win}d
            </button>
          ))}
        </div>
      </div>

      {data && data.configuredProviders.length > 0 ? (
        <div className="mailos-ai-provider-bar">
          <span className="mailos-mono-tag">Routing chain:</span>
          {data.configuredProviders.map((provider, idx) => (
            <span key={provider} className="mailos-rule-pill" data-kind={idx === 0 ? "action" : "condition"}>
              {idx === 0 ? `${provider} (primary)` : `${provider} (fallback)`}
            </span>
          ))}
        </div>
      ) : null}

      {renderPanelBody()}
    </section>
  );
}
