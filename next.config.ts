import type { NextConfig } from "next";

const config: NextConfig = {
  typedRoutes: true,
  poweredByHeader: false,
  // The sample workspace reads these files while the app runs, so a deployed copy needs them.
  outputFileTracingIncludes: {
    "/**": ["./supabase/migrations/*.sql", "./src/db/demo/shim.sql", "./src/server/fonts/*.ttf"],
  },
  serverExternalPackages: ["@electric-sql/pglite", "@react-pdf/renderer"],
};

export default config;
