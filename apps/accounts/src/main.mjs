import { createAccountServer } from "./server.mjs";
const env = process.env;
const service = await createAccountServer({
  host: env.OSP_ACCOUNTS_HOST || "127.0.0.1",
  port: Number(env.OSP_ACCOUNTS_PORT || 8791),
  webOrigin: env.OSP_ACCOUNTS_WEB_ORIGIN || "https://opensocial.online",
  publicOrigin:
    env.OSP_ACCOUNTS_PUBLIC_ORIGIN || "https://accounts.opensocial.online",
  dataDir: env.OSP_ACCOUNTS_DATA_DIR || "./data/accounts",
  masterKey: env.OSP_ACCOUNTS_MASTER_KEY,
  googleClientId: env.OSP_ACCOUNTS_GOOGLE_CLIENT_ID || "",
  xClientId: env.OSP_ACCOUNTS_X_CLIENT_ID || "",
  xClientSecret: env.OSP_ACCOUNTS_X_CLIENT_SECRET || "",
  facebookAppId: env.OSP_ACCOUNTS_FACEBOOK_APP_ID || "",
  facebookAppSecret: env.OSP_ACCOUNTS_FACEBOOK_APP_SECRET || "",
  metamaskEnabled: env.OSP_ACCOUNTS_METAMASK_ENABLED !== "false",
  smtpUrl: env.OSP_ACCOUNTS_SMTP_URL || "",
  mailFrom: env.OSP_ACCOUNTS_MAIL_FROM || "",
  secureCookies: env.OSP_ACCOUNTS_INSECURE_LOCAL !== "true",
  trustProxy: env.OSP_ACCOUNTS_TRUST_PROXY === "1",
});
service.server.listen(service.config.port, service.config.host, () =>
  console.log(
    `[accounts] listening on ${service.config.host}:${service.config.port}`
  )
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () => {
    void service.close().then(() => process.exit(0));
  });
