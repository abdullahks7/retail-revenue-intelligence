import { BarChart3, Grid3x3, LayoutDashboard, Package, Sparkles, Tags, Users, type LucideIcon } from 'lucide-react';
import type { View } from '../../state/app';

export interface NavItem {
  view: View;
  label: string;
  icon: LucideIcon;
  description: string;
  key: string;
}

export const NAV: NavItem[] = [
  { view: 'overview', label: 'Overview', icon: LayoutDashboard, description: 'KPIs, trends and mix', key: '1' },
  { view: 'forecast', label: 'Demand Forecast', icon: BarChart3, description: 'Holt-Winters with prediction intervals', key: '2' },
  { view: 'pricing', label: 'Pricing Simulator', icon: Tags, description: 'Elasticity-driven what-if', key: '3' },
  { view: 'segments', label: 'Customer Segments', icon: Users, description: 'RFM + k-means clustering', key: '4' },
  { view: 'cohorts', label: 'Cohort Retention', icon: Grid3x3, description: 'Monthly acquisition cohorts', key: '5' },
  { view: 'products', label: 'Products & Stores', icon: Package, description: 'Drilldown, treemap, stock cover', key: '6' },
  { view: 'insights', label: 'AI Insights', icon: Sparkles, description: 'Auto-generated findings', key: '7' },
];
