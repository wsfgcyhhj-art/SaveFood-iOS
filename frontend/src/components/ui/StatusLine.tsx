import { useConfig } from '../../context/ConfigContext';
import type { RequestStatus } from '../../types';
import { REQUEST_STATUS } from '../../types';

const DEFAULT_STEPS: RequestStatus[] = [
  REQUEST_STATUS.CREATED,
  REQUEST_STATUS.ACCEPTED,
  REQUEST_STATUS.PICKED_UP,
  REQUEST_STATUS.DELIVERED,
];

export function StatusLine({ status }: { status: RequestStatus }) {
  const { config, getStatusLabel } = useConfig();
  const steps = config?.dictionaries.status_steps ?? DEFAULT_STEPS;
  const activeIdx = steps.indexOf(status);

  return (
    <div className="status-line" role="img" aria-label={`Статус: ${getStatusLabel(status)}`}>
      {steps.map((step, index) => (
        <span key={step} className={index <= activeIdx ? 'done' : ''} />
      ))}
    </div>
  );
}
