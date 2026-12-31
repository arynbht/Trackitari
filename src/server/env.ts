import "server-only";

/** Every setting the app reads, in one place. A missing one is named, at the moment it is needed. */
function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

const demo = process.env.TRACKITARI_DEMO === "1";
if (demo && process.env.DATABASE_URL) {
  throw new Error("TRACKITARI_DEMO signs everyone in as a sample person. Unset it to use a real database.");
}

export const env = {
  demo,
  get databaseUrl() {
    return need("DATABASE_URL");
  },
  get supabaseUrl() {
    return need("NEXT_PUBLIC_SUPABASE_URL");
  },
  get supabaseKey() {
    return need("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  },
  get appUrl() {
    return demo ? `http://localhost:${process.env.PORT ?? 3000}` : need("APP_URL");
  },
  get cronSecret() {
    return need("CRON_SECRET");
  },
  get resendKey() {
    return need("RESEND_API_KEY");
  },
  get mailFrom() {
    return need("MAIL_FROM");
  },
  /** Null until the GitHub App is made. Suggestions from commits need it. */
  get github() {
    if (!process.env.GITHUB_APP_ID) return null;
    return {
      appId: process.env.GITHUB_APP_ID,
      slug: need("GITHUB_APP_SLUG"),
      clientId: need("GITHUB_APP_CLIENT_ID"),
      clientSecret: need("GITHUB_APP_CLIENT_SECRET"),
      // Hosts keep a key on one line, with its line breaks written out.
      privateKey: need("GITHUB_APP_PRIVATE_KEY").replaceAll("\\n", "\n"),
      webhookSecret: need("GITHUB_APP_WEBHOOK_SECRET"),
    };
  },
  /** Null until a key is added. Notes from commits need it. */
  get claude() {
    if (!process.env.ANTHROPIC_API_KEY) return null;
    return { key: process.env.ANTHROPIC_API_KEY, model: need("CLAUDE_MODEL") };
  },
  /** Null until receipts can come in by email. `domain` is the one Resend takes email for. */
  get receipts() {
    if (!process.env.RECEIPTS_DOMAIN) return null;
    return {
      domain: process.env.RECEIPTS_DOMAIN.toLowerCase(),
      webhookSecret: need("RESEND_WEBHOOK_SECRET"),
      resendKey: need("RESEND_API_KEY"),
    };
  },
  /** Null until card payments are set up. The app works without them. */
  get stripe() {
    if (!process.env.STRIPE_SECRET_KEY) return null;
    return {
      secretKey: process.env.STRIPE_SECRET_KEY,
      webhookSecret: need("STRIPE_WEBHOOK_SECRET"),
      workspaceId: need("STRIPE_WORKSPACE_ID"),
    };
  },
};
