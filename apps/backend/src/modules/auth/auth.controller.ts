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
  GoogleLinkInput,
} from "./dto/auth.schema.js";
import { authService } from "./auth.service.js";
import { env } from "../../config/env.js";
import { resolveLocaleFromAcceptLanguage } from "../../infrastructure/mail/transactional-mail.js";
import { oauthExchangeService } from "./oauth-exchange.service.js";
import { googleOidcService } from "./google-oidc.service.js";
import { AppError } from "../../common/exceptions/app-error.js";
import { logger } from "../../infrastructure/logger.js";
import { googleOAuthCookieName, hasGoogleOAuthBrowserBinding } from "./google-oauth-browser-binding.js";

function bindGoogleStart(res: Response, authorizationUrl: string) {
  const state = new URL(authorizationUrl).searchParams.get("state");
  if (!state) throw AppError.internal("Google sign-in state is missing");
  res.cookie(googleOAuthCookieName(state, env.NODE_ENV === "production"), state, { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 10 * 60_000 });
}
import { AcademicOnboardingOptionsSchema } from "./dto/auth.schema.js";

function sessionContext(req: Pick<Request, "get" | "ip">) {
  return { userAgent: req.get("user-agent"), ipAddress: req.ip };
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
    const result = await oauthExchangeService.consume(req.body.code);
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
    const returnOrigin = typeof req.query.returnOrigin === "string" ? req.query.returnOrigin : undefined;
    const invitationToken = typeof req.query.invitationToken === "string" ? req.query.invitationToken : undefined;
    const authorizationUrl = await googleOidcService.authorizationUrl(returnOrigin, invitationToken);
    bindGoogleStart(res, authorizationUrl);
    res.redirect(authorizationUrl);
  },

  async googleLink(req: Request<unknown, unknown, GoogleLinkInput>, res: Response) {
    if (!req.user) throw AppError.unauthorized();
    await authService.authorizeGoogleLink(req.user.sub, req.body.password);
    const authorizationUrl = await googleOidcService.authorizationUrl(req.body.returnOrigin, undefined, { userId: req.user.sub, sessionId: req.user.sessionId });
    bindGoogleStart(res, authorizationUrl);
    res.json({ success: true, data: { authorizationUrl } });
  },

  async googleCallback(req: Request, res: Response) {
    let returnOrigin = env.PUBLIC_WEB_ORIGIN?.trim() || env.CORS_ORIGIN.split(",")[0]?.trim() || env.CORS_ORIGIN;

    try {
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      if (!hasGoogleOAuthBrowserBinding(req.get("cookie"), state, env.NODE_ENV === "production")) throw new AppError(401, "GOOGLE_OAUTH_EXPIRED", "Restart Google sign-in in this browser.");
      res.clearCookie(googleOAuthCookieName(state, env.NODE_ENV === "production"), { httpOnly: true, secure: env.NODE_ENV === "production", sameSite: "lax", path: "/" });
      if (req.query.error === "access_denied") {
        if (state) returnOrigin = await googleOidcService.cancel(state);
        throw new AppError(400, "GOOGLE_OAUTH_CANCELLED", "Google sign-in was cancelled.");
      }
      if (!code || !state) throw new AppError(401, "GOOGLE_OAUTH_EXPIRED", "Start Google sign-in again.");
      const exchanged = await googleOidcService.exchange(code, state);
      returnOrigin = exchanged.returnOrigin;
      const result = exchanged.link
        ? await authService.linkGoogleIdentity(exchanged.link.userId, exchanged.link.sessionId, exchanged.identity, sessionContext(req))
        : await authService.googleLogin(exchanged.identity, sessionContext(req), exchanged.invitationToken);

      const exchangeCode = await oauthExchangeService.create(result);
      const redirectUrl = new URL(`${exchanged.returnOrigin}/auth/oauth-callback`);
      redirectUrl.searchParams.set("code", exchangeCode);
      res.redirect(redirectUrl.toString());
    } catch (error) {
      const allowed = new Set(["GOOGLE_LINK_REQUIRED", "GOOGLE_ACCOUNT_CONFLICT", "GOOGLE_OAUTH_CANCELLED", "GOOGLE_OAUTH_EXPIRED"]);
      const code = error instanceof AppError && allowed.has(error.code) ? error.code : "GOOGLE_OAUTH_FAILED";
      logger.warn({ event: "auth.google.failed", code }, "Google sign-in did not complete");
      const redirectUrl = new URL("/login", returnOrigin);
      redirectUrl.searchParams.set("error", code);
      res.redirect(redirectUrl.toString());
    }
  },
};
