import confetti from 'canvas-confetti';

export function telHref(phone: string | null | undefined): string {
  return String(phone ?? '').replace(/[^\d+]/g, '');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso);
  }
}

export function formatMinutesAgo(iso: string): number {
  const diff = Date.now() - new Date(iso).getTime();
  return Math.max(0, Math.floor(diff / 60000));
}

export function formatSom(value: number | string | null | undefined): string {
  return `${Number(value ?? 0).toLocaleString('ru-RU')} сом`;
}

export function getErrorMessage(error: unknown, fallback = 'Не удалось выполнить запрос.'): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  return fallback;
}

export function celebrate(): void {
  confetti({
    particleCount: 70,
    zIndex: 2200,
    spread: 65,
    origin: { y: 0.7 },
    disableForReducedMotion: true,
    colors: ['#16A34A', '#F59E0B', '#86EFAC'],
  });
}

export function haptic(ms = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms);
    }
  } catch {
    // Ignore on platforms where vibrate is restricted.
  }
}

export function partnerVariant(sponsorName: string): 'coffee' | 'tech' | 'eco' {
  const lower = sponsorName.toLowerCase();
  if (lower.includes('coffee') || lower.includes('кофе')) return 'coffee';
  if (lower.includes('техно') || lower.includes('tech')) return 'tech';
  return 'eco';
}
