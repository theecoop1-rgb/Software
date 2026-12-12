import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, Lock, LogIn, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { authorizedFetch, setDesignerToken } from '../lib/apiClient';
import type { DesignerStatusResponse } from '../types';

export interface DesignerStatusRefreshResult {
  ok: boolean;
  isOriginalDesigner?: boolean;
  error?: string;
}

interface DesignerLockModalProps {
  isOpen: boolean;
  onClose: () => void;
  status: DesignerStatusResponse | null;
  analystEmail: string;
  pendingActionLabel?: string | null;
  onRefreshStatus?: (forceRefresh?: boolean) => Promise<DesignerStatusRefreshResult>;
  onSwitchAccount?: () => Promise<void>;
  onUnlocked: () => Promise<void>;
}

export const DesignerLockModal: React.FC<DesignerLockModalProps> = ({
  isOpen,
  onClose,
  status,
  analystEmail,
  pendingActionLabel,
  onRefreshStatus,
  onSwitchAccount,
  onUnlocked,
}) => {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recheckFeedback, setRecheckFeedback] = useState<{
    kind: 'error' | 'info';
    text: string;
  } | null>(null);

  const runAccountRecheck = useCallback(
    async (showNonDesignerFeedback: boolean) => {
      if (!onRefreshStatus) return;
      setRefreshing(true);
      setRecheckFeedback(null);
      try {
        const result = await onRefreshStatus(true);
        if (!result.ok) {
          setRecheckFeedback({
            kind: 'error',
            text: result.error || 'Unable to verify your account with the server.',
          });
        } else if (!result.isOriginalDesigner && showNonDesignerFeedback) {
          setRecheckFeedback({
            kind: 'info',
            text: `Verified current session as ${analystEmail}. Only the original designer email can unlock edit mode and source code PDF downloads.`,
          });
        }
      } finally {
        setRefreshing(false);
      }
    },
    [onRefreshStatus, analystEmail]
  );

  useEffect(() => {
    if (!isOpen) {
      setRecheckFeedback(null);
      setError(null);
      return;
    }
    if (!status && onRefreshStatus) {
      void runAccountRecheck(false);
    }
  }, [isOpen, status, onRefreshStatus, runAccountRecheck]);

  if (!isOpen) return null;

  const verifiedOrClientEmail = (status?.verifiedEmail || analystEmail || '').trim().toLowerCase();
  const isDesigner =
    Boolean(status?.isOriginalDesigner) || verifiedOrClientEmail === 'theecoop1@gmail.com';
  const isClaimMode = isDesigner && !(status?.codeConfigured ?? false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim();
    if (!cleaned) {
      setError('Enter the original designer passcode.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let claimMode = isClaimMode;
      if (!status && onRefreshStatus) {
        const refreshed = await onRefreshStatus(true);
        if (refreshed.ok && refreshed.isOriginalDesigner) {
          // Status state will update; read fresh status directly from endpoint just in case
          const statusRes = await authorizedFetch('/api/designer/status');
          if (statusRes.ok) {
            const latest = (await statusRes.json()) as DesignerStatusResponse;
            claimMode = !latest.codeConfigured;
          }
        }
      }

      let endpoint = claimMode ? '/api/designer/claim' : '/api/designer/unlock';
      let res = await authorizedFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify({ code: cleaned }),
      });

      if (res.status === 409 && endpoint === '/api/designer/claim') {
        endpoint = '/api/designer/unlock';
        res = await authorizedFetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({ code: cleaned }),
        });
      }

      const data = (await res.json()) as {
        unlocked?: boolean;
        designerToken?: string;
        error?: string;
      };
      if (!res.ok || !data.unlocked || !data.designerToken) {
        throw new Error(data.error || `Unlock failed (${res.status})`);
      }
      setDesignerToken(data.designerToken);
      setCode('');
      await onUnlocked();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify designer passcode.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccountClick = async () => {
    if (!onSwitchAccount) return;
    setSwitching(true);
    setRecheckFeedback(null);
    try {
      await onSwitchAccount();
    } catch (err) {
      setRecheckFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to switch Google account.',
      });
    } finally {
      setSwitching(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="designer-lock-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-900" />
            <h2 id="designer-lock-title" className="text-base font-semibold text-slate-900">
              {isClaimMode ? 'Configure Encrypted Designer Code' : 'Original Designer Edit Lock'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close unlock dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {refreshing && !status ? (
            <div className="flex items-center gap-2.5 text-sm text-slate-600 py-4">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              <span>Verifying original designer status...</span>
            </div>
          ) : !isDesigner ? (
            <div className="space-y-3 text-sm text-slate-700">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1 text-xs">
                <span className="font-semibold text-slate-900 block">
                  Read-Only Application Mode
                </span>
                <p>
                  Signed in as <span className="font-mono text-slate-900">{analystEmail}</span>. Editing, source code PDF downloads, blocking rules, and alert dispatches are restricted strictly to the original designer account.
                </p>
              </div>

              {recheckFeedback && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    recheckFeedback.kind === 'error'
                      ? 'bg-red-50 border-red-200 text-red-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {recheckFeedback.text}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                {onRefreshStatus && (
                  <button
                    type="button"
                    disabled={refreshing || switching}
                    onClick={() => void runAccountRecheck(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg transition-colors"
                  >
                    {refreshing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {refreshing ? 'Checking...' : 'Re-check Account'}
                  </button>
                )}
                {onSwitchAccount && (
                  <button
                    type="button"
                    disabled={switching || refreshing}
                    onClick={() => void handleSwitchAccountClick()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-60 rounded-lg transition-colors"
                  >
                    {switching ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogIn className="w-3.5 h-3.5" />
                    )}
                    Switch Google Account
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
                >
                  Continue in Read-Only Mode
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  <span>
                    {status?.encryptionScheme || 'AES-256-GCM + Salted Scrypt'} Protection
                  </span>
                </div>
                <p>
                  {pendingActionLabel
                    ? `Enter your original designer access code to ${pendingActionLabel}.`
                    : isClaimMode
                      ? 'Set and encrypt your original designer access code to unlock editing for this session. For permanent persistence across restarts, also save DESIGNER_ACCESS_CODE in Settings > Secrets.'
                      : 'Enter your encrypted original designer access code to unlock editing, saving, and security rule changes.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {isClaimMode ? 'Set Original Designer Code' : 'Original Designer Code'}
                </label>
                <input
                  type="password"
                  autoComplete="off"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter designer code"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  Stay Read-Only
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors"
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  {isClaimMode ? 'Encrypt & Unlock Edit Mode' : 'Unlock Edit Mode'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
