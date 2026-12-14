import { useState, useEffect } from 'react';
import { Maximize, Minimize } from 'lucide-react';

interface WebkitDocument extends Document {
  webkitFullscreenEnabled?: boolean;
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface MobileFullscreenButtonProps {
  variant?: 'app' | 'login';
}

export default function MobileFullscreenButton({ variant = 'app' }: MobileFullscreenButtonProps) {
  const [isSupported, setIsSupported] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const doc = document as WebkitDocument;
    const supported = Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
    setIsSupported(supported);

    if (!supported) return;

    const syncFullscreenState = () => {
      const active = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(active);
    };

    syncFullscreenState();
    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState);

    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState);
    };
  }, []);

  if (!isSupported) {
    return null;
  }

  const handleToggleFullscreen = async () => {
    const doc = document as WebkitDocument;
    const rootEl = document.documentElement as WebkitElement;

    try {
      const active = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      if (active) {
        if (typeof doc.exitFullscreen === 'function') {
          await doc.exitFullscreen();
        } else if (typeof doc.webkitExitFullscreen === 'function') {
          await doc.webkitExitFullscreen();
        }
      } else {
        if (typeof rootEl.requestFullscreen === 'function') {
          await rootEl.requestFullscreen();
        } else if (typeof rootEl.webkitRequestFullscreen === 'function') {
          await rootEl.webkitRequestFullscreen();
        }
      }
    } catch {
      // Browser dapat menolak requestFullscreen tanpa izin interaksi atau kebijakan iframe
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggleFullscreen}
      aria-label={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
      title={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
      className={`mobile-fullscreen-btn ${
        variant === 'login' ? 'mobile-fullscreen-btn--login' : 'mobile-fullscreen-btn--app'
      }`}
    >
      {isFullscreen ? (
        <Minimize className="h-5 w-5 text-white" />
      ) : (
        <Maximize className="h-5 w-5 text-white" />
      )}
    </button>
  );
}
