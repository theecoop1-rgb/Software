import React, { useState } from 'react';
import { Crosshair, Globe, Loader2, MapPin, Network, Plus, ShieldAlert } from 'lucide-react';
import { authorizedFetch } from '../lib/apiClient';
import type { IpLookupResponse, MessageOrigin } from '../types';
import { WorldPinpointMap } from './WorldPinpointMap';

interface IpPinpointPanelProps {
  origins: MessageOrigin[];
  selectedOriginId: string | null;
  onSelectOrigin: (id: string) => void;
  onCreateOriginFromIp?: (lookup: IpLookupResponse) => Promise<void>;
  isAuthenticated: boolean;
  canEdit?: boolean;
}

const SAMPLE_HEADER = `Received: from relay-out-44.globacom-sip.net ([197.210.70.44])
  by mx-inbound.protection.local with ESMTPS id 94A2F81
Received: from internal-dialer (10.24.8.12) by relay-out-44.globacom-sip.net
X-Originating-IP: [197.210.70.44]`;

export const IpPinpointPanel: React.FC<IpPinpointPanelProps> = ({
  origins,
  selectedOriginId,
  onSelectOrigin,
  onCreateOriginFromIp,
  isAuthenticated,
  canEdit = false,
}) => {
  const [input, setInput] = useState('185.220.101.4');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<IpLookupResponse | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const runTrace = async (overrideInput?: string, targetIp?: string) => {
    const queryText = (overrideInput ?? input).trim();
    if (!queryText) {
      setError('Enter an IPv4 address or paste raw message headers to trace.');
      return;
    }
    setLoading(true);
    setError(null);
    setSaveNotice(null);
    try {
      const res = await authorizedFetch('/api/ip-lookup', {
        method: 'POST',
        body: JSON.stringify({ ipOrHeader: queryText, targetIp }),
      });
      const data = (await res.json()) as IpLookupResponse & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Trace failed with HTTP ${res.status}`);
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to trace IP address.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOrigin = async () => {
    if (!result || !onCreateOriginFromIp) return;
    setSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      await onCreateOriginFromIp(result);
      setSaveNotice(`Added ${result.ipAddress} (${result.locationName}) to tracked origins.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save origin.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              IP Address Pinpoint & Header Hop Tracer
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Enter a suspected sender IP address or paste raw email/SIP headers to extract external hops and pinpoint the scammer’s network location.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setInput('185.220.101.4');
                runTrace('185.220.101.4');
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Sample Smishing Relay
            </button>
            <button
              type="button"
              onClick={() => {
                setInput('54.236.112.19');
                runTrace('54.236.112.19');
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Sample Cloud Proxy
            </button>
            <button
              type="button"
              onClick={() => {
                setInput('167.89.115.1');
                runTrace('167.89.115.1');
              }}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
            >
              Sample Safe Auto Relay
            </button>
            <button
              type="button"
              onClick={() => {
                setInput(SAMPLE_HEADER);
                runTrace(SAMPLE_HEADER);
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Sample Raw Header
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            rows={3}
            placeholder="Paste an IPv4 address (e.g. 197.210.70.44) or full Received / X-Originating-IP message headers..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Private LAN hops (10.x, 192.168.x, 127.x) are automatically filtered to isolate the public egress IP.
            </p>
            <button
              type="button"
              disabled={loading}
              onClick={() => runTrace()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crosshair className="w-4 h-4" />}
              {loading ? 'Tracing IP...' : 'Trace IP & Pinpoint'}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            {error}
          </div>
        )}

        {saveNotice && (
          <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
            {saveNotice}
          </div>
        )}

        {result && (
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xl font-semibold text-slate-900 tabular-nums">
                    {result.ipAddress}
                  </span>
                  <span className="text-sm text-slate-500">·</span>
                  <span className="text-sm font-medium text-slate-800">{result.locationName}</span>
                </div>
                <p className="text-xs text-slate-500">
                  {result.asn} · {result.isp} · Timezone {result.timezone}
                </p>
              </div>

              {isAuthenticated && onCreateOriginFromIp && (
                canEdit ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSaveOrigin}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    Track Origin in Workspace
                  </button>
                ) : (
                  <span className="text-xs font-medium text-slate-500">
                    Read-Only · Designer unlock required to save origins
                  </span>
                )
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Assigned IP & Coordinates</span>
                </div>
                <p className="mt-1.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                  {result.ipAddress} · {result.latitude.toFixed(4)}, {result.longitude.toFixed(4)}
                </p>
              </div>

              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Globe className="w-3.5 h-3.5" />
                  <span>Region & Network Carrier</span>
                </div>
                <p className="mt-1.5 text-sm font-semibold text-slate-900 truncate">
                  {result.city}, {result.country} · {result.asn}
                </p>
              </div>

              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>Live vs. Bot / Safe Automation</span>
                </div>
                <p
                  className={`mt-1.5 text-sm font-semibold ${
                    result.actorMode === 'Automated Bot'
                      ? 'text-red-700'
                      : result.actorMode === 'Legitimate Automated System'
                        ? 'text-emerald-700'
                        : 'text-slate-900'
                  }`}
                >
                  {result.actorMode} ({result.connectionType})
                </p>
              </div>
            </div>

            {result.actorMode === 'Legitimate Automated System' && !result.shouldBlock && (
              <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-900 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <Network className="w-3.5 h-3.5 text-emerald-700" />
                  <span>Do Not Block — Verified Legitimate Automated Notification Provider</span>
                </div>
                <p>
                  Reverse DNS ({result.ptrHostname ?? 'verified relay'}) resolves to an authorized transactional messaging infrastructure. Automated repetition from this relay should not be blocked unless malicious message content is confirmed.
                </p>
              </div>
            )}

            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 space-y-1">
              <div>
                <span className="font-semibold text-slate-800">IP Assignment & Detection Method: </span>
                <span>{result.ipAssignmentMethod} · {result.isp}</span>
              </div>
              {result.ptrHostname && (
                <div>
                  <span className="font-semibold text-slate-800">Reverse DNS (PTR): </span>
                  <span className="font-mono text-slate-900">{result.ptrHostname}</span>
                </div>
              )}
            </div>

            {result.extractedIps.length > 1 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span>Extracted Public Hops:</span>
                {result.extractedIps.map((hopIp) => (
                  <button
                    key={hopIp}
                    type="button"
                    onClick={() => runTrace(input, hopIp)}
                    className={`px-2.5 py-1 font-mono rounded border transition-colors ${
                      hopIp === result.ipAddress
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {hopIp}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <WorldPinpointMap
        origins={origins}
        selectedOriginId={selectedOriginId}
        onSelectOrigin={onSelectOrigin}
        tracedPoint={
          result
            ? {
                ipAddress: result.ipAddress,
                locationName: result.locationName,
                latitude: result.latitude,
                longitude: result.longitude,
                asn: result.asn,
                isp: result.isp,
              }
            : null
        }
      />
    </div>
  );
};
