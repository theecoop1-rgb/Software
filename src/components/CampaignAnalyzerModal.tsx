import React, { useState } from 'react';
import { Loader2, MapPin, Save, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { authorizedFetch } from '../lib/apiClient';
import type { CampaignAnalysisResponse, ChannelType, IpLookupResponse } from '../types';

interface CampaignAnalyzerModalProps {
  isOpen: boolean;
  onClose: () => void;
  isAuthenticated: boolean;
  canEdit?: boolean;
  onSaveAnalyzedCampaign: (payload: {
    analysis: CampaignAnalysisResponse;
    ipLookup: IpLookupResponse | null;
    manualIp: string;
    channel: ChannelType;
    messages: string[];
    recipientsEstimate: number;
  }) => Promise<void>;
}

const PRESET_BATCHES: {
  label: string;
  ip: string;
  channel: ChannelType;
  recipientsEstimate: number;
  messages: string;
}[] = [
  {
    label: 'Pig Butchering Opener',
    ip: '197.210.70.44',
    channel: 'WhatsApp',
    recipientsEstimate: 480,
    messages: `Hi Daniel, sorry to bother you—is this Evelyn? My assistant saved the wrong number for our Hong Kong wine & gold briefing. You seem very polite anyway, where are you based?
Hi Jessica, sorry to bother you—is this Marcus? My assistant saved the wrong number for our Zurich gold liquidity briefing. You seem very kind anyway, which city are you in?
Hi Robert, sorry to bother you—is this Chloe? My assistant saved the wrong number for our Singapore private equity dinner. You seem very polite anyway, where are you located?
Hi Amanda, sorry to bother you—is this Lucas? My assistant saved the wrong number for our Geneva commodity briefing. Let's chat on Telegram @aurum_vip_desk.`,
  },
  {
    label: 'Delivery Smishing Wave',
    ip: '185.220.101.4',
    channel: 'SMS',
    recipientsEstimate: 950,
    messages: `USPS Alert: Package #US882104 cannot be delivered due to an incomplete street number. Confirm your address and $0.30 redelivery fee within 12h at https://usps-track-redelivery.top/a12
USPS Alert: Package #US991042 cannot be delivered due to an invalid zip code. Confirm your address and $0.30 redelivery fee within 12h at https://usps-track-redelivery.top/b49
DHL Alert: Parcel #DH310942 is held at customs. Pay $0.30 verification fee immediately at https://dhl-parcel-confirm.xyz/v9`,
  },
  {
    label: 'Remote Task Scam',
    ip: '128.199.142.88',
    channel: 'Telegram',
    recipientsEstimate: 340,
    messages: `Hello! Our Apollo Media recruitment team reviewed your profile for a remote App Rating & Hotel Review role ($180-$420/day, 45 mins). Reply YES to receive your training wallet code.
Hello! Our Zenith Digital recruitment team reviewed your profile for a remote App Rating & Hotel Review role ($220-$450/day, 40 mins). Message @hr_claire_882 to claim your USDT bonus.
Hello! Our Nova Marketing recruitment team selected you for part-time product optimization ($200-$390/day). Deposit 50 USDT at recruit-apollomedia.cc to unlock Tier 2 tasks.`,
  },
  {
    label: 'Legitimate Clinic Reminders',
    ip: '104.16.132.229',
    channel: 'SMS',
    recipientsEstimate: 180,
    messages: `Reminder: You have an upcoming dental checkup at Oakridge Family Clinic on Tuesday at 10:30 AM. Reply C to confirm or call 512-555-0194.
Reminder: You have an upcoming physical exam at Oakridge Family Clinic on Wednesday at 2:00 PM. Reply C to confirm or call 512-555-0194.
Reminder: Lab results review scheduled at Oakridge Family Clinic on Friday at 9:15 AM. Call 512-555-0194 to reschedule.`,
  },
];

export const CampaignAnalyzerModal: React.FC<CampaignAnalyzerModalProps> = ({
  isOpen,
  onClose,
  isAuthenticated,
  canEdit = false,
  onSaveAnalyzedCampaign,
}) => {
  const [messagesText, setMessagesText] = useState(PRESET_BATCHES[0].messages);
  const [senderIp, setSenderIp] = useState(PRESET_BATCHES[0].ip);
  const [channel, setChannel] = useState<ChannelType>(PRESET_BATCHES[0].channel);
  const [recipientsEstimate, setRecipientsEstimate] = useState<number>(PRESET_BATCHES[0].recipientsEstimate);

  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<CampaignAnalysisResponse | null>(null);
  const [ipLookup, setIpLookup] = useState<IpLookupResponse | null>(null);

  if (!isOpen) return null;

  const handleRunAnalysis = async () => {
    const lines = messagesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setError('Paste at least one outbound message (one per line) to analyze.');
      return;
    }

    setAnalyzing(true);
    setError(null);
    setAnalysis(null);
    setIpLookup(null);

    try {
      let tracedIp: IpLookupResponse | null = null;
      if (senderIp.trim()) {
        const ipRes = await authorizedFetch('/api/ip-lookup', {
          method: 'POST',
          body: JSON.stringify({ ipOrHeader: senderIp.trim() }),
        });
        if (ipRes.ok) {
          tracedIp = (await ipRes.json()) as IpLookupResponse;
          setIpLookup(tracedIp);
        }
      }

      const res = await authorizedFetch('/api/analyze-campaign', {
        method: 'POST',
        body: JSON.stringify({
          messages: lines,
          originIp: tracedIp?.ipAddress ?? senderIp.trim(),
          originLocation: tracedIp?.locationName ?? 'Unspecified',
          connectionType: tracedIp?.connectionType ?? 'Unspecified',
          ptrHostname: tracedIp?.ptrHostname ?? undefined,
          channel,
        }),
      });
      const data = (await res.json()) as CampaignAnalysisResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Analysis failed with HTTP ${res.status}`);
      }
      setAnalysis(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete campaign analysis.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSave = async () => {
    if (!analysis) return;
    setSaving(true);
    setError(null);
    try {
      const lines = messagesText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      await onSaveAnalyzedCampaign({
        analysis,
        ipLookup,
        manualIp: senderIp.trim() || '0.0.0.0',
        channel,
        messages: lines,
        recipientsEstimate: Math.max(lines.length, recipientsEstimate),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save campaign.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="analyzer-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="analyzer-modal-title" className="text-lg font-semibold text-slate-900">
              Analyze Mass Message Batch & Origin IP
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Detect repeated scam scripts, extract indicators of compromise, and pinpoint the sender’s IP location.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close analyzer"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1">Load sample batch:</span>
            {PRESET_BATCHES.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setMessagesText(preset.messages);
                  setSenderIp(preset.ip);
                  setChannel(preset.channel);
                  setRecipientsEstimate(preset.recipientsEstimate);
                  setAnalysis(null);
                  setIpLookup(null);
                  setError(null);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Origin IP Address or Header
              </label>
              <input
                type="text"
                value={senderIp}
                onChange={(e) => setSenderIp(e.target.value)}
                placeholder="e.g. 197.210.70.44"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Messaging Channel
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as ChannelType)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="SMS">SMS</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Telegram">Telegram</option>
                <option value="Email">Email</option>
                <option value="Mixed">Mixed</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Recipients Reached (Volume)
              </label>
              <input
                type="number"
                min={1}
                max={10000000}
                value={recipientsEstimate}
                onChange={(e) => setRecipientsEstimate(Number(e.target.value) || 1)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Outbound Messages from Origin (one message per line)
            </label>
            <textarea
              value={messagesText}
              onChange={(e) => setMessagesText(e.target.value)}
              rows={5}
              placeholder="Paste 2 or more messages sent from the same location to distinct recipients..."
              className="w-full rounded-lg border border-slate-300 bg-slate-50/60 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          {analysis && (
            <div className="border-t border-slate-200 pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  {analysis.verdict === 'Legitimate' ? (
                    <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 text-red-700 shrink-0" />
                  )}
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {analysis.verdict} · {analysis.scamType}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Cluster: {analysis.clusterName} · Stage: {analysis.conversationStage}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-5 text-xs tabular-nums">
                  <div>
                    <span className="text-slate-500">Risk Score: </span>
                    <span
                      className={`font-mono font-bold text-sm ${
                        analysis.riskScore >= 70
                          ? 'text-red-700'
                          : analysis.riskScore >= 40
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {analysis.riskScore}/100
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500">Script Similarity: </span>
                    <span className="font-mono font-bold text-sm text-slate-900">
                      {analysis.similarityPct}%
                    </span>
                  </div>
                </div>
              </div>

              {ipLookup && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
                  <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
                  <span className="font-mono font-semibold">{ipLookup.ipAddress}</span>
                  <span>·</span>
                  <span>{ipLookup.locationName}</span>
                  <span>·</span>
                  <span className="font-mono">
                    {ipLookup.latitude.toFixed(4)}, {ipLookup.longitude.toFixed(4)}
                  </span>
                  <span>·</span>
                  <span>
                    {ipLookup.asn} ({ipLookup.isp})
                  </span>
                </div>
              )}

              {(analysis.shouldBlock === false ||
                analysis.blockDecision === 'Do Not Block' ||
                analysis.actorMode === 'Legitimate Automated System') && (
                <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Policy Decision: Do Not Block — Legitimate Automated System</span>
                  </div>
                  <p>
                    This origin exhibits benign transactional/opt-in automation rather than fraud. It will be saved as Verified Safe and excluded from blocking.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                  <span className="text-xs text-slate-500 block">Transaction Mode</span>
                  <span
                    className={`text-sm font-semibold ${
                      analysis.actorMode === 'Automated Bot'
                        ? 'text-red-700'
                        : analysis.actorMode === 'Hybrid Bot-to-Live'
                          ? 'text-amber-700'
                          : analysis.actorMode === 'Legitimate Automated System'
                            ? 'text-emerald-700'
                            : 'text-sky-700'
                    }`}
                  >
                    {analysis.actorMode}
                  </span>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                  <span className="text-xs text-slate-500 block">Assigned Origin IP</span>
                  <span className="font-mono text-sm font-semibold text-slate-900">
                    {ipLookup?.ipAddress ?? analysis.assignedIp ?? (senderIp.trim() || 'Unassigned')}
                  </span>
                </div>
                <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
                  <span className="text-xs text-slate-500 block">Method Used & Policy</span>
                  <span className="text-sm font-semibold text-slate-900">
                    {analysis.deliveryMethod} · {analysis.blockDecision}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 space-y-1">
                <div>
                  <span className="font-semibold text-slate-900">Attribution & Detection Method: </span>
                  <span>{analysis.detectionMethod}</span>
                </div>
                {analysis.botIndicators && analysis.botIndicators.length > 0 && (
                  <div>
                    <span className="font-semibold text-slate-900">Observed Mode Signals: </span>
                    <span>{analysis.botIndicators.join(' · ')}</span>
                  </div>
                )}
                {analysis.legitimacySignals && analysis.legitimacySignals.length > 0 && (
                  <div className="text-emerald-800">
                    <span className="font-semibold">Legitimacy Signals: </span>
                    <span>{analysis.legitimacySignals.join(' · ')}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <span className="text-xs font-medium text-slate-500">
                    Extracted Repeated Script Template
                  </span>
                  <p className="text-sm text-slate-900 leading-relaxed">
                    {analysis.canonicalTemplate}
                  </p>
                </div>

                <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1.5">
                  <span className="text-xs font-medium text-slate-500">
                    Victim Protection Advisory
                  </span>
                  <p className="text-sm text-slate-900 leading-relaxed">
                    {analysis.protectionAdvisory}
                  </p>
                </div>
              </div>

              <div className="text-sm text-slate-700 space-y-2">
                <p>
                  <span className="font-medium text-slate-900">Forensic Rationale: </span>
                  {analysis.explanation}
                </p>
                {analysis.psychologicalTriggers.length > 0 && (
                  <p className="text-xs text-slate-600">
                    <span className="font-medium text-slate-800">Manipulation Tactics: </span>
                    {analysis.psychologicalTriggers.join(' · ')}
                  </p>
                )}
                {analysis.iocs.length > 0 && (
                  <p className="text-xs font-mono text-slate-700 break-all">
                    <span className="font-sans font-medium text-slate-800">Extracted IOCs: </span>
                    {analysis.iocs.join(' · ')}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            {!isAuthenticated
              ? 'Sign in with Google to analyze campaigns.'
              : canEdit
                ? 'Results can be saved directly to your Firestore threat workspace.'
                : 'Read-Only Mode: unlock with the original designer code to save changes.'}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              Close
            </button>
            <button
              type="button"
              disabled={analyzing}
              onClick={handleRunAnalysis}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {analyzing && <Loader2 className="w-4 h-4 animate-spin" />}
              {analyzing ? 'Analyzing...' : 'Run Fraud & Script Analysis'}
            </button>
            {analysis && isAuthenticated && canEdit && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save to Workspace
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
