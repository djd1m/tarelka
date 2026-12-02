export function LegalLinks({ newTab = false }: { readonly newTab?: boolean }) {
  const linkProps = newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {};
  return (
    <nav className="legal-links" aria-label="Правовые документы">
      <a href="/legal/privacy" {...linkProps}>Политика конфиденциальности</a>
      <a href="/legal/terms" {...linkProps}>Публичная оферта</a>
    </nav>
  );
}
