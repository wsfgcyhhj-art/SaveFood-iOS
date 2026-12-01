import type { ReactNode } from 'react';

export interface BottomSheetProps {
  title?: string;
  children: ReactNode;
}

export function BottomSheet({ title, children }: BottomSheetProps) {
  return (
    <section className="bottom-sheet" aria-label={title || 'Панель деталей'}>
      <div className="handle" aria-hidden="true" />
      {title && <h3 className="sheet-title">{title}</h3>}
      {children}
    </section>
  );
}
