import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Loader2,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
} from 'lucide-react';
import { authorizedFetch } from '../lib/apiClient';
import type { MessageOrigin, ProtectionAlert, RecipientWarningDraft } from '../types';

interface ProtectionLedgerViewProps {
  alerts: ProtectionAlert[];
  origins: MessageOrigin[];
  onResolveAlert: (alertId: string) => Promise<void>;
  onDispatchRecipientAlerts: (
    targetOrigins: MessageOrigin[],
    customAdvisory: string,
    titlePrefix?: string
  ) => Promise<void>;
  isAuthenticated: boolean;
  canEdit?: boolean;
}

function buildDefaultDoNotReplyMessage(targets: MessageOrigin[]): string {
  if (targets.length === 0) return '';
  const hasBot = targets.some(
    (o) => o.actorMode === 'Automated Bot' || o.actorMode === 'Hybrid Bot-to-Live'
  );
  const hasPhishing = targets.some(
    (o) => o.verdict === 'High-Risk Phishing' || o.scamType.toLowerCase().includes('phish')
  );
  const channels = Array.from(new Set(targets.map((o) => o.channel))).join('/');
  const types = Array.from(new Set(targets.map((o) => o.scamType))).slice(0, 3).join(', ');

  const reasons: string[] = [];
  if (hasBot) {
    reasons.push(
      'Replying (even "STOP" or "NO") confirms your number/handle is active to the automated bot and triggers more scam waves or live scammer handoff.'
    );
  }
  if (hasPhishing) {
    reasons.push(
      'Do NOT click links or reply with codes/addresses—these phishing messages harvest banking logins, one-time passcodes (OTP), and payment cards.'
    );
  }
  if (!hasBot && !hasPhishing) {
    reasons.push(
      'Replying engages a coordinated fraud script designed to move you to private messaging and extract money or personal data.'
    );
  }

  return `SECURITY ALERT (${channels}): You may have received a fraudulent ${types} message from a tracked bot/phishing origin. DO NOT REPLY. Why: ${reasons.join(' ')} Delete the message, block the sender, and verify any account alerts only via the official website or phone number on the back of your card.`.slice(
    0,
    980
  );
}

