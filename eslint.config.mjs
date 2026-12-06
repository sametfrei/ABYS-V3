import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Erişilebilirlik: eslint-config-next'in dar alt kümesine ek olarak, yoklamada
  // ihlalleri düzeltilen etkileşim/odak kuralları hata seviyesinde zorunlu.
  {
    files: ["src/**/*.tsx"],
    rules: {
      "jsx-a11y/click-events-have-key-events": "error",
      "jsx-a11y/no-static-element-interactions": "error",
      "jsx-a11y/no-noninteractive-element-interactions": "error",
      // Kaydırılabilir bölgenin klavyeyle kaydırılabilmesi için odaklanabilir `region` gerekir.
      "jsx-a11y/no-noninteractive-tabindex": ["error", { tags: [], roles: ["tabpanel", "region"] }],
      "jsx-a11y/no-autofocus": "error",
      "jsx-a11y/interactive-supports-focus": "error",
      "jsx-a11y/label-has-associated-control": "error",
      "jsx-a11y/anchor-is-valid": "error",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // `.data` is ignored by Git and may contain large temporary DB/build artifacts.
    ".data/**",
    "desktop/runtime/**",
    "dist-desktop/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
