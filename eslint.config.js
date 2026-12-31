import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import { defineConfig } from "eslint/config";
import ts from "typescript-eslint";

const only = (paths, message) => ({
  rules: { "no-restricted-imports": ["error", { patterns: [{ group: paths, message }] }] },
});

export default defineConfig(
  {
    ignores: [
      "dist",
      "design",
      "extension/rules.js",
      "src-tauri",
      "node_modules",
      "playwright-report",
      "test-results",
      ".claude",
      ".claude/worktrees",
      ".operatari",
      "skills",
      ".scratch",
    ],
  },
  js.configs.recommended,
  ts.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ["*.js", "scripts/*.mjs", "extension/*.js"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  hooks.configs.flat.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unsafe-type-assertion": "off",
      "@typescript-eslint/require-await": "off",
      complexity: ["error", 14],
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
    },
  },
  {
    files: ["src/domain/**"],
    ...only(
      ["@/data/*", "@/native/*", "@/work/*", "@/ui/*", "@/screens/*", "react*"],
      "src/domain is plain sums: no database, no screens.",
    ),
  },
  {
    files: ["src/data/**"],
    ...only(["@/work/*", "@/ui/*", "@/screens/*", "react*"], "src/data talks to the database and nothing above it."),
  },
  {
    files: ["src/work/**"],
    ...only(
      ["@/ui/*", "@/screens/*", "react*"],
      "src/work asks Claude and checks the answer. Screens call it, not the other way round.",
    ),
  },
  {
    files: ["src/ui/**", "src/screens/**"],
    ...only(
      ["@tauri-apps/*", "@/native/installed", "@/native/sample"],
      "Screens reach the computer through useApp().native.",
    ),
  },
  { files: ["**/*.test.*", "src/sample/data.ts"], rules: { "max-lines": "off", "no-restricted-imports": "off" } },
  {
    files: ["*.js", "scripts/*.mjs", "extension/*.js"],
    extends: [ts.configs.disableTypeChecked],
    rules: { "no-undef": "off" },
  },
);
