import type { StoryResult } from '../../utils/stories';
import { BrandLogo } from './BrandLogo';
import { Button } from './Button';
import { Icon } from './Icon';
import { Modal } from './Modal';

export interface StoryModalProps {
  open: boolean;
  story: StoryResult | null;
  shareHint: string;
  onShare: () => void;
  onClose: () => void;
}

export function StoryModal({ open, story, shareHint, onShare, onClose }: StoryModalProps) {
  if (!open || !story) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      ariaLabel="Карточка импакта для Instagram Stories"
      panelClassName="story-modal-panel"
      testId="story-modal"
    >
      <BrandLogo />
      <h2>Карточка для Instagram Stories</h2>
      <p className="install-modal-sub">
        Формат 1080×1920 PNG — готово к публикации в Stories или Telegram.
      </p>
      <div className="story-preview-frame">
        <img
          id="story-preview-img"
          data-testid="story-preview-img"
          src={story.dataUrl}
          alt="Карточка эко-импакта SaveFood 1080x1920"
        />
      </div>
      <a
        className="button"
        href={story.dataUrl}
        download="savefood-impact-1080x1920.png"
        data-testid="story-download-btn"
      >
        <Icon name="download" />
        <span>Скачать PNG (1080×1920)</span>
      </a>
      <Button variant="secondary" icon="sparkles" data-testid="story-share-btn" onClick={onShare}>
        Поделиться (Stories / Share)
      </Button>
      {shareHint && (
        <p className="caption muted" data-testid="story-share-hint">
          {shareHint}
        </p>
      )}
      <Button variant="ghost" onClick={onClose}>
        Закрыть
      </Button>
    </Modal>
  );
}
