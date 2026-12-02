import type {
  AuthTokens,
  DemoStatusResponse,
  LoginPayload,
  RegisterPayload,
  RegisterResponse,
  User,
  UserRole,
  VerifyEmailPayload,
} from '../types';
import { apiRequest } from './client';

export const authApi = {
  getMe: (): Promise<User> => apiRequest<User>('users/me/'),
  login: (payload: LoginPayload): Promise<AuthTokens> =>
    apiRequest<AuthTokens>('auth/login/', { method: 'POST', body: payload, auth: false }),
  register: (payload: RegisterPayload): Promise<RegisterResponse> =>
    apiRequest<RegisterResponse>('auth/register/', { method: 'POST', body: payload, auth: false }),
  verifyEmail: (payload: VerifyEmailPayload): Promise<{ detail: string }> =>
    apiRequest<{ detail: string }>('auth/verify-email/', { method: 'POST', body: payload, auth: false }),
  getDemoStatus: (): Promise<DemoStatusResponse> =>
    apiRequest<DemoStatusResponse>('auth/demo/', { auth: false }),
  demoLogin: (role: UserRole): Promise<AuthTokens & { role: UserRole }> =>
    apiRequest<AuthTokens & { role: UserRole }>('auth/demo/', {
      method: 'POST',
      body: { role },
      auth: false,
    }),
};
