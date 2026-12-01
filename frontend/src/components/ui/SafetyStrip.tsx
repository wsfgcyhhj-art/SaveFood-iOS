import { useConfig } from '../../context/ConfigContext';
import type { FoodCategory, StorageRequirement } from '../../types';
import { FOOD_CATEGORY, STORAGE_REQUIREMENT } from '../../types';

export interface SafetyStripProps {
  aiCategory?: FoodCategory;
  finalCategory?: FoodCategory;
  storageRequirement?: StorageRequirement;
  safeWindowHours?: number;
  estimatedPortions?: number;
}

export function SafetyStrip({
  aiCategory,
  finalCategory,
  storageRequirement,
  safeWindowHours = 0,
  estimatedPortions = 0,
}: SafetyStripProps) {
  const { getStorageLabel } = useConfig();

  if (aiCategory === FOOD_CATEGORY.NOT_FOOD || finalCategory === FOOD_CATEGORY.NOT_FOOD) {
    return null;
  }

  const storage = storageRequirement ?? STORAGE_REQUIREMENT.ROOM_TEMP;
  const storageClass =
    storage === STORAGE_REQUIREMENT.FRIDGE || storage === STORAGE_REQUIREMENT.FREEZER
      ? 'ai-safety-item--blue'
      : '';
  const hoursClass = safeWindowHours > 0 && safeWindowHours <= 4 ? 'ai-safety-item--warn' : '';

  return (
    <div className="ai-safety-strip" data-testid="ai-safety-strip">
      <div className={`ai-safety-item ${storageClass}`.trim()}>
        <span>Хранение</span>
        <strong>{getStorageLabel(storage)}</strong>
      </div>
      <div className={`ai-safety-item ${hoursClass}`.trim()}>
        <span>Окно забора</span>
        <strong>{safeWindowHours > 0 ? `До ${safeWindowHours} ч` : 'По осмотру'}</strong>
      </div>
      <div className="ai-safety-item">
        <span>Оценка порций</span>
        <strong>{estimatedPortions > 0 ? `~${estimatedPortions} порц.` : 'Переработка'}</strong>
      </div>
    </div>
  );
}
