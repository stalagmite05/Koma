import { useState } from 'react';
import { Download, ExternalLink, Monitor, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../utils/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install Koma as a standalone desktop app"
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D4D4D8] bg-[#18181B] hover:bg-[#27272A] border border-white/[0.12] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden md:inline">Install App</span>
      </button>
    );
  }

  const standaloneUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        title="Install Koma as a standalone app"
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D4D4D8] bg-[#18181B] hover:bg-[#27272A] border border-white/[0.12] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden md:inline">Install App</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Koma as a standalone app"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md bg-[#141417] border border-white/[0.12] rounded-lg p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Monitor className="w-4 h-4 text-[#E11D48]" aria-hidden="true" />
                <h3 className="font-display text-base font-semibold text-white">
                  Install Koma as Its Own App
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install instructions"
                className="p-1 text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <p className="text-sm text-[#A1A1AA] leading-relaxed">
                1. Tap the <strong className="text-white">Share</strong> button in Safari.
                <br />
                2. Scroll down and tap <strong className="text-white">Add to Home Screen</strong>.
              </p>
            ) : (
              <div className="space-y-3 text-sm text-[#A1A1AA] leading-relaxed">
                {isInIframe && (
                  <p className="rounded-md bg-[#1C1C21] border border-white/[0.08] p-3 text-xs text-[#E4E4E7]">
                    Browsers only enable desktop app installation when Koma is open in its own tab rather than inside an embedded preview frame.
                  </p>
                )}
                <ol className="list-decimal list-inside space-y-1.5">
                  {isInIframe && (
                    <li>
                      Click <strong className="text-white">Open in Own Tab</strong> below.
                    </li>
                  )}
                  <li>
                    In Chrome or Edge, click <strong className="text-white">Install App</strong> in Koma&apos;s top bar, or click the <strong className="text-white">Install</strong> icon on the right side of the address bar.
                  </li>
                  <li>
                    Or open the browser menu (<strong className="text-white">⋮</strong>) → <strong className="text-white">Cast, save, and share</strong> → <strong className="text-white">Install page as app</strong>.
                  </li>
                </ol>
                <p className="text-xs text-[#71717A]">
                  Once installed, Koma launches in its own desktop window with a taskbar icon and works offline with your local library.
                </p>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              {!isIOS && isInIframe && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowGuide(false)}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] rounded-md transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open in Own Tab</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className={`${
                  !isIOS && isInIframe
                    ? 'px-4 bg-[#27272A] hover:bg-[#3F3F46] text-[#E4E4E7]'
                    : 'w-full bg-[#E11D48] hover:bg-[#BE123C] text-white'
                } py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors`}
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 inline-flex items-center gap-2 rounded-md bg-[#1C1C21] border border-amber-500/40 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
      <span>Offline mode — library available locally</span>
    </div>
  );
}