export const ProtectionLedgerView: React.FC<ProtectionLedgerViewProps> = ({
  alerts,
  origins,
  onResolveAlert,
  onDispatchRecipientAlerts,
  isAuthenticated,
  canEdit = false,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const botAndPhishingOrigins = useMemo(
    () =>
      origins.filter(
        (o) =>
          o.verdict !== 'Legitimate' &&
          o.status !== 'Verified Safe' &&
          o.actorMode !== 'Legitimate Automated System' &&
          (o.actorMode === 'Automated Bot' ||
            o.actorMode === 'Hybrid Bot-to-Live' ||
            o.verdict === 'High-Risk Phishing' ||
            o.verdict === 'Confirmed Scam')
      ),
    [origins]
  );

  const [targetScope, setTargetScope] = useState<'all' | string>('all');
  const [recipientContacts, setRecipientContacts] = useState('');
  const [warningTitle, setWarningTitle] = useState(
    'Do-Not-Reply Security Alert: Bot Scam & Phishing Warning'
  );
  const [warningMessage, setWarningMessage] = useState('');
  const [initializedDraft, setInitializedDraft] = useState(false);
  const [whyReasons, setWhyReasons] = useState<string[]>([
    'Replying confirms to the automated bot that your phone number or handle is live and active, triggering repeat scam waves.',
    'In Hybrid Bot-to-Live scams, any reply immediately routes your conversation from the bot opener to a live human fraud operator.',
    'Phishing replies and link clicks expose your banking credentials, one-time passcodes (OTP), or card details.',
  ]);
  const [drafting, setDrafting] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchError, setDispatchError] = useState<string | null>(null);
  const [dispatchSuccess, setDispatchSuccess] = useState<string | null>(null);

  const selectedTargets = useMemo(() => {
    if (targetScope === 'all') return botAndPhishingOrigins;
    return botAndPhishingOrigins.filter((o) => o.id === targetScope);
  }, [botAndPhishingOrigins, targetScope]);

  const targetedRecipientCount = useMemo(
    () => selectedTargets.reduce((acc, o) => acc + o.recipientsReached, 0),
    [selectedTargets]
  );

  useEffect(() => {
    if (selectedTargets.length > 0 && !initializedDraft) {
      setWarningMessage(buildDefaultDoNotReplyMessage(selectedTargets));
      setInitializedDraft(true);
    }
  }, [selectedTargets, initializedDraft]);

  const originMap = useMemo(() => {
    const map = new Map<string, MessageOrigin>();
    origins.forEach((o) => map.set(o.id, o));
    return map;
  }, [origins]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleResolve = async (alertId: string) => {
    setResolvingId(alertId);
    try {
      await onResolveAlert(alertId);
    } finally {
      setResolvingId(null);
    }
  };

  const handleGenerateAiDraft = async () => {
    if (selectedTargets.length === 0) return;
    setDrafting(true);
    setDispatchError(null);
    try {
      const res = await authorizedFetch('/api/recipient-warning', {
        method: 'POST',
        body: JSON.stringify({ origins: selectedTargets }),
      });
      const data = (await res.json()) as RecipientWarningDraft & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Failed to generate warning (${res.status})`);
      }
      if (data.alertTitle) setWarningTitle(data.alertTitle.slice(0, 120));
      if (data.alertMessage) setWarningMessage(data.alertMessage.slice(0, 980));
      if (Array.isArray(data.whyNotReplyReasons) && data.whyNotReplyReasons.length > 0) {
        setWhyReasons(data.whyNotReplyReasons);
      }
    } catch (err) {
      setDispatchError(err instanceof Error ? err.message : 'Unable to tailor warning draft.');
    } finally {
      setDrafting(false);
    }
  };

  const handleSendAlerts = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedTargets.length === 0) return;
    const msg = warningMessage.trim();
    if (msg.length < 10) {
      setDispatchError('Enter a clear warning message explaining why recipients should not reply.');
      return;
    }

    setDispatching(true);
    setDispatchError(null);
    setDispatchSuccess(null);
    try {
      await onDispatchRecipientAlerts(selectedTargets, msg, warningTitle.trim());
      const customContacts = recipientContacts
        .split(/[\n,;]+/)
        .map((c) => c.trim())
        .filter(Boolean);
      const contactNote =
        customContacts.length > 0
          ? ` Prepared recipient broadcast notice for ${customContacts.length} entered contact(s) and`
          : '';
      setDispatchSuccess(
        `Sent Do-Not-Reply alerts!${contactNote} Logged active warnings covering ${targetedRecipientCount.toLocaleString()} recipients across ${selectedTargets.length} Bot Scam & Phishing origin(s).`
      );
    } catch (err) {
      setDispatchError(err instanceof Error ? err.message : 'Failed to dispatch recipient alerts.');
    } finally {
      setDispatching(false);
    }
  };

  const handleExportNotice = () => {
    const contacts = recipientContacts
      .split(/[\n,;]+/)
      .map((c) => c.trim())
      .filter(Boolean);
    const lines = [
      `TITLE: ${warningTitle}`,
      `TARGETED ORIGINS (${selectedTargets.length}): ${selectedTargets.map((o) => `${o.ipAddress} (${o.scamType} · ${o.actorMode})`).join(', ')}`,
      `RECIPIENTS REACHED: ${targetedRecipientCount.toLocaleString()}`,
      contacts.length > 0 ? `ENTERED RECIPIENT CONTACTS: ${contacts.join(', ')}` : '',
      '',
      'ALERT MESSAGE:',
      warningMessage,
      '',
      'WHY YOU SHOULD NOT REPLY:',
      ...whyReasons.map((r, i) => `${i + 1}. ${r}`),
    ].filter(Boolean);

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `do-not-reply-alert-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalProtected = alerts.reduce((acc, a) => acc + a.recipientsProtected, 0);

  return (
    <div className="space-y-6">
      {/* Bot Scam & Phishing Recipient Warning Dispatcher */}
      <form
        onSubmit={handleSendAlerts}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-red-700">
              <ShieldAlert className="w-4 h-4" />
              <span>Bot Scam & Phishing Victim Protection Broadcast</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mt-1">
              Send Do-Not-Reply Alert to Bot Scam & Phishing Recipients
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Notify people targeted by Automated Bot scams, Hybrid Bot-to-Live hooks, and Phishing campaigns with clear reasons why they must not reply. Verified Safe automated systems are excluded.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-right shrink-0 tabular-nums">
            <span className="text-xs text-slate-500 block">Targeted Bot & Phishing Recipients</span>
            <span className="font-mono text-lg font-bold text-slate-900">
              {targetedRecipientCount.toLocaleString()} people
            </span>
            <span className="text-xs text-slate-500 block">
              across {selectedTargets.length} origin{selectedTargets.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {botAndPhishingOrigins.length === 0 ? (
          <div className="p-6 rounded-lg border border-slate-200 bg-slate-50 text-center text-xs text-slate-600">
            No active Bot Scam or Phishing origins found in your workspace. Load the sample dataset or analyze a message batch to identify targets.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Bot Scam & Phishing Origin Scope
                </label>
                <select
                  value={targetScope}
                  onChange={(e) => {
                    const next = e.target.value;
                    setTargetScope(next);
                    const nextTargets =
                      next === 'all'
                        ? botAndPhishingOrigins
                        : botAndPhishingOrigins.filter((o) => o.id === next);
                    setWarningMessage(buildDefaultDoNotReplyMessage(nextTargets));
                    setDispatchSuccess(null);
                    setDispatchError(null);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="all">
                    All Bot Scam & Phishing Origins ({botAndPhishingOrigins.length} origins ·{' '}
                    {botAndPhishingOrigins
                      .reduce((acc, o) => acc + o.recipientsReached, 0)
                      .toLocaleString()}{' '}
                    recipients)
                  </option>
                  {botAndPhishingOrigins.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.ipAddress} · {o.scamType} ({o.actorMode} · {o.recipientsReached.toLocaleString()} recipients)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Optional Recipient Emails / Phone Numbers (comma or line separated)
                </label>
                <input
                  type="text"
                  value={recipientContacts}
                  onChange={(e) => setRecipientContacts(e.target.value)}
                  placeholder="Optional: paste targeted recipient emails or numbers to include in dispatch"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/70 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <span>Why Recipients Must NOT Reply (Included in Alert)</span>
              </div>
              <ul className="space-y-1 text-xs text-amber-950 list-disc pl-5">
                {whyReasons.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-700">
                  Victim Warning Message (sent & logged for targeted recipients)
                </label>
                <button
                  type="button"
                  disabled={drafting || !canEdit}
                  onClick={handleGenerateAiDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  {drafting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {drafting ? 'Tailoring Alert...' : 'Tailor Do-Not-Reply Alert with AI'}
                </button>
              </div>
              <textarea
                value={warningMessage}
                readOnly={!canEdit}
                onChange={(e) => setWarningMessage(e.target.value)}
                rows={4}
                maxLength={980}
                className="w-full rounded-lg border border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {dispatchError && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
                {dispatchError}
              </div>
            )}

            {dispatchSuccess && (
              <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
                {dispatchSuccess}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopy('draft_msg', warningMessage)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  {copiedId === 'draft_msg' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      Copied Warning
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Alert Text
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleExportNotice}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Notice (.txt)
                </button>
              </div>

              {canEdit ? (
                <button
                  type="submit"
                  disabled={!isAuthenticated || dispatching || selectedTargets.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {dispatching ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {dispatching
                    ? 'Sending Alerts...'
                    : `Send Alert to ${targetedRecipientCount.toLocaleString()} Recipients`}
                </button>
              ) : (
                <span className="text-xs font-medium text-slate-500">
                  Read-Only · Designer unlock required to dispatch alerts
                </span>
              )}
            </div>
          </>
        )}
      </form>

      {/* Persisted Protection & Recipient Alert Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        <div className="px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Recipient Protection & Origin Mitigation Ledger
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Track blocked origin IPs, quarantined scam templates, and Do-Not-Reply victim warnings distributed to targeted individuals.
            </p>
          </div>
          <div className="text-right tabular-nums">
            <span className="text-xs text-slate-500 block">Total People Protected</span>
            <span className="font-mono text-xl font-semibold text-emerald-700">
              {totalProtected.toLocaleString()}
            </span>
          </div>
        </div>

        {alerts.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">No protection actions logged yet.</p>
            <p className="text-xs text-slate-500">
              Send a Do-Not-Reply alert above, block a tracked origin, or analyze a message batch to populate this ledger.
            </p>
          </div>
        ) : (
          alerts.map((alert) => {
            const origin = originMap.get(alert.originId);
            const isResolved = alert.status === 'Resolved';

            return (
              <div key={alert.id} className="p-6 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-slate-900">{alert.title}</h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>Action: {alert.actionType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {alert.recipientsProtected.toLocaleString()} recipients protected
                      </span>
                      {origin && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">
                            {origin.ipAddress} ({origin.locationName}) · {origin.actorMode}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        isResolved ? 'text-slate-600' : 'text-emerald-700'
                      }`}
                    >
                      {isResolved ? (
                        <ShieldOff className="w-3.5 h-3.5" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      {alert.status}
                    </span>

                    <button
                      type="button"
                      onClick={() => handleCopy(alert.id, alert.advisoryText)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {copiedId === alert.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy Advisory
                        </>
                      )}
                    </button>

                    {!isResolved && isAuthenticated && canEdit && (
                      <button
                        type="button"
                        disabled={resolvingId === alert.id}
                        onClick={() => handleResolve(alert.id)}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                      >
                        {resolvingId === alert.id ? 'Resolving...' : 'Mark Resolved'}
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed">
                  {alert.advisoryText}
                </p>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
