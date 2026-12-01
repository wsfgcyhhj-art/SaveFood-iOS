export function Skeleton() {
  return (
    <div className="shell">
      <article className="screen skeleton-screen" aria-busy="true" role="status" aria-label="Загружаем данные">
        <div className="skeleton short" />
        <div className="skeleton hero" />
        <div className="skeleton" />
        <div className="skeleton" />
        <span className="sr-only">Загружаем данные…</span>
      </article>
    </div>
  );
}
