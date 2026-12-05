/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_APK_DOWNLOAD_URL?: string;
  readonly VITE_API_TIMEOUT_MS?: string;
  readonly VITE_AI_UPLOAD_TIMEOUT_MS?: string;
  readonly VITE_BOX_SCAN_TIMEOUT_MS?: string;
  readonly VITE_MEDIA_UPLOAD_TIMEOUT_MS?: string;
  readonly VITE_PHOTO_MAX_SIDE?: string;
  readonly VITE_PHOTO_TARGET_BYTES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

interface WindowEventMap {
  beforeinstallprompt: BeforeInstallPromptEvent;
}
