import { useEffect, useRef, useState, type FormEvent } from 'react';
import jsQR from 'jsqr';
import { useRouter } from '../../context/RouterContext';
import { Button } from './Button';
import { Icon } from './Icon';

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
}

export function extractBoxIdFromQr(rawText: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const hashMatch = /#box\/([a-zA-Z0-9_-]+)/i.exec(trimmed);
  if (hashMatch) return hashMatch[1];

  const pathMatch = /\/box\/([a-zA-Z0-9_-]+)/i.exec(trimmed);
  if (pathMatch) return pathMatch[1];

  if (/^[a-zA-Z0-9_-]{2,64}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function QrScannerModal({ open, onClose }: QrScannerModalProps) {
  const { go } = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const [manualCode, setManualCode] = useState('');
  const [cameraError, setCameraError] = useState('');

  useEffect(() => {
    if (!open) return undefined;

    let cancelled = false;
    setCameraError('');

    const stopCamera = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const scanFrame = () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: 'dontInvert',
          });
          if (decoded?.data) {
            const boxId = extractBoxIdFromQr(decoded.data);
            if (boxId) {
              stopCamera();
              onClose();
              go('box', boxId);
              return;
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(scanFrame);
    };

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Камера недоступна в этом браузере. Введите код станции вручную ниже.');
      return stopCamera;
    }

    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(stream => {
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        rafRef.current = requestAnimationFrame(scanFrame);
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('Нет доступа к камере. Введите код станции вручную ниже.');
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, go, onClose]);

  if (!open) return null;

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const boxId = extractBoxIdFromQr(manualCode);
    if (!boxId) {
      setCameraError('Укажите корректный код станции (например, station_01).');
      return;
    }
    onClose();
    go('box', boxId);
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-title"
      data-testid="qr-scanner-modal"
    >
      <div className="modal-panel qr-scanner-panel">
        <button
          type="button"
          className="close"
          aria-label="Закрыть сканер"
          onClick={onClose}
        >
          <Icon name="x" size="small" />
        </button>

        <h2 id="qr-scanner-title">Сканировать QR эко-бокса</h2>
        <p className="caption muted">
          Наведите камеру на QR-код на корпусе станции SaveFood или введите код вручную.
        </p>

        <div className="qr-scanner-viewport">
          <video ref={videoRef} playsInline muted className="qr-scanner-video" />
          <canvas ref={canvasRef} className="hidden" />
          <div className="qr-scanner-frame" aria-hidden="true" />
        </div>

        {cameraError && (
          <p className="error-message" role="alert">
            {cameraError}
          </p>
        )}

        <form className="row gap8" onSubmit={handleManualSubmit}>
          <input
            className="input fill"
            name="station_code"
            aria-label="Код станции"
            placeholder="Код станции (например, station_01)"
            value={manualCode}
            onChange={e => setManualCode(e.target.value)}
            data-testid="qr-manual-input"
          />
          <Button type="submit" variant="primary" data-testid="qr-manual-submit">
            Открыть
          </Button>
        </form>
      </div>
    </div>
  );
}
