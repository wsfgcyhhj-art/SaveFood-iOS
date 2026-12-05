import { useId, type ReactNode } from 'react';

export function TermsLink({ children = 'Условия использования' }: { children?: ReactNode }) {
  return <a href="/#terms" target="_blank" rel="noopener noreferrer">{children}</a>;
}

export function PrivacyLink({ children = 'Политика конфиденциальности' }: { children?: ReactNode }) {
  return <a href="/#privacy" target="_blank" rel="noopener noreferrer">{children}</a>;
}

export function LegalLinks() {
  return (
    <nav className="legal-links" aria-label="Документы SaveFood">
      <TermsLink />
      <PrivacyLink />
    </nav>
  );
}

interface ConsentProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function ConsentCheckbox({ checked, onChange, disabled, children }: ConsentProps & { children: ReactNode }) {
  const id = useId();
  return (
    <div className="consent-checkbox">
      <input id={id} type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)}
        required disabled={disabled} />
      <div>
        <label htmlFor={id}>{children}</label>{' '}
        <TermsLink>Условиями использования</TermsLink> и <PrivacyLink>Политикой конфиденциальности</PrivacyLink>.
      </div>
    </div>
  );
}

export function SenderLiabilityConsent(props: ConsentProps) {
  return (
    <ConsentCheckbox {...props}>
      Я подтверждаю, что передаваемая еда безопасна, свежа и пригодна к употреблению (либо корректно передаётся
      на переработку), и принимаю на себя полную юридическую и материальную ответственность за её качество.
      Платформа SaveFood является исключительно информационным посредником и не несёт ответственности
      за состояние продуктов. Я согласен с
    </ConsentCheckbox>
  );
}
