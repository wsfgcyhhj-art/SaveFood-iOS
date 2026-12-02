import type { UserRole } from './enums';

export interface User {
  id: number;
  email: string;
  full_name: string;
  phone: string;
  role: UserRole;
  organization: number | null;
  organization_name?: string;
  points_balance: number;
  is_verified: boolean;
  is_active?: boolean;
  is_staff?: boolean;
  is_email_verified: boolean;
  avatar?: string | null;
  created_at: string;
}

export interface RequestUserSummary {
  id: number;
  full_name: string;
  role: UserRole;
  email?: string;
  phone?: string;
  points_balance?: number;
}

export interface AuthTokens {
  access: string;
  refresh: string;
}

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  phone: string;
  password: string;
  password2?: string;
  role: 'donor' | 'volunteer';
}

export interface RegisterResponse {
  detail: string;
  requires_email_verification?: boolean;
  access?: string;
  refresh?: string;
  role?: UserRole;
}

export interface VerifyEmailPayload {
  email: string;
  code: string;
}

export interface DemoStatusResponse {
  enabled: boolean;
}
