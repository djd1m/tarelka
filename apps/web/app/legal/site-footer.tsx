import { LegalLinks } from './legal-links';

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <span>Тарелка</span>
      <LegalLinks />
      <a href="/support" target="_blank" rel="noopener noreferrer">Связаться с поддержкой</a>
      <details className="site-footer__details">
        <summary>Реквизиты</summary>
        <div>
          <p>ИП Солодовников Владимир Сергеевич</p>
          <p>ИНН 632309450004 · ОГРНИП 324632700125469</p>
          <p>Расчётный счёт: 40802810420000378554</p>
          <p>Банк: ООО «Банк Точка» · БИК 044525104</p>
          <p>Корреспондентский счёт: 30101810745374525104</p>
          <p>E-mail: <a href="mailto:vs.solod@yandex.ru">vs.solod@yandex.ru</a></p>
        </div>
      </details>
    </footer>
  );
}
