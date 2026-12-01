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
  password: string;
  password2: string;
}

export interface VerifyEmailPayload {
  email: string;
  code: string;
}

export interface DemoStatusResponse {
  enabled: boolean;
}
