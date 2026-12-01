import type { Request, Response } from "express";
import type {
  LoginInput,
  RefreshInput,
  RegisterInput,
  UpdateProfileInput,
  ChangePasswordInput,
  OAuthExchangeInput,
  UpdateAcademicProfileInput,
  VerifyEmailInput,
  ResendEmailVerificationInput,
  UpdateUnverifiedEmailInput,
  ForgotPasswordInput,
  ResetPasswordInput,
  AddEmailInput,
  GoogleStartQuery,
} from "./dto/auth.schema.js";
import { authService } from "./auth.service.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { env } from "../../config/env.js";
import { resolveLocaleFromAcceptLanguage } from "../../infrastructure/mail/transactional-mail.js";
import { oauthExchangeService } from "./oauth-exchange.service.js";
import { googleOidcService } from "./google-oidc.service.js";
import { AcademicOnboardingOptionsSchema } from "./dto/auth.schema.js";

function sessionContext(req: Pick<Request, "get" | "ip">) {
  return { userAgent: req.get("user-agent"), ipAddress: req.ip };
}

/**
 * The reason a mobile Google sign-in failed, as a fixed code (never the message):
 * the app maps it to its own wording.
 */
export function googleLoginErrorCode(error: unknown, googleError?: unknown): string {
  if (googleError === "access_denied") return "GOOGLE_LOGIN_CANCELLED";
  if (error instanceof AppError) {
    if (error.code === "GOOGLE_EMAIL_NOT_VERIFIED") return "EMAIL_NOT_VERIFIED";
    if (error.statusCode === 409) return "ACCOUNT_CONFLICT";
    if (error.statusCode === 403) return "ACCOUNT_RESTRICTED";
    if (error.statusCode === 503) return "GOOGLE_LOGIN_UNAVAILABLE";
  }
  return "GOOGLE_LOGIN_FAILED";
}

