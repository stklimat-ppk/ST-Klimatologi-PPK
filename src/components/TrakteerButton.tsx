import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

// Versi React dari kode embed resmi Trakteer (trbtn-overlay):
// tombol "Dukung Saya di Trakteer" yang membuka jendela modal Trakteer di atas halaman.
const TRAKTEER_MODAL_URL = 'https://trakteer.id/v1/arifin_s.p/tip/embed/modal';
const TRAKTEER_ICON = 'https://edge-cdn.trakteer.id/images/embed/trbtn-icon.png?v=14-05-2025';

export default function TrakteerButton() {
  const [created, setCreated] = useState(false);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Modal Trakteer memberi tahu halaman saat ditutup
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      if (e.data?.type === 'embed.modalClosed') {
        setTimeout(() => setVisible(false), 200);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const handleClick = () => {
    if (!created) {
      setCreated(true);
      setLoading(true);
    } else {
      iframeRef.current?.contentWindow?.postMessage({ type: 'embed.openModal' }, '*');
    }
    setVisible(true);
  };

  const handleLoad = () => {
    setLoading(false);
    iframeRef.current?.contentWindow?.postMessage({ type: 'embed.openModal' }, '*');
  };

  const src = `${TRAKTEER_MODAL_URL}?embedId=0&ref=${encodeURIComponent(window.location.href)}`;

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title="Dukung saya di trakteer.id"
        className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#be1e2d] px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:opacity-85 active:scale-95"
      >
        <img src={TRAKTEER_ICON} alt="Traktiran" className="h-4 w-auto" />
        <span>{loading ? 'Memuat...' : 'Dukung Saya di Trakteer'}</span>
      </button>

      {created &&
        createPortal(
          <div
            style={{
              display: visible ? 'block' : 'none',
              position: 'fixed',
              inset: 0,
              zIndex: 9999999,
            }}
          >
            <iframe
              ref={iframeRef}
              src={src}
              title="Trakteer"
              onLoad={handleLoad}
              style={{ width: '100%', height: '100%', border: 0 }}
            />
          </div>,
          document.body
        )}
    </>
  );
}
