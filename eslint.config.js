import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import jsxA11y from "eslint-plugin-jsx-a11y";

export default tseslint.config(
  { ignores: ["out/**", "dist/**", "release/**", "drizzle/**", ".scratch/**", "native/.build/**", "native/libmpv-mac/out/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  // Config and script files are outside the app's tsconfigs; the type-aware
  // rules have no program for them.
  { files: ["**/*.js", "**/*.mjs"], extends: [tseslint.configs.disableTypeChecked] },
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    extends: [jsxA11y.flatConfigs.recommended],
    plugins: { "react-hooks": reactHooks, "react-refresh": reactRefresh },
    rules: {
      // One by one, not the preset: since version 7 it brings the React Compiler's rules, and this app does not use it.
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // The ones from before 2026-12-29 are counted in eslint-suppressions.json; a new one is an error.
      "react-hooks/set-state-in-effect": "error",
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      // Off for the whole renderer, not suppressed per site: every `<video>`
      // and `<audio>` here plays a file the operator picked off their own
      // disk seconds earlier. There is no caption track to attach and no
      // place one could come from, so the rule can only ever be noise.
      "jsx-a11y/media-has-caption": "off",
    },
  },
  // The conventions of CLAUDE.md that a machine can hold. Each message says what to do instead.
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: "Pass the text in segments ({ text, match }[]) and render them: it can come from a file the user imported.",
        },
      ],
    },
  },
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["**/main/**", "electron", "node:*"], message: "The renderer has no Node or Electron: add a channel to @shared/ipc/contract and call it through lib/api." },
          ],
        },
      ],
    },
  },
  {
    files: ["src/main/**/*.ts", "src/preload/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: ["@renderer/*", "**/renderer/src/**"], message: "Main and preload don't import from the renderer: what both need lives in src/shared." }] },
      ],
    },
  },
  {
    files: ["src/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@renderer/*", "**/renderer/**", "**/main/**", "electron", "node:*"], message: "src/shared runs on both sides: it depends on neither, nor on Node or Electron." },
          ],
        },
      ],
    },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
);
