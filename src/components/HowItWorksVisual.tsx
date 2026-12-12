import React, { useRef, useState } from 'react';
import { Download, FileDown, Film, Image as ImageIcon, Loader2, Play, Volume2 } from 'lucide-react';

const OVERVIEW_IMAGE_SRC = '/src/assets/images/sentineltrace_app_overview_1797000376973.jpg';
const DEMO_VIDEO_SRC = '/sentineltrace-demo.mp4';
const DEMO_TRACK_SRC = '/sentineltrace-demo.vtt';

const WORKFLOW_STEPS = [
  {
    step: '1. Pinpoint Origin IP',
    detail: 'Trace mass campaigns back to the single sender server and geographic location.',
    timestampSec: 0,
    timeLabel: '0:00',
  },
  {
    step: '2. Bot vs. Safe Filter',
    detail: 'Block bot scams and live attackers while leaving legitimate automation unblocked.',
    timestampSec: 5.5,
    timeLabel: '0:06',
  },
  {
    step: '3. Protect Recipients',
    detail: 'Dispatch Do-Not-Reply alerts explaining why targets must not answer.',
    timestampSec: 10.1,
    timeLabel: '0:10',
  },
  {
    step: '4. Encrypted & Free',
    detail: 'Read-only designer lock with AES-256-GCM and free installation on any device.',
    timestampSec: 15.7,
    timeLabel: '0:16',
  },
];

interface HowItWorksVisualProps {
  compact?: boolean;
  onDownloadCodePdf?: () => void;
  downloadingPdf?: boolean;
}

export const HowItWorksVisual: React.FC<HowItWorksVisualProps> = ({
  compact = false,
  onDownloadCodePdf,
  downloadingPdf = false,
}) => {
  const [mediaMode, setMediaMode] = useState<'video' | 'image'>('video');
  const [showTranscript, setShowTranscript] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const handleJumpToStep = (timestampSec: number) => {
    setMediaMode('video');
    requestAnimationFrame(() => {
      const el = videoRef.current;
      if (!el) return;
      el.currentTime = timestampSec;
      void el.play().catch(() => {
        // Autoplay may be blocked by browser policy; user can click play
      });
    });
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-3xl">
            <h2 className="font-display text-base font-semibold text-slate-900">
              How SentinelTrace Protects People from Mass-Message Scams
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              SentinelTrace tracks high-volume messages sent to hundreds of people from a single IP origin, clusters repeated fraud scripts, pinpoints the sender&apos;s location, separates automated scam bots and live attackers from legitimate automated systems (which are never blocked), locks out scammers, and sends Do-Not-Reply warnings explaining why recipients must not respond.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setMediaMode('video')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  mediaMode === 'video'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Video (Audio)
              </button>
              <button
                type="button"
                onClick={() => setMediaMode('image')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  mediaMode === 'image'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Diagram
              </button>
            </div>

            {mediaMode === 'video' ? (
              <a
                href={DEMO_VIDEO_SRC}
                download="sentineltrace-walkthrough.mp4"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download Video
              </a>
            ) : (
              <a
                href={OVERVIEW_IMAGE_SRC}
                download="sentineltrace-overview.jpg"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download Graphic
              </a>
            )}

            {onDownloadCodePdf && (
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={onDownloadCodePdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                ) : (
                  <FileDown className="w-3.5 h-3.5 text-blue-700" />
                )}
                Download Code PDF
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 pt-3 border-t border-slate-200 gap-3">
          {WORKFLOW_STEPS.map((item) => (
            <button
              key={item.step}
              type="button"
              onClick={() => handleJumpToStep(item.timestampSec)}
              className="text-left p-2.5 -m-1 rounded-lg hover:bg-slate-50 transition-colors space-y-1 group"
            >
              <span className="text-xs font-semibold text-slate-900 flex items-center justify-between gap-2">
                <span>{item.step}</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-blue-700 opacity-80 group-hover:opacity-100">
                  <Play className="w-2.5 h-2.5" />
                  {item.timeLabel}
                </span>
              </span>
              <p className="text-xs text-slate-500 leading-relaxed">{item.detail}</p>
            </button>
          ))}
        </div>
      </div>

      <div className={compact ? 'bg-slate-50/70 p-3 sm:p-4 space-y-3' : 'bg-slate-50/70 p-4 sm:p-6 space-y-3'}>
        {mediaMode === 'video' ? (
          <>
            <div className="aspect-video w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
              <video
                ref={videoRef}
                src={DEMO_VIDEO_SRC}
                poster={OVERVIEW_IMAGE_SRC}
                controls
                playsInline
                preload="metadata"
                className="w-full h-full object-contain"
              >
                <track
                  kind="descriptions"
                  src={DEMO_TRACK_SRC}
                  srcLang="en"
                  label="Audio Description Captions"
                  default
                />
                Your browser does not support embedded MP4 playback.
              </video>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <Volume2 className="w-3.5 h-3.5 text-blue-700" />
                Includes spoken audio description narration &amp; synced captions
              </span>
              <button
                type="button"
                onClick={() => setShowTranscript((prev) => !prev)}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                {showTranscript ? 'Hide Spoken Transcript' : 'Read Spoken Transcript'}
              </button>
            </div>

            {showTranscript && (
              <div className="rounded-lg bg-white border border-slate-200 p-3.5 space-y-1.5 text-xs text-slate-700">
                <p><strong>0:00 —</strong> SentinelTrace traces mass scam messages back to one sender IP location.</p>
                <p><strong>0:06 —</strong> It blocks scam bots and phishing, while leaving legitimate automation unblocked.</p>
                <p><strong>0:10 —</strong> Targeted recipients receive clear Do-Not-Reply alerts explaining why not to answer.</p>
                <p><strong>0:16 —</strong> Encrypted edit locks protect data, and anyone can install the app free.</p>
                <p><strong>0:21 —</strong> SentinelTrace: pinpoint origins, stop fraud, and protect every recipient automatically.</p>
              </div>
            )}
          </>
        ) : (
          <div className="aspect-video w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
            <img
              src={OVERVIEW_IMAGE_SRC}
              alt="Diagram showing SentinelTrace tracing mass messages from a single IP origin, separating bot and phishing scams from legitimate automation, and sending protective alerts to recipients"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
        )}
      </div>
    </section>
  );
};
