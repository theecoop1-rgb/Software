import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  RefreshCw,
  ShieldBan,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { authorizedFetch } from '../lib/apiClient';
import type { SecurityBlock, SecurityStatusResponse } from '../types';

interface SecurityShieldViewProps {
  securityBlocks: SecurityBlock[];
  safeAutomatedOrigins?: { ipAddress: string; label: string }[];
  canEdit?: boolean;
  onAddSecurityBlock: (ipAddress: string, reason: string) => Promise<void>;
  onReleaseSecurityBlock: (block: SecurityBlock) => Promise<void>;
}

export const SecurityShieldView: React.FC<SecurityShieldViewProps> = ({
  securityBlocks,
  safeAutomatedOrigins = [],
  canEdit = false,
  onAddSecurityBlock,
  onReleaseSecurityBlock,
}) => {
  const [status, setStatus] = useState<SecurityStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [blockIpInput, setBlockIpInput] = useState('');
  const [blockReasonInput, setBlockReasonInput] = useState('');
  const [blocking, setBlocking] = useState(false);

  const [allowlistInput, setAllowlistInput] = useState('');
  const [savingAllowlist, setSavingAllowlist] = useState(false);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authorizedFetch('/api/security/status');
      const data = (await res.json()) as SecurityStatusResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Failed to load security status (${res.status})`);
      }
      setStatus(data);
      setAllowlistInput(data.allowedEmails.join(', '));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load security status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  const handleBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ip = blockIpInput.trim();
    const reason = blockReasonInput.trim() || 'Blocked suspected scammer IP';
    if (!ip) return;

    setBlocking(true);
    setError(null);
    setNotice(null);
    try {
      await onAddSecurityBlock(ip, reason);
      setBlockIpInput('');
      setBlockReasonInput('');
      setNotice(`Blocked IP ${ip} from accessing application APIs.`);
      await fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add IP block rule.');
    } finally {
      setBlocking(false);
    }
  };

  const handleToggleAllowlist = async (enable: boolean) => {
    setSavingAllowlist(true);
    setError(null);
    setNotice(null);
    try {
      const emails = allowlistInput
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await authorizedFetch('/api/security/allowlist', {
        method: 'POST',
        body: JSON.stringify({
          strictAllowlistEnabled: enable,
          allowedEmails: emails,
        }),
      });
      const data = (await res.json()) as {
        strictAllowlistEnabled: boolean;
        allowedEmails: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update analyst allowlist.');
      }
      setAllowlistInput(data.allowedEmails.join(', '));
      setNotice(
        data.strictAllowlistEnabled
          ? `Strict Analyst Allowlist enabled for ${data.allowedEmails.length} verified account(s).`
          : 'Strict Analyst Allowlist disabled (verified workspace isolation remains active).'
      );
      await fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update allowlist.');
    } finally {
      setSavingAllowlist(false);
    }
  };

  const handleRelease = async (block: SecurityBlock) => {
    setError(null);
    setNotice(null);
    try {
      await onReleaseSecurityBlock(block);
      setNotice(`Released IP rule for ${block.ipAddress}.`);
      await fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to release IP rule.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Security Posture Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Application Access & Anti-Blocking Defense Shield
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Protects the intelligence workspace against unauthorized access, automated request floods, and known scammer IPs.
            </p>
          </div>

          <button
            type="button"
            onClick={fetchStatus}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Telemetry
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            {error}
          </div>
        )}

        {notice && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
            {notice}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="w-3.5 h-3.5 text-emerald-700" />
              <span>Verified Token Gate</span>
            </div>
            <p className="text-sm font-semibold text-slate-900">Enforced on all APIs</p>
            <p className="text-xs text-slate-500">Unauthenticated requests rejected (401)</p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>Flood & DoS Throttle</span>
            </div>
            <p className="text-sm font-semibold text-slate-900">Active (15m Auto-Quarantine)</p>
            <p className="text-xs text-slate-500">Blocks automated burst scraping & floods</p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <ShieldBan className="w-3.5 h-3.5 text-red-700" />
              <span>Quarantined Attacker IPs</span>
            </div>
            <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
              {status?.blockedIps.length ?? 0}
            </p>
            <p className="text-xs text-slate-500">Rejected at ingress before routing</p>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-500">
              <UserCheck className="w-3.5 h-3.5 text-blue-700" />
              <span>Strict Analyst Allowlist</span>
            </div>
            <p className="text-sm font-semibold text-slate-900">
              {status?.strictAllowlistEnabled ? 'Locked to Allowlist' : 'Verified Workspace Mode'}
            </p>
            <p className="text-xs text-slate-500 font-mono truncate">
              Your IP: {status?.callerIp ?? '...'}
            </p>
          </div>
        </div>
      </div>

      {/* Analyst Allowlist & Manual IP Block Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Strict Analyst Allowlist */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Authorized Analyst Allowlist
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Restrict all server intelligence endpoints exclusively to listed verified Google accounts so unauthorized sign-ins are blocked immediately.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Approved Analyst Emails (comma or newline separated)
            </label>
            <textarea
              value={allowlistInput}
              readOnly={!canEdit}
              onChange={(e) => setAllowlistInput(e.target.value)}
              rows={3}
              placeholder="analyst@organization.org"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {canEdit ? (
              <>
                <button
                  type="button"
                  disabled={savingAllowlist}
                  onClick={() => handleToggleAllowlist(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {savingAllowlist && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Enforce Strict Allowlist
                </button>

                {status?.strictAllowlistEnabled && (
                  <button
                    type="button"
                    disabled={savingAllowlist}
                    onClick={() => handleToggleAllowlist(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Switch to Open Verified Mode
                  </button>
                )}
              </>
            ) : (
              <span className="text-xs font-medium text-slate-500">
                Read-Only · Original designer unlock required to modify allowlist
              </span>
            )}
          </div>
        </div>

        {/* Add Scammer IP to App Blocklist */}
        <form onSubmit={handleBlockSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Block Scammer IP from Accessing App
            </h3>
            <p className="text-xs text-slate-600 mt-1">
              Prevent known scammer infrastructure or probing IP addresses from reaching any API endpoint or consuming quotas.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Public IPv4 Address
              </label>
              <input
                type="text"
                required
                value={blockIpInput}
                onChange={(e) => setBlockIpInput(e.target.value)}
                placeholder="e.g. 185.220.101.4"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Block Reason
              </label>
              <input
                type="text"
                value={blockReasonInput}
                onChange={(e) => setBlockReasonInput(e.target.value)}
                placeholder="Confirmed scammer relay"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {canEdit ? (
            <button
              type="submit"
              disabled={blocking}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {blocking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldBan className="w-3.5 h-3.5" />}
              Block IP at Server Gate
            </button>
          ) : (
            <p className="text-xs font-medium text-slate-500">
              Read-Only · Original designer unlock required to add server IP blocks
            </p>
          )}

          {safeAutomatedOrigins.length > 0 && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1">
              <span className="font-semibold block">
                Do-Not-Block Safeguard Active ({safeAutomatedOrigins.length} Verified Legitimate Automated IP{safeAutomatedOrigins.length > 1 ? 's' : ''})
              </span>
              <p className="text-emerald-800 font-mono truncate">
                {safeAutomatedOrigins.map((o) => `${o.ipAddress} (${o.label})`).join(' · ')}
              </p>
            </div>
          )}
        </form>
      </div>

      {/* Persisted IP Blocklist + Live Server Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          <div className="px-5 py-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Persisted App Access Blocklist
            </h3>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {securityBlocks.filter((b) => b.status === 'Blocked').length} active
            </span>
          </div>

          {securityBlocks.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No manual or scammer-origin IP blocks saved yet.
            </div>
          ) : (
            securityBlocks.map((block) => (
              <div key={block.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-mono font-semibold text-slate-900">
                      {block.ipAddress}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span
                      className={`text-xs font-semibold ${
                        block.status === 'Blocked' ? 'text-red-700' : 'text-slate-500'
                      }`}
                    >
                      {block.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 truncate mt-0.5">
                    {block.source} · {block.reason}
                  </p>
                </div>

                {block.status === 'Blocked' && canEdit && (
                  <button
                    type="button"
                    onClick={() => handleRelease(block)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Release
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          <div className="px-5 py-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Live Access & Defense Audit Stream
            </h3>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {status?.recentEvents.length ?? 0} events
            </span>
          </div>

          {!status || status.recentEvents.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 mx-auto" />
              <p className="text-xs font-medium text-slate-800">
                No blocked probes or rate-limit violations recorded.
              </p>
              <p className="text-xs text-slate-500">
                Any unauthorized request, cross-origin probe, or flood attempt is logged here immediately.
              </p>
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-200">
              {status.recentEvents.map((ev) => (
                <div key={ev.id} className="px-5 py-3 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-red-700">
                      {ev.action}
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-slate-700">
                    <span className="font-mono text-slate-900">{ev.callerIp}</span> · {ev.endpoint}
                  </p>
                  <p className="text-slate-500">{ev.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
