import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import jsQR from 'jsqr';
import { useRouter } from '../../context/RouterContext';
import { Button } from './Button';
import { Icon } from './Icon';

export interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
}

type LiveCameraState = 'loading' | 'ready' | 'unavailable';

const MAX_QR_PHOTO_BYTES = 20 * 1024 * 1024;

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

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImageSource(file: File): Promise<DecodedSource> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      } catch {
        // Fallback to HTMLImageElement for older WebView builds.
      }
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
      el.src = objectUrl;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function tryDecodeOnCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxSide: number,
): string | null {
  if (srcWidth <= 0 || srcHeight <= 0) return null;
  const scale = Math.min(1, maxSide / Math.max(srcWidth, srcHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(srcWidth * scale));
  canvas.height = Math.max(1, Math.round(srcHeight * scale));
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
      inversionAttempts: 'attemptBoth',
    });
    return decoded?.data ?? null;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function decodeQrFromImageFile(file: File): Promise<string | null> {
  const decoded = await decodeImageSource(file);
  try {
    const firstPass = tryDecodeOnCanvas(decoded.source, decoded.width, decoded.height, 1200);
    if (firstPass) return firstPass;
    if (Math.max(decoded.width, decoded.height) > 800) {
      return tryDecodeOnCanvas(decoded.source, decoded.width, decoded.height, 800);
    }
    return null;
  } finally {
    decoded.cleanup();
  }
}

export function QrScannerModal({ open, onClose }: QrScannerModalProps) {
  const { go } = useRouter();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const [manualCode, setManualCode] = useState('');
  const [liveCameraState, setLiveCameraState] = useState<LiveCameraState>('loading');
  const [scanError, setScanError] = useState('');
  const [decodingPhoto, setDecodingPhoto] = useState(false);

  const stopCamera = useCallback(() => {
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
  }, []);

  useEffect(() => {
    if (!open) return undefined;

    let cancelled = false;
    setLiveCameraState('loading');
    setScanError('');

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
            inversionAttempts: 'attemptBoth',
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
      setLiveCameraState('unavailable');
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
        setLiveCameraState('ready');
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
        rafRef.current = requestAnimationFrame(scanFrame);
      })
      .catch(() => {
        if (!cancelled) {
          setLiveCameraState('unavailable');
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, go, onClose, stopCamera]);

  if (!open) return null;

  const handlePhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size <= 0 || file.size > MAX_QR_PHOTO_BYTES) {
      setScanError('Выберите изображение размером до 20 МБ.');
      return;
    }

    setDecodingPhoto(true);
    setScanError('');
    try {
      const rawQr = await decodeQrFromImageFile(file);
      const boxId = rawQr ? extractBoxIdFromQr(rawQr) : null;
      if (boxId) {
        stopCamera();
        onClose();
        go('box', boxId);
        return;
      }
      setScanError(
        'QR-код станции на фото не найден. Сделайте фото ближе или введите код вручную (например, station_01).',
      );
    } catch {
      setScanError(
        'Не удалось обработать фото. Попробуйте ещё раз или введите код станции вручную (например, station_01).',
      );
    } finally {
      setDecodingPhoto(false);
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const boxId = extractBoxIdFromQr(manualCode);
    if (!boxId) {
      setScanError('Укажите корректный код станции (например, station_01).');
      return;
    }
    stopCamera();
    onClose();
    go('box', boxId);
  };

  const isCameraUnavailable = liveCameraState === 'unavailable';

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
          Наведите камеру на QR-код на корпусе станции SaveFood или сфотографируйте его.
        </p>

        {!isCameraUnavailable ? (
          <div className="qr-scanner-viewport" data-testid="qr-scanner-viewport">
            <video ref={videoRef} playsInline muted className="qr-scanner-video" />
            <canvas ref={canvasRef} className="hidden" />
            <div className="qr-scanner-frame" aria-hidden="true" />
          </div>
        ) : (
          <p className="caption muted" data-testid="qr-camera-fallback-hint">
            Живой видеопоток недоступен в этом режиме — сфотографируйте QR-код на корпусе станции или введите код вручную.
          </p>
        )}

        {scanError && (
          <p className="error-message" role="alert">
            {scanError}
          </p>
        )}

        <label
          className={`button ${isCameraUnavailable ? 'primary' : 'secondary'} qr-photo-capture`}
          data-testid="qr-photo-btn"
          aria-disabled={decodingPhoto}
        >
          <Icon name={decodingPhoto ? 'loader-circle' : 'camera'} size={decodingPhoto ? 'spinner' : 'small'} />
          <span>{decodingPhoto ? 'Распознаём QR…' : 'Сфотографировать QR'}</span>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            data-testid="qr-photo-input"
            disabled={decodingPhoto}
            onChange={e => {
              void handlePhotoFileChange(e);
            }}
          />
        </label>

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
