import type { ImpactRates } from '../types';

export interface AnnualImpactEstimate {
  portions: number;
  co2: number;
  points: number;
}

export function computeAnnualImpact(weeklyKg: number, rates: ImpactRates): AnnualImpactEstimate {
  const yearlyKg = weeklyKg * rates.weeks_per_year;
  return {
    portions: Math.round(yearlyKg / rates.portion_weight_kg),
    co2: Math.round(yearlyKg * rates.co2_per_kg),
    points: Math.round(yearlyKg * rates.points_per_kg_estimate),
  };
}
