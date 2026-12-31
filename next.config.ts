import type { NextConfig } from "next";

const config: NextConfig = {
  typedRoutes: true,
  poweredByHeader: false,
  // An import sends its rows in one go, and Next stops at 1 MB unless told otherwise.
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // The sample workspace reads these files while the app runs, so a deployed copy needs them.
  outputFileTracingIncludes: {
    "/**": ["./supabase/migrations/*.sql", "./src/db/demo/shim.sql", "./src/server/fonts/*.ttf"],
  },
  serverExternalPackages: ["@electric-sql/pglite", "@react-pdf/renderer"],
};

export default config;
