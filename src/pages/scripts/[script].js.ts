import type { APIRoute, GetStaticPaths } from "astro";
import { ModuleKind, ScriptTarget, transpileModule } from "typescript";
import analytics from "../../scripts/analytics.ts?raw";
import cvPrint from "../../scripts/cv-print.ts?raw";

export const getStaticPaths: GetStaticPaths = () => [
  { params: { script: "analytics" }, props: { source: analytics } },
  { params: { script: "cv-print" }, props: { source: cvPrint } },
];

// The standalone HTML pages load these classic scripts from stable URLs.
export const GET: APIRoute<{ source: string }> = ({ props: { source } }) => {
  const { outputText } = transpileModule(source, {
    compilerOptions: { module: ModuleKind.None, target: ScriptTarget.ES2020 },
  });

  return new Response(outputText, {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
};
