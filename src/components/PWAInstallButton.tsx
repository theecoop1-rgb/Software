import React, { useState } from 'react';
import { Check, Copy, Download, Monitor, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'toolbar' | 'landing';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'toolbar' }) => {
  const { isInstallable, isInstalled, isIOS, isEmbedded, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        return;
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  const buttonClasses =
    variant === 'landing'
      ? 'inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap'
      : 'inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap';

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClasses}>
        <Download className="w-3.5 h-3.5 text-blue-700" />
        <span>Download Free App</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div className="w-full max-w-md rounded-xl bg-white border border-slate-200 p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-emerald-700 block">
                  Free Download · Zero Subscription
                </span>
                <h3 id="pwa-install-title" className="font-display text-lg font-bold text-slate-900">
                  Install SentinelTrace on Your Device
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-sm text-slate-600 leading-relaxed">
              SentinelTrace is completely free to install directly to your desktop, phone, or tablet as a standalone app—no app store fees or paid license required.
            </p>

            {isIOS ? (
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2 text-sm text-slate-700">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <Smartphone className="w-4 h-4 text-blue-700" />
                  <span>iPhone &amp; iPad (Safari)</span>
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600">
                  <li>
                    Tap the <strong className="text-slate-900">Share</strong> button in your Safari toolbar.
                  </li>
                  <li>
                    Scroll down and tap <strong className="text-slate-900">Add to Home Screen</strong>.
                  </li>
                  <li>
                    Tap <strong className="text-slate-900">Add</strong> to install SentinelTrace for free.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-4 space-y-2 text-sm text-slate-700">
                  <div className="flex items-center gap-2 font-semibold text-slate-900">
                    <Monitor className="w-4 h-4 text-blue-700" />
                    <span>Desktop &amp; Android Installation</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600">
                    <li>
                      In <strong className="text-slate-900">Chrome or Edge</strong>, click the{' '}
                      <strong className="text-slate-900">Install App</strong> icon in the right side of the address bar (or browser menu → <em>Install SentinelTrace</em>).
                    </li>
                    <li>
                      On <strong className="text-slate-900">macOS Safari</strong>, choose{' '}
                      <strong className="text-slate-900">File → Add to Dock</strong>.
                    </li>
                    <li>
                      On <strong className="text-slate-900">Android</strong>, open the browser menu and tap{' '}
                      <strong className="text-slate-900">Install app</strong> or <strong className="text-slate-900">Add to Home screen</strong>.
                    </li>
                  </ol>
                </div>

                {isEmbedded && (
                  <div className="rounded-lg bg-blue-50 border border-blue-200 p-3.5 space-y-2">
                    <p className="text-xs text-blue-900 leading-relaxed">
                      You are viewing the app inside an embedded window. Copy the direct app link and open it in a standalone browser tab to trigger one-click native installation.
                    </p>
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-blue-300 hover:bg-blue-100 rounded-md transition-colors"
                    >
                      {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedUrl ? 'App URL Copied' : 'Copy App Link'}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
