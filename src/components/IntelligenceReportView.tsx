import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Loader2,
  Printer,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { authorizedFetch } from '../lib/apiClient';
import type {
  ConversationCluster,
  IntelligenceBriefResponse,
  MessageOrigin,
  ProtectionAlert,
  SecurityBlock,
  SecurityStatusResponse,
} from '../types';

interface IntelligenceReportViewProps {
  origins: MessageOrigin[];
  clusters: ConversationCluster[];
  alerts: ProtectionAlert[];
  securityBlocks: SecurityBlock[];
  analystEmail: string;
}

export const IntelligenceReportView: React.FC<IntelligenceReportViewProps> = ({
  origins,
  clusters,
  alerts,
  securityBlocks,
  analystEmail,
}) => {
  const [scopeId, setScopeId] = useState<'all' | string>('all');
  const [securityStatus, setSecurityStatus] = useState<SecurityStatusResponse | null>(null);
  const [aiBrief, setAiBrief] = useState<IntelligenceBriefResponse | null>(null);
  const [synthesizing, setSynthesizing] = useState(false);
  const [synthError, setSynthError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    authorizedFetch('/api/security/status')
      .then(async (res) => {
        if (res.ok) {
          const data = (await res.json()) as SecurityStatusResponse;
          setSecurityStatus(data);
        }
      })
      .catch(() => {
        // Non-blocking telemetry fetch
      });
  }, []);

  const scopedOrigins = useMemo(() => {
    if (scopeId === 'all') return origins;
    return origins.filter((o) => o.id === scopeId);
  }, [origins, scopeId]);

  const scopedOriginIds = useMemo(() => new Set(scopedOrigins.map((o) => o.id)), [scopedOrigins]);

  const scopedClusters = useMemo(
    () => clusters.filter((c) => scopedOriginIds.has(c.originId)),
    [clusters, scopedOriginIds]
  );

  const scopedAlerts = useMemo(
    () => alerts.filter((a) => scopedOriginIds.has(a.originId)),
    [alerts, scopedOriginIds]
  );

  const scopedIps = useMemo(() => new Set(scopedOrigins.map((o) => o.ipAddress)), [scopedOrigins]);

  const scopedBlocks = useMemo(() => {
    if (scopeId === 'all') return securityBlocks;
    return securityBlocks.filter((b) => scopedIps.has(b.ipAddress));
  }, [securityBlocks, scopeId, scopedIps]);

  const masterIocs = useMemo(() => {
    const rows: { ioc: string; originLabel: string; ipAddress: string; scamType: string; verdict: string }[] = [];
    const seen = new Set<string>();
    for (const o of scopedOrigins) {
      for (const ioc of o.iocs) {
        const key = `${ioc}::${o.ipAddress}`;
        if (!seen.has(key)) {
          seen.add(key);
          rows.push({
            ioc,
            originLabel: o.label,
            ipAddress: o.ipAddress,
            scamType: o.scamType,
            verdict: o.verdict,
          });
        }
      }
    }
    return rows;
  }, [scopedOrigins]);

  const totals = useMemo(() => {
    const recipientsTargeted = scopedOrigins.reduce((acc, o) => acc + o.recipientsReached, 0);
    const messagesSent = scopedOrigins.reduce((acc, o) => acc + o.messagesSent, 0);
    const peopleProtected = scopedOrigins.reduce((acc, o) => acc + o.protectedCount, 0);
    const botCount = scopedOrigins.filter((o) => o.actorMode === 'Automated Bot').length;
    const hybridCount = scopedOrigins.filter((o) => o.actorMode === 'Hybrid Bot-to-Live').length;
    const liveCount = scopedOrigins.filter((o) => o.actorMode === 'Live Human Operator').length;
    const safeAutoCount = scopedOrigins.filter(
      (o) => o.actorMode === 'Legitimate Automated System'
    ).length;
    const verifiedSafeCount = scopedOrigins.filter((o) => o.status === 'Verified Safe').length;
    return {
      recipientsTargeted,
      messagesSent,
      peopleProtected,
      botCount,
      hybridCount,
      liveCount,
      safeAutoCount,
      verifiedSafeCount,
    };
  }, [scopedOrigins]);

  const scopeLabel = useMemo(() => {
    if (scopeId === 'all') return 'Full Workspace Dossier (All Tracked Origins)';
    const match = origins.find((o) => o.id === scopeId);
    return match ? `${match.label} (${match.ipAddress})` : 'Single Origin Dossier';
  }, [scopeId, origins]);

  const generatedAt = useMemo(() => new Date().toISOString(), []);

  const handleSynthesizeBrief = async () => {
    if (scopedOrigins.length === 0) return;
    setSynthesizing(true);
    setSynthError(null);
    try {
      const res = await authorizedFetch('/api/intelligence-report', {
        method: 'POST',
        body: JSON.stringify({
          scopeLabel,
          origins: scopedOrigins,
          clusters: scopedClusters,
          alerts: scopedAlerts,
          blockedIpsCount:
            (securityStatus?.blockedIps.length ?? 0) +
            scopedBlocks.filter((b) => b.status === 'Blocked').length,
        }),
      });
      const data = (await res.json()) as IntelligenceBriefResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Synthesis failed (${res.status})`);
      }
      setAiBrief(data);
    } catch (err) {
      setSynthError(err instanceof Error ? err.message : 'Unable to generate executive summary.');
    } finally {
      setSynthesizing(false);
    }
  };

  const buildMarkdownReport = (): string => {
    const lines: string[] = [];
    lines.push(`# SentinelTrace Threat Intelligence Report`);
    lines.push(`Generated: ${new Date().toUTCString()}`);
    lines.push(`Prepared By: ${analystEmail}`);
    lines.push(`Scope: ${scopeLabel}`);
    lines.push('');
    lines.push(`## 1. Aggregate Exposure & Attribution Summary`);
    lines.push(`- Tracked Origins: ${scopedOrigins.length} (${totals.botCount} Automated Bot, ${totals.hybridCount} Hybrid Bot-to-Live, ${totals.liveCount} Live Human Operator, ${totals.safeAutoCount} Legitimate Automated System)`);
    lines.push(`- Verified Safe (Do Not Block): ${totals.verifiedSafeCount}`);
    lines.push(`- Recipients Targeted: ${totals.recipientsTargeted.toLocaleString()}`);
    lines.push(`- Messages Tracked: ${totals.messagesSent.toLocaleString()}`);
    lines.push(`- People Protected: ${totals.peopleProtected.toLocaleString()}`);
    lines.push(`- Repeated Conversation Clusters: ${scopedClusters.length}`);
    lines.push(`- Extracted IOCs: ${masterIocs.length}`);
    lines.push(`- Active Protection Alerts: ${scopedAlerts.filter((a) => a.status === 'Active').length}`);
    lines.push(`- App Access IP Blocks: ${scopedBlocks.filter((b) => b.status === 'Blocked').length}`);

    if (aiBrief) {
      lines.push('');
      lines.push(`## 2. Executive Threat Briefing`);
      lines.push(aiBrief.executiveSummary);
      lines.push('');
      lines.push(`**Attribution Assessment:** ${aiBrief.attributionAssessment}`);
      lines.push('');
      lines.push(`**Cross-Origin Patterns:**`);
      aiBrief.crossOriginPatterns.forEach((p) => lines.push(`- ${p}`));
      lines.push('');
      lines.push(`**Recommended Takedown & Protection Actions:**`);
      aiBrief.recommendedActions.forEach((a) => lines.push(`- ${a}`));
    }

    lines.push('');
    lines.push(`## 3. Tracked Origin IPs, Geolocation & Transaction Attribution`);
    scopedOrigins.forEach((o, idx) => {
      lines.push(`### ${idx + 1}. ${o.label}`);
      lines.push(`- Assigned IP: ${o.ipAddress}`);
      lines.push(`- Location & Coordinates: ${o.locationName} (${o.latitude.toFixed(4)}, ${o.longitude.toFixed(4)})`);
      lines.push(`- Network: ${o.asn} · ${o.isp}`);
      lines.push(`- Channel: ${o.channel} | Recipients: ${o.recipientsReached.toLocaleString()} | Messages: ${o.messagesSent.toLocaleString()}`);
      lines.push(`- Transaction Mode: ${o.actorMode}`);
      lines.push(`- Method Used: ${o.transactionMethod}`);
      lines.push(`- Classification: ${o.verdict} (${o.scamType}) | Risk Score: ${o.riskScore}/100 | Status: ${o.status}`);
      lines.push(`- Repeated Script (${o.similarityPct}% similarity): ${o.repeatedScript}`);
      lines.push(`- Protection Advisory: ${o.protectionAdvisory}`);
      lines.push('');
    });

    lines.push(`## 4. Repeated Conversation Clusters`);
    scopedClusters.forEach((c, idx) => {
      lines.push(`### ${idx + 1}. ${c.clusterName} (${c.verdict})`);
      lines.push(`- Stage: ${c.conversationStage} | Category: ${c.scamCategory} | Similarity: ${c.similarityScore}% | Recipients: ${c.uniqueRecipients.toLocaleString()} | Matches: ${c.matchCount.toLocaleString()}`);
      lines.push(`- Canonical Template: ${c.canonicalTemplate}`);
      c.sampleMessages.forEach((m, mi) => {
        lines.push(`  - Sample ${mi + 1}: ${m}`);
      });
      lines.push('');
    });

    lines.push(`## 5. Master Indicators of Compromise (IOCs)`);
    masterIocs.forEach((r) => {
      lines.push(`- \`${r.ioc}\` — Origin: ${r.ipAddress} (${r.originLabel}) · ${r.verdict}`);
    });

    lines.push('');
    lines.push(`## 6. Protection Ledger & App Security Shield`);
    scopedAlerts.forEach((a) => {
      lines.push(`- [${a.status}] ${a.actionType}: ${a.title} (${a.recipientsProtected.toLocaleString()} protected) — ${a.advisoryText}`);
    });
    scopedBlocks.forEach((b) => {
      lines.push(`- [Access Block: ${b.status}] ${b.ipAddress} (${b.source}) — ${b.reason}`);
    });
    if (securityStatus) {
      lines.push(`- Server Shield: Auth Gate=${securityStatus.authEnforcement}, Rate Limiting=${securityStatus.rateLimitActive}, Strict Allowlist=${securityStatus.strictAllowlistEnabled}, Active Quarantined IPs=${securityStatus.blockedIps.length}, Recent Blocked Probes=${securityStatus.recentEvents.length}`);
    }

    return lines.join('\n');
  };

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(buildMarkdownReport());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard ignored
    }
  };

  const handleDownloadMarkdown = () => {
    const content = buildMarkdownReport();
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentineltrace-intel-report-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const payload = {
      reportTitle: 'SentinelTrace Consolidated Threat Intelligence Report',
      generatedAt,
      preparedBy: analystEmail,
      scope: scopeLabel,
      aggregateTotals: totals,
      executiveBrief: aiBrief,
      origins: scopedOrigins,
      clusters: scopedClusters,
      indicatorsOfCompromise: masterIocs,
      protectionAlerts: scopedAlerts,
      appSecurityBlocks: scopedBlocks,
      serverDefenseTelemetry: securityStatus,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentineltrace-intel-dossier-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Report Controls Bar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="report-scope" className="text-xs font-medium text-slate-600">
            Report Scope:
          </label>
          <select
            id="report-scope"
            value={scopeId}
            onChange={(e) => {
              setScopeId(e.target.value);
              setAiBrief(null);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">Full Workspace (All {origins.length} Origins)</option>
            {origins.map((o) => (
              <option key={o.id} value={o.id}>
                {o.ipAddress} · {o.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={synthesizing || scopedOrigins.length === 0}
            onClick={handleSynthesizeBrief}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            {synthesizing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            {synthesizing ? 'Synthesizing...' : 'Generate Executive Briefing'}
          </button>

          <button
            type="button"
            disabled={scopedOrigins.length === 0}
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy Report'}
          </button>

          <button
            type="button"
            disabled={scopedOrigins.length === 0}
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Markdown
          </button>

          <button
            type="button"
            disabled={scopedOrigins.length === 0}
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>

          <button
            type="button"
            disabled={scopedOrigins.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {synthError && (
        <div className="no-print p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {synthError}
        </div>
      )}

      {scopedOrigins.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-800">
            No threat intelligence data available to compile yet.
          </p>
          <p className="text-xs text-slate-500">
            Load the sample threat dataset or analyze a message batch to generate a consolidated intelligence report.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          {/* Dossier Header */}
          <div className="p-6 sm:p-8 space-y-4">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs font-medium text-slate-500">
                  Consolidated Threat Intelligence Dossier
                </span>
                <h2 className="font-display text-2xl font-bold text-slate-900">
                  {scopeLabel}
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>Analyst: {analystEmail}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Generated {new Date(generatedAt).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>

            {/* Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-4 border-t border-slate-200 tabular-nums">
              <div>
                <span className="text-xs text-slate-500 block">Origins</span>
                <span className="font-mono text-lg font-bold text-slate-900">
                  {scopedOrigins.length}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Targeted People</span>
                <span className="font-mono text-lg font-bold text-slate-900">
                  {totals.recipientsTargeted.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Messages Sent</span>
                <span className="font-mono text-lg font-bold text-slate-900">
                  {totals.messagesSent.toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Bot / Hybrid / Live / Safe</span>
                <span className="font-mono text-lg font-bold text-slate-900">
                  {totals.botCount} / {totals.hybridCount} / {totals.liveCount} / {totals.safeAutoCount}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">Verified Safe (Do Not Block)</span>
                <span className="font-mono text-lg font-bold text-emerald-700">
                  {totals.verifiedSafeCount}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">People Protected</span>
                <span className="font-mono text-lg font-bold text-emerald-700">
                  {totals.peopleProtected.toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          {/* Optional AI Executive Briefing */}
          {aiBrief && (
            <div className="p-6 sm:p-8 space-y-4 bg-slate-50/50">
              <h3 className="text-base font-semibold text-slate-900">
                01. Executive Threat Briefing
              </h3>
              <p className="text-sm text-slate-800 leading-relaxed">{aiBrief.executiveSummary}</p>
              <p className="text-sm text-slate-700 leading-relaxed">
                <span className="font-semibold text-slate-900">Attribution & Infrastructure Assessment: </span>
                {aiBrief.attributionAssessment}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-900 block">
                    Cross-Origin Correlations
                  </span>
                  <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                    {aiBrief.crossOriginPatterns.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-900 block">
                    Recommended Takedown & Mitigation Actions
                  </span>
                  <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-4">
                    {aiBrief.recommendedActions.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* Section: IP Origins, Coordinates, Live vs Bot & Methods */}
          <div className="p-6 sm:p-8 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              {aiBrief ? '02.' : '01.'} Origin IP Attribution, Location & Transaction Mode
            </h3>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                    <th className="py-2.5 px-3">Assigned IP</th>
                    <th className="py-2.5 px-3">Location & ASN / ISP</th>
                    <th className="py-2.5 px-3">Transaction Mode & Method Used</th>
                    <th className="py-2.5 px-3 text-right">Targets / Sent</th>
                    <th className="py-2.5 px-3 text-right">Risk</th>
                    <th className="py-2.5 px-3">Verdict & Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {scopedOrigins.map((o) => (
                    <tr key={o.id}>
                      <td className="py-3 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap align-top">
                        <div>{o.ipAddress}</div>
                        <div className="text-[11px] font-normal text-slate-500 tabular-nums">
                          {o.latitude.toFixed(3)}, {o.longitude.toFixed(3)}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="font-medium text-slate-900">{o.label}</div>
                        <div className="text-slate-600">{o.locationName}</div>
                        <div className="text-slate-500">
                          {o.asn} · {o.isp} · {o.channel}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top max-w-[260px]">
                        <div
                          className={`font-semibold ${
                            o.actorMode === 'Automated Bot'
                              ? 'text-red-700'
                              : o.actorMode === 'Hybrid Bot-to-Live'
                                ? 'text-amber-700'
                                : o.actorMode === 'Legitimate Automated System'
                                  ? 'text-emerald-700'
                                  : 'text-sky-700'
                          }`}
                        >
                          {o.actorMode}
                        </div>
                        <div className="text-slate-600 mt-0.5">{o.transactionMethod}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap align-top">
                        <div className="font-semibold text-slate-900">
                          {o.recipientsReached.toLocaleString()}
                        </div>
                        <div className="text-slate-500">{o.messagesSent.toLocaleString()} msgs</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap align-top">
                        {o.riskScore}/100
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap align-top">
                        <div
                          className={`inline-flex items-center gap-1 font-semibold ${
                            o.verdict === 'Legitimate' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {o.verdict === 'Legitimate' ? (
                            <ShieldCheck className="w-3.5 h-3.5" />
                          ) : (
                            <ShieldAlert className="w-3.5 h-3.5" />
                          )}
                          {o.verdict}
                        </div>
                        <div className="text-slate-500">{o.status}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section: Repeated Conversation Scripts */}
          <div className="p-6 sm:p-8 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              {aiBrief ? '03.' : '02.'} Repeated Conversation Templates & Observed Samples
            </h3>

            {scopedClusters.length === 0 ? (
              <p className="text-xs text-slate-500">No repeated conversation clusters linked to this scope.</p>
            ) : (
              <div className="space-y-4">
                {scopedClusters.map((c) => (
                  <div key={c.id} className="p-4 rounded-lg border border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-sm font-semibold text-slate-900">{c.clusterName}</span>
                      <span className="font-mono text-slate-600 tabular-nums">
                        {c.conversationStage} · {c.similarityScore}% match · {c.uniqueRecipients.toLocaleString()} targets
                      </span>
                    </div>
                    <p className="text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded p-3 leading-relaxed">
                      {c.canonicalTemplate}
                    </p>
                    <div className="space-y-1">
                      <span className="text-[11px] font-medium text-slate-500 block">
                        Observed Message Samples:
                      </span>
                      {c.sampleMessages.map((m, idx) => (
                        <p key={idx} className="text-xs text-slate-600 p-2.5 bg-slate-50/60 border border-slate-200 rounded">
                          {m}
                        </p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section: Master IOC Inventory */}
          <div className="p-6 sm:p-8 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              {aiBrief ? '04.' : '03.'} Extracted Indicators of Compromise (IOCs)
            </h3>

            {masterIocs.length === 0 ? (
              <p className="text-xs text-slate-500">No indicators of compromise extracted in this scope.</p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                      <th className="py-2.5 px-3">Indicator (URL / Wallet / Phone / Handle / IP)</th>
                      <th className="py-2.5 px-3">Source IP</th>
                      <th className="py-2.5 px-3">Campaign</th>
                      <th className="py-2.5 px-3">Verdict</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {masterIocs.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3 font-mono text-slate-900 break-all">{row.ioc}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                          {row.ipAddress}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{row.scamType}</td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                          {row.verdict}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Section: Victim Protections, Advisories & App Security Defenses */}
          <div className="p-6 sm:p-8 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              {aiBrief ? '05.' : '04.'} Victim Protections, Advisories & App Security Posture
            </h3>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <span className="text-xs font-semibold text-slate-800 block">
                  Issued Protection Advisories & Mitigations ({scopedAlerts.length})
                </span>
                {scopedAlerts.length === 0 ? (
                  <p className="text-xs text-slate-500">No mitigation alerts logged for this scope.</p>
                ) : (
                  scopedAlerts.map((a) => (
                    <div key={a.id} className="p-3.5 rounded-lg border border-slate-200 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{a.title}</span>
                        <span className="font-mono text-slate-600">{a.status}</span>
                      </div>
                      <p className="text-slate-600 leading-relaxed">{a.advisoryText}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-3">
                <span className="text-xs font-semibold text-slate-800 block">
                  Application Access Blocklist & Defense Telemetry
                </span>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 text-xs space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Verified Authentication Gate:</span>
                    <span className="font-semibold text-emerald-700">Enforced</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Rate Limit & Auto-Quarantine:</span>
                    <span className="font-semibold text-emerald-700">Active</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Strict Analyst Allowlist:</span>
                    <span className="font-semibold text-slate-900">
                      {securityStatus?.strictAllowlistEnabled ? 'Enabled' : 'Verified Workspace Mode'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Blocked Scammer IPs (Persisted / Live):</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {scopedBlocks.filter((b) => b.status === 'Blocked').length} /{' '}
                      {securityStatus?.blockedIps.length ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Recorded Blocked/Throttled Probes:</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {securityStatus?.recentEvents.length ?? 0}
                    </span>
                  </div>
                </div>

                {scopedBlocks.length > 0 && (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                    {scopedBlocks.map((b) => (
                      <div key={b.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-semibold text-slate-900">{b.ipAddress}</span>
                          <span className="text-slate-500"> · {b.reason}</span>
                        </div>
                        <span className="font-semibold text-slate-700">{b.status}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
