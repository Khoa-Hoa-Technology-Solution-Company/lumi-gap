import type {
  AcademicOnboardingOptions,
  ActivateAccountResponse,
  AuthResponse,
  AuthTokens,
  EmailVerificationState,
  InspectAccountInvitationResponse,
  LoginRequest,
  RegisterRequest,
  ResendEmailVerificationResponse,
  UpdateAcademicProfileRequest,
  UpdateUnverifiedEmailRequest,
  UpdateUnverifiedEmailResponse,
  User,
  VerifyEmailResponse,
} from "@trend/shared-types";
import { api, API_BASE_URL } from "@/services/api-client";
import { API_ROUTES } from "@/constants";

// OAuth's initiating request must use the callback host for its host-only cookie.
// Ordinary API requests continue to use API_BASE_URL (usually the same-origin proxy).
function googleOAuthEndpoint(path: string): URL {
  const base = (import.meta.env.VITE_GOOGLE_OAUTH_BASE?.trim() || API_BASE_URL).replace(/\/+$/, "");
  return new URL(`${base}${path}`, window.location.origin);
}

export const authApi = {
  async linkGoogle(password: string): Promise<{ authorizationUrl: string }> {
    const response = await api.post(googleOAuthEndpoint(API_ROUTES.auth.googleLink).href,
      { password, returnOrigin: window.location.origin },
      { withCredentials: true });
    return response.data.data;
  },
  googleAuthorizationUrl(invitationToken?: string): string {
    const url = googleOAuthEndpoint("/auth/google");
    url.searchParams.set("returnOrigin", window.location.origin);
    if (invitationToken) url.searchParams.set("invitationToken", invitationToken);
    return url.toString();
  },
  async register(payload: RegisterRequest & { locale?: "vi" | "en" }): Promise<AuthResponse> {
    const res = await api.post(API_ROUTES.auth.register, payload);
    return res.data.data;
  },
  async login(payload: LoginRequest): Promise<AuthResponse> {
    const res = await api.post(API_ROUTES.auth.login, payload);
    return res.data.data;
  },
  async refresh(refreshToken: string): Promise<AuthTokens> {
    const res = await api.post(API_ROUTES.auth.refresh, { refreshToken });
    return res.data.data;
  },
  async logout(refreshToken: string): Promise<void> {
    await api.post(API_ROUTES.auth.logout, { refreshToken });
  },
  async exchangeOAuthCode(code: string): Promise<AuthResponse> {
    const res = await api.post(API_ROUTES.auth.oauthExchange, { code });
    return res.data.data;
  },
  async me(): Promise<{ user: User }> {
    const res = await api.get(API_ROUTES.auth.me);
    return res.data.data;
  },
  async updateProfile(payload: UpdateProfileRequest): Promise<{ user: User }> {
    const res = await api.patch(API_ROUTES.auth.me, payload);
    return res.data.data;
  },
  async updateAcademicProfile(payload: UpdateAcademicProfileRequest): Promise<{ user: User }> {
    const res = await api.patch(API_ROUTES.auth.academicProfile, payload);
    return res.data.data;
  },
  async addEmail(email: string, purpose: "INSTITUTIONAL" | "CONTACT" = "CONTACT"): Promise<void> {
    await api.post(API_ROUTES.auth.emails, { email, purpose });
  },
  async academicOnboardingOptions(params?: { q?: string; institutionId?: string }): Promise<AcademicOnboardingOptions> {
    const res = await api.get(API_ROUTES.auth.academicOnboardingOptions, { params });
    return res.data.data;
  },
  async changePassword(payload: ChangePasswordRequest): Promise<void> {
    await api.post(API_ROUTES.auth.changePassword, payload);
  },
  async verifyEmail(token: string): Promise<VerifyEmailResponse> {
    const res = await api.post(API_ROUTES.auth.verifyEmail, { token });
    return res.data.data;
  },
  async resendEmailVerification(email: string, locale?: "vi" | "en"): Promise<ResendEmailVerificationResponse> {
    const res = await api.post(API_ROUTES.auth.resendEmailVerification, { email, ...(locale ? { locale } : {}) });
    return res.data.data;
  },
  async emailVerificationState(): Promise<EmailVerificationState> {
    const res = await api.get(API_ROUTES.auth.emailVerificationState);
    return res.data.data;
  },
  async updateUnverifiedEmail(payload: UpdateUnverifiedEmailRequest & { locale?: "vi" | "en" }): Promise<UpdateUnverifiedEmailResponse> {
    const res = await api.patch(API_ROUTES.auth.updateUnverifiedEmail, payload);
    return res.data.data;
  },
  async forgotPassword(email: string, locale?: "vi" | "en"): Promise<void> {
    await api.post(API_ROUTES.auth.forgotPassword, { email, ...(locale ? { locale } : {}) });
  },
  async resetPassword(token: string, newPassword: string): Promise<void> {
    await api.post(API_ROUTES.auth.resetPassword, { token, newPassword });
  },
  async inspectAccountInvitation(token: string): Promise<InspectAccountInvitationResponse> {
    const res = await api.post(API_ROUTES.auth.inspectInvitation, { token });
    return res.data.data;
  },
  async activateAccount(token: string, password: string): Promise<ActivateAccountResponse> {
    const res = await api.post(API_ROUTES.auth.activateAccount, { token, password });
    return res.data.data;
  },
};

export interface UpdateProfileRequest {
  fullName?: string;
  institution?: string;
  researchInterests?: string[];
}

export interface ChangePasswordRequest {
  currentPassword?: string;
  newPassword: string;
}