export const authController = {
  async register(req: Request<unknown, unknown, RegisterInput>, res: Response) {
    const result = await authService.register(req.body, sessionContext(req));
    res.status(201).json({ success: true, data: result });
  },

  async login(req: Request<unknown, unknown, LoginInput>, res: Response) {
    const result = await authService.login(req.body, sessionContext(req));
    res.json({ success: true, data: result });
  },

  async refresh(req: Request<unknown, unknown, RefreshInput>, res: Response) {
    const tokens = await authService.refresh(req.body.refreshToken, sessionContext(req));
    res.json({ success: true, data: tokens });
  },

  async logout(req: Request<unknown, unknown, RefreshInput>, res: Response) {
    await authService.logout(req.body.refreshToken);
    res.json({ success: true, data: { ok: true } });
  },

  async exchangeOAuthCode(req: Request<unknown, unknown, OAuthExchangeInput>, res: Response) {
    const result = await oauthExchangeService.consume(req.body.code, req.body.codeVerifier);
    res.json({ success: true, data: result });
  },

  async me(req: Request, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    const user = await authService.me(req.user.sub);
    res.json({ success: true, data: { user } });
  },

  async updateProfile(req: Request<unknown, unknown, UpdateProfileInput>, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    const user = await authService.updateProfile(req.user.sub, req.body);
    res.json({ success: true, data: { user } });
  },

  async status(req: Request, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    const user = await authService.me(req.user.sub);
    res.json({
      success: true,
      data: {
        accountStatus: user.accountStatus,
        systemRole: user.systemRole,
        emailVerified: Boolean(user.emailVerifiedAt),
        onboardingCompleted: user.onboarding?.completed === true,
        admissionBasis: user.admissionBasis,
        participantScope: user.participantScope,
        academicRole: user.academicRole,
        academicRoleVerificationStatus: user.academicRoleVerificationStatus,
        primaryPosition: user.primaryPosition,
        verifiedEmails: user.verifiedEmails ?? [],
        capabilities: user.capabilities ?? [],
      },
    });
  },

  async updateAcademicProfile(req: Request<unknown, unknown, UpdateAcademicProfileInput>, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    const user = await authService.updateAcademicProfile(req.user.sub, req.body);
    res.json({ success: true, data: { user } });
  },

  async academicOnboardingOptions(req: Request, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    const options = await authService.academicOnboardingOptions(AcademicOnboardingOptionsSchema.parse(req.query), req.user.sub);
    res.json({ success: true, data: options });
  },

  async changePassword(req: Request<unknown, unknown, ChangePasswordInput>, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    await authService.changePassword(req.user.sub, req.body);
    res.json({ success: true, data: { ok: true } });
  },

  async verifyEmail(req: Request<unknown, unknown, VerifyEmailInput>, res: Response) {
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
    const result = await authService.verifyEmail(req.body.token, req.user?.sub);
    res.json({ success: true, data: result });
  },

  async resendEmailVerification(req: Request<unknown, unknown, ResendEmailVerificationInput>, res: Response) {
    res.set({ "Cache-Control": "private, no-store" });
    const result = await authService.resendEmailVerification(req.body.email, {
      authenticatedUserId: req.user?.sub,
      locale: req.body.locale,
    });
    res.status(202).json({ success: true, data: result });
  },

  async emailVerificationState(req: Request, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    res.set({ "Cache-Control": "private, no-store" });
    const state = await authService.getEmailVerificationState(req.user.sub);
    res.json({ success: true, data: state });
  },

  async updateUnverifiedEmail(req: Request<unknown, unknown, UpdateUnverifiedEmailInput>, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    res.set({ "Cache-Control": "private, no-store" });
    const result = await authService.updateUnverifiedEmail(req.user.sub, req.body);
    res.json({ success: true, data: result });
  },

  async addEmail(req: Request<unknown, unknown, AddEmailInput>, res: Response) {
    if (!req.user) return res.status(401).json({ success: false, error: { message: "Unauthorized" } });
    await authService.addEmail(req.user.sub, req.body);
    res.status(202).json({ success: true, data: { accepted: true } });
  },

  async forgotPassword(req: Request<unknown, unknown, ForgotPasswordInput>, res: Response) {
    const locale = req.body.locale ?? resolveLocaleFromAcceptLanguage(req.get("accept-language"), "vi");
    await authService.forgotPassword(req.body.email, { locale });
    res.status(202).json({ success: true, data: { accepted: true } });
  },

  async resetPassword(req: Request<unknown, unknown, ResetPasswordInput>, res: Response) {
    await authService.resetPassword(req.body);
    res.json({ success: true, data: { reset: true } });
  },

  async googleStart(req: Request, res: Response) {
    const query = req.query as unknown as GoogleStartQuery;
    const mobile = query.client === "mobile" && query.redirectUri && query.codeChallenge
      ? { redirectUri: query.redirectUri, codeChallenge: query.codeChallenge }
      : undefined;
    res.redirect(await googleOidcService.authorizationUrl(query.returnOrigin, query.invitationToken, mobile));
  },

  async googleCallback(req: Request, res: Response) {
    const primaryOrigin = env.PUBLIC_WEB_ORIGIN?.trim() || env.CORS_ORIGIN.split(",")[0]?.trim() || env.CORS_ORIGIN;
    let mobileRedirect: string | undefined;

    try {
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      if (!state) throw new Error("Missing Google callback parameters");
      // Read the state first: from here on a failure is reported to the client that started.
      const saved = await googleOidcService.consumeState(state);
      mobileRedirect = saved.mobile?.redirectUri;
      // The person declined on Google's screen (or Google failed): no code.
      if (!code) throw new Error(typeof req.query.error === "string" ? `Google returned ${req.query.error}` : "Missing Google authorization code");
      const exchanged = await googleOidcService.exchangeSaved(code, saved);
      const result = await authService.googleLogin(exchanged.identity, sessionContext(req), exchanged.invitationToken);

      const exchangeCode = await oauthExchangeService.create(result, { codeChallenge: saved.mobile?.codeChallenge });
      const redirectUrl = new URL(saved.mobile ? saved.mobile.redirectUri : `${exchanged.returnOrigin}/auth/oauth-callback`);
      redirectUrl.searchParams.set("code", exchangeCode);
      res.redirect(redirectUrl.toString());
    } catch (error) {
      console.error("Google login error:", error);
      if (mobileRedirect) {
        const redirectUrl = new URL(mobileRedirect);
        redirectUrl.searchParams.set("error", googleLoginErrorCode(error, req.query.error));
        res.redirect(redirectUrl.toString());
        return;
      }
      res.redirect(`${primaryOrigin}/login?error=GoogleLoginFailed`);
    }
  },
};
