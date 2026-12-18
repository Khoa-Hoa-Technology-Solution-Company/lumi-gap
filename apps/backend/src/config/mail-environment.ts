type MailEnvironment = {
  BREVO_SMTP_LOGIN?: string;
  BREVO_SMTP_KEY?: string;
  MAIL_FROM?: string;
  MAIL_FROM_NAME?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM?: string;
};

/** Separate relay authentication from the public sender; retain legacy SMTP variables. */
export function resolveMailEnvironment<T extends MailEnvironment>(values: T) {
  return {
    ...values,
    SMTP_USER: values.BREVO_SMTP_LOGIN || values.SMTP_USER,
    SMTP_PASS: values.BREVO_SMTP_KEY || values.SMTP_PASS,
    SMTP_FROM: values.MAIL_FROM || values.SMTP_FROM || "lienhe@lumigap.io.vn",
    MAIL_FROM_NAME: values.MAIL_FROM_NAME || "LumiGap",
  };
}
