import { useEffect, useId, useState, type ReactNode } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from './Button';
import { Modal } from './Modal';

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

const LIABILITY_KEY = 'savefood_liability_accepted';
const acceptedInMemory = new Set<string>();

export function useSenderLiability(scope: string) {
  const { user, loading } = useAuth();
  const key = user ? `${LIABILITY_KEY}:${user.id}` : LIABILITY_KEY;
  const [pending, setPending] = useState<(() => void) | null>(null);

  useEffect(() => setPending(null), [key, scope]);

  const requestConsent = (next: () => void, force = false) => {
    if (loading) return;
    let accepted = acceptedInMemory.has(key);
    try {
      accepted ||= localStorage.getItem(key) === '1';
    } catch {
      // Private mode can disable storage.
    }
    if (!force && (accepted || user?.terms_accepted_at || user?.liability_accepted_at)) next();
    else setPending(() => next);
  };

  const confirm = () => {
    if (!pending) return;
    acceptedInMemory.add(key);
    try {
      localStorage.setItem(key, '1');
    } catch {
      // In-memory confirmation still applies for this session.
    }
    setPending(null);
    pending();
  };

  const consentModal = (
    <Modal
      open={pending !== null}
      onClose={() => setPending(null)}
      ariaLabel="Ответственность отправителя"
      testId="sender-liability-modal"
      panelClassName="column"
    >
      <h3>Ответственность отправителя</h3>
      <p>Вы отвечаете за качество и безопасность продуктов, которые передаёте.</p>
      <p className="caption"><TermsLink>Условия использования</TermsLink></p>
      <Button onClick={confirm}>Подтверждаю ответственность за продукты</Button>
    </Modal>
  );

  return { requestConsent, consentModal, consentLoading: loading };
}
