import next from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

const config = [
  {
    ignores: [
      ".next/**",
      "design/**",
      "next-env.d.ts",
      "playwright-report/**",
      "test-results/**",
      "extension/**",
      ".claude/**",
      "skills/**",
    ],
  },
  ...next,
  ...nextTypescript,
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "error",
      complexity: ["error", 15],
      "max-lines": ["error", { max: 320, skipBlankLines: true, skipComments: true }],
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "postgres", message: "Reach the database through asUser in src/db/client.ts." }],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.object.name='process'][object.property.name='env']",
          message: "Read settings through src/server/env.ts, so a missing one is named.",
        },
      ],
    },
  },
  {
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/db/*", "@/server/*", "@/app/*", "next/*", "react", "drizzle-orm*"],
              message: "src/domain is plain sums: no database, no framework.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["test/**", "src/server/env.ts", "src/proxy.ts", "*.config.*", "e2e/**", "scripts/**"],
    rules: { "no-restricted-syntax": "off" },
  },
  { files: ["src/db/client.ts"], rules: { "no-restricted-imports": "off" } },
  { files: ["src/db/schema.ts", "src/db/demo/sample.ts", "src/db/rules.test.ts"], rules: { "max-lines": "off" } },
];

export default config;
