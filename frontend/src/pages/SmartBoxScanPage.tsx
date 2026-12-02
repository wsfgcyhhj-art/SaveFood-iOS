import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { boxesApi } from '../api/boxes.api';
import { BadgePill } from '../components/ui/BadgePill';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { useConfig } from '../context/ConfigContext';
import { useRouter } from '../context/RouterContext';
import { useToast } from '../context/ToastContext';
import type { DropoffPoint, SmartBoxScanResult } from '../types';
import { celebrate, haptic } from '../utils/format';
import { compressPhoto, validateImageFile } from '../utils/media';

const SMART_BOX_PRESETS = [
  {
    key: 'plov',
    label: 'Свежий плов',
    description: 'Свежий домашний плов, приготовлен сегодня',
    imageUrl: '/assets/plov.jpg',
  },
  {
    key: 'bread',
    label: 'Выпечка',
    description: 'Свежий хлеб и выпечка из пекарни',
    imageUrl: '/assets/bread.jpg',
  },
  {
    key: 'scraps',
    label: 'Овощные очистки',
    description: 'Овощные очистки и остатки на переработку и компост',
    imageUrl: '/assets/scraps.jpg',
  },
] as const;

export function SmartBoxScanPage() {
  const { id } = useRouter();
  const { config } = useConfig();
  const { showError, showMessage } = useToast();

  const boxId = (id || 'station_01').trim();
  const [station, setStation] = useState<DropoffPoint | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [description, setDescription] = useState('');
  const [result, setResult] = useState<SmartBoxScanResult | null>(null);
  const [busy, setBusy] = useState(false);

  const previewRef = useRef(previewUrl);
  previewRef.current = previewUrl;

  useEffect(() => {
    let active = true;
    void boxesApi
      .getStation(boxId)
      .then(pt => {
        if (active) setStation(pt);
      })
      .catch(() => {
        // Fallback title is rendered when station metadata is unavailable.
      });
    return () => {
      active = false;
    };
  }, [boxId]);

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  const setCompressedPhoto = async (raw: File) => {
    const valid = validateImageFile(raw);
    const compressed = await compressPhoto(valid);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const nextUrl = URL.createObjectURL(compressed);
    setFile(compressed);
    setPreviewUrl(nextUrl);
    setResult(null);
    return compressed;
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    if (!raw) return;
    setBusy(true);
    try {
      await setCompressedPhoto(raw);
      showMessage('Фото готово к сканированию.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const submitScan = async (photoFile: File, desc: string) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.set('photo', photoFile);
      if (desc.trim()) {
        form.set('description', desc.trim());
      }
      const scanRes = await boxesApi.scan(boxId, form);
      setResult(scanRes);
      if (scanRes.ai_category === 'edible') {
        celebrate();
        haptic(25);
      } else if (scanRes.ai_category === 'recycle') {
        haptic(20);
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handlePresetClick = async (preset: (typeof SMART_BOX_PRESETS)[number]) => {
    setBusy(true);
    try {
      const res = await fetch(preset.imageUrl);
      if (!res.ok) throw new Error('Демо-фото недоступно.');
      const blob = await res.blob();
      const raw = new File([blob], `${preset.key}.jpg`, { type: blob.type || 'image/jpeg' });
      const compressed = await setCompressedPhoto(raw);
      setDescription(preset.description);
      await submitScan(compressed, preset.description);
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  const handleReset = () => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    setFile(null);
    setPreviewUrl('');
    setDescription('');
    setResult(null);
  };

  const stationName = station?.name || 'Умный эко-бокс SaveFood №1 — Бишкек';
  const stationAddress = station?.address || `${config?.city ?? 'Бишкек'} · Станция ${boxId}`;
  const isFull = Boolean(station?.is_full);
  const fillPercent = station?.fill_percent ?? 0;

  return (
    <div className="shell">
      <article className="screen" data-screen="smart-box" aria-busy={busy}>
        <ScreenHeader
          title="Умный эко-бокс"
          subtitle={`Станция ${boxId}`}
          backRoute="home"
          right={
            <BadgePill tone={isFull ? 'red' : 'green'} icon={isFull ? 'x' : 'sparkles'}>
              {isFull ? `Заполнен (${fillPercent}%)` : `Готов (${fillPercent}%)`}
            </BadgePill>
          }
        />

        <div className="scroll content narrow screen-enter">
          <section className="card smart-box-station-card">
            <span className="eyebrow">PHYSICAL AI · СТАНЦИЯ ПРИЁМА</span>
            <h2>{stationName}</h2>
            <p className="caption muted">{stationAddress}</p>
          </section>

          {result && (
            <section
              className={`smart-box-verdict smart-box-verdict--${result.ai_category}`}
              data-testid="smart-box-verdict"
            >
              <div className="row between wrap gap8">
                <BadgePill
                  tone={
                    result.ai_category === 'edible'
                      ? 'green'
                      : result.ai_category === 'recycle'
                        ? 'amber'
                        : 'red'
                  }
                  icon={
                    result.ai_category === 'edible'
                      ? 'check-check'
                      : result.ai_category === 'recycle'
                        ? 'recycle'
                        : 'x'
                  }
                >
                  {result.command ? `Команда #${result.command}` : 'Отсек заблокирован'}
                </BadgePill>
                {result.points_earned > 0 && (
                  <strong className="smart-box-points">+{result.points_earned} баллов</strong>
                )}
              </div>

              <h2>
                {result.ai_category === 'edible'
                  ? `Открыт ${result.box_label || 'Бокс №1 — Для людей'}`
                  : result.ai_category === 'recycle'
                    ? `Открыт ${result.box_label || 'Бокс №2 — На переработку'}`
                    : 'Бокс не открыт — на фото не обнаружена еда'}
              </h2>
              <p>{result.ai_comment}</p>
              <Button variant="secondary" icon="camera" onClick={handleReset} disabled={busy}>
                Сканировать следующий продукт
              </Button>
            </section>
          )}

          {!result && (
            <>
              <div className="photo-wrap">
                {previewUrl ? (
                  <div className={busy ? 'vision-scanner full' : ''}>
                    <img className="food-photo" src={previewUrl} alt="Фото продукта для эко-бокса" />
                    {busy && <div className="scan-line" />}
                  </div>
                ) : (
                  <label className="upload smart-box-camera-btn" data-testid="smart-box-upload">
                    <Icon name="camera" size="large" />
                    <strong>Сфотографировать продукт</strong>
                    <span className="caption">
                      Наведите камеру на еду — ИИ сам откроет нужный отсек бокса
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/*"
                      capture="environment"
                      onChange={e => {
                        void handleFileChange(e);
                      }}
                    />
                  </label>
                )}

                {previewUrl && !busy && (
                  <label className="photo-edit">
                    <Icon name="camera" size="small" />
                    <span>Переснять</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={e => {
                        void handleFileChange(e);
                      }}
                    />
                  </label>
                )}
              </div>

              <label className="field">
                <span>Комментарий (опционально)</span>
                <input
                  className="input"
                  name="description"
                  placeholder="Например: свежий плов, яблоки или овощные очистки"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  disabled={busy}
                />
              </label>

              <div className="column gap8">
                <span className="caption muted">Быстрые демо-пресеты для проверки бокса:</span>
                <div className="presets">
                  {SMART_BOX_PRESETS.map(preset => (
                    <button
                      key={preset.key}
                      type="button"
                      className="preset"
                      data-testid={`smart-box-preset-${preset.key}`}
                      disabled={busy}
                      onClick={() => {
                        void handlePresetClick(preset);
                      }}
                    >
                      <img src={preset.imageUrl} alt={preset.label} />
                      <span>{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {!result && (
          <footer className="screen-footer">
            <Button
              icon={busy ? 'loader-circle' : 'sparkles'}
              iconSize={busy ? 'spinner' : ''}
              disabled={busy || !file}
              loading={busy}
              data-testid="smart-box-submit"
              onClick={() => {
                if (file) void submitScan(file, description);
              }}
            >
              {busy ? 'ИИ анализирует продукт…' : 'Сканировать и открыть бокс'}
            </Button>
          </footer>
        )}
      </article>
    </div>
  );
}
