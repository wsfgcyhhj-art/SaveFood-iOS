import type { ReactNode } from 'react';
import { useConfig } from '../../context/ConfigContext';
import type { FacilityKind, FoodCategory, IconName, RequestStatus } from '../../types';
import { FACILITY_KIND, FOOD_CATEGORY, REQUEST_STATUS } from '../../types';
import { Icon } from './Icon';

export type BadgeTone = 'green' | 'amber' | 'blue' | 'neutral' | 'red';

export interface BadgePillProps {
  children: ReactNode;
  tone?: BadgeTone;
  icon?: IconName;
  className?: string;
  testId?: string;
}

export function BadgePill({ children, tone = 'green', icon = 'leaf', className = '', testId }: BadgePillProps) {
  const toneClass = tone === 'green' ? '' : tone;
  return (
    <div
      className={['badge', toneClass, className].filter(Boolean).join(' ')}
      data-component={`Badge/${tone}`}
      data-testid={testId}
    >
      <Icon name={icon} />
      <span>{children}</span>
    </div>
  );
}

export function ReviewBadge({ label = 'На проверке' }: { label?: string }) {
  return (
    <BadgePill tone="amber" icon="clock">
      {label}
    </BadgePill>
  );
}

export function CategoryBadge({ category }: { category: FoodCategory }) {
  const { getCategoryLabel } = useConfig();
  if (category === FOOD_CATEGORY.NOT_FOOD) {
    return (
      <BadgePill tone="red" icon="x">
        {getCategoryLabel(FOOD_CATEGORY.NOT_FOOD)}
      </BadgePill>
    );
  }
  if (category === FOOD_CATEGORY.RECYCLING) {
    return (
      <BadgePill tone="amber" icon="recycle">
        {getCategoryLabel(FOOD_CATEGORY.RECYCLING)}
      </BadgePill>
    );
  }
  return (
    <BadgePill tone="green" icon="leaf">
      {getCategoryLabel(FOOD_CATEGORY.EDIBLE)}
    </BadgePill>
  );
}

export function StatusBadge({ status, neutral = false }: { status: RequestStatus; neutral?: boolean }) {
  const { getStatusLabel } = useConfig();
  if (neutral) {
    return (
      <BadgePill tone="neutral" icon="clock">
        {getStatusLabel(status)}
      </BadgePill>
    );
  }
  const tone: BadgeTone =
    status === REQUEST_STATUS.DELIVERED
      ? 'green'
      : status === REQUEST_STATUS.CANCELLED
        ? 'red'
        : status === REQUEST_STATUS.CREATED
          ? 'blue'
          : 'amber';
  const ic: IconName =
    status === REQUEST_STATUS.DELIVERED ? 'check-check' : status === REQUEST_STATUS.CANCELLED ? 'x' : 'clock';
  return (
    <BadgePill tone={tone} icon={ic}>
      {getStatusLabel(status)}
    </BadgePill>
  );
}

export function FacilityBadge({ kind }: { kind: FacilityKind }) {
  const { getFacilityLabel } = useConfig();
  if (kind === FACILITY_KIND.SMART_BOX) {
    return (
      <BadgePill tone="green" icon="package">
        {getFacilityLabel(FACILITY_KIND.SMART_BOX)}
      </BadgePill>
    );
  }
  if (kind === FACILITY_KIND.COMPOST) {
    return (
      <BadgePill tone="amber" icon="recycle">
        {getFacilityLabel(FACILITY_KIND.COMPOST)}
      </BadgePill>
    );
  }
  if (kind === FACILITY_KIND.FARM) {
    return (
      <BadgePill tone="amber" icon="wheat">
        {getFacilityLabel(FACILITY_KIND.FARM)}
      </BadgePill>
    );
  }
  return (
    <BadgePill tone="blue" icon="house">
      {getFacilityLabel(FACILITY_KIND.SHELTER)}
    </BadgePill>
  );
}
