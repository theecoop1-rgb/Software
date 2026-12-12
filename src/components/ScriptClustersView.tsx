import React, { useMemo, useState } from 'react';
import { GitCompare, Layers, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { ConversationCluster, MessageOrigin } from '../types';

interface ScriptClustersViewProps {
  clusters: ConversationCluster[];
  origins: MessageOrigin[];
}

function tokenize(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function computeTokenComparison(a: string, b: string) {
  const wordsA = tokenize(a);
  const wordsB = tokenize(b);
  const setB = new Set(wordsB.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const setA = new Set(wordsA.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')));

  let sharedCount = 0;
  const annotatedA = wordsA.map((word) => {
    const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    const shared = clean.length > 0 && setB.has(clean);
    if (shared) sharedCount++;
    return { word, shared };
  });

  const annotatedB = wordsB.map((word) => {
    const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
    const shared = clean.length > 0 && setA.has(clean);
    return { word, shared };
  });

  const total = Math.max(1, wordsA.length + wordsB.length);
  const similarity = Math.round(((sharedCount * 2) / total) * 100);

  return { annotatedA, annotatedB, similarity: Math.min(100, similarity) };
}

function renderTemplateWithSlots(template: string) {
  const parts = template.split(/(\[[A-Z0-9_]+\])/g);
  return parts.map((part, idx) => {
    if (/^\[[A-Z0-9_]+\]$/.test(part)) {
      return (
        <span
          key={idx}
          className="font-mono text-xs font-semibold text-amber-800 bg-amber-100/80 px-1 py-0.5 rounded mx-0.5"
        >
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export const ScriptClustersView: React.FC<ScriptClustersViewProps> = ({
  clusters,
  origins,
}) => {
  const [msgA, setMsgA] = useState(
    clusters[0]?.sampleMessages[0] ??
      'Hi David, sorry to bother you—is this Elena? I think my assistant saved the wrong number for our Hong Kong wine briefing.'
  );
  const [msgB, setMsgB] = useState(
    clusters[0]?.sampleMessages[1] ??
      'Hi Sarah, sorry to bother you—is this Marcus? I think my assistant saved the wrong number for our Zurich gold briefing.'
  );

  const originMap = useMemo(() => {
    const map = new Map<string, MessageOrigin>();
    origins.forEach((o) => map.set(o.id, o));
    return map;
  }, [origins]);

  const comparison = useMemo(() => computeTokenComparison(msgA, msgB), [msgA, msgB]);

  return (
    <div className="space-y-6">
      {/* Live Side-by-Side Repeated Conversation Diff Tool */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Repeated Script & Swapped-Token Comparator
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Highlight identical boilerplate scam scripts versus per-recipient swapped names, cities, or phishing links.
            </p>
          </div>
          <div className="flex items-center gap-2 text-sm font-mono tabular-nums">
            <GitCompare className="w-4 h-4 text-slate-500" />
            <span className="font-semibold text-slate-900">{comparison.similarity}% lexical match</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">
              Message Sample A
            </label>
            <textarea
              value={msgA}
              onChange={(e) => setMsgA(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 text-sm leading-relaxed">
              {comparison.annotatedA.map((tok, idx) => (
                <span
                  key={idx}
                  className={
                    tok.shared
                      ? 'text-slate-800'
                      : 'bg-amber-100 text-amber-900 font-medium px-1 rounded mx-0.5'
                  }
                >
                  {tok.word}{' '}
                </span>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-600">
              Message Sample B
            </label>
            <textarea
              value={msgB}
              onChange={(e) => setMsgB(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
            <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/60 text-sm leading-relaxed">
              {comparison.annotatedB.map((tok, idx) => (
                <span
                  key={idx}
                  className={
                    tok.shared
                      ? 'text-slate-800'
                      : 'bg-amber-100 text-amber-900 font-medium px-1 rounded mx-0.5'
                  }
                >
                  {tok.word}{' '}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Clustered Repeated Scripts List */}
      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
        <div className="px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-slate-600" />
            <h3 className="text-base font-semibold text-slate-900">
              Detected Repeated Conversation Clusters
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {clusters.length} active {clusters.length === 1 ? 'cluster' : 'clusters'}
          </span>
        </div>

        {clusters.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">No repeated conversation clusters tracked yet.</p>
            <p className="text-xs text-slate-500">
              Analyze a message batch or load the sample threat dataset to inspect repeated scam templates.
            </p>
          </div>
        ) : (
          clusters.map((cluster) => {
            const origin = originMap.get(cluster.originId);
            const isLegit = cluster.verdict === 'Legitimate';

            return (
              <div key={cluster.id} className="p-6 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <h4 className="text-base font-semibold text-slate-900">
                      {cluster.clusterName}
                    </h4>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>{cluster.scamCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span>Stage: {cluster.conversationStage}</span>
                      {origin && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-slate-700">
                            {origin.ipAddress} ({origin.locationName})
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-5 text-xs tabular-nums">
                    <div>
                      <span className="text-slate-500">Similarity: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {cluster.similarityScore}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Recipients: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {cluster.uniqueRecipients.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500">Matches: </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {cluster.matchCount.toLocaleString()}
                      </span>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1.5 font-semibold ${
                        isLegit ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {isLegit ? (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      ) : (
                        <ShieldAlert className="w-3.5 h-3.5" />
                      )}
                      {cluster.verdict}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-800 leading-relaxed">
                  {renderTemplateWithSlots(cluster.canonicalTemplate)}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-500">
                      Observed Variations Sent to Distinct Recipients
                    </span>
                    {cluster.sampleMessages.length >= 2 && (
                      <button
                        type="button"
                        onClick={() => {
                          setMsgA(cluster.sampleMessages[0]);
                          setMsgB(cluster.sampleMessages[1]);
                        }}
                        className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                      >
                        Load into Comparator
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {cluster.sampleMessages.map((msg, i) => (
                      <div
                        key={i}
                        className="p-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 leading-relaxed"
                      >
                        {msg}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
