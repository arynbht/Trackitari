import type { NextConfig } from "next";

const config: NextConfig = {
  typedRoutes: true,
  poweredByHeader: false,
  // The sample workspace reads these files while the app runs, so a deployed copy needs them.
  outputFileTracingIncludes: { "/**": ["./supabase/migrations/*.sql", "./src/db/demo/shim.sql"] },
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default config;
