import { codeToHtml } from "shiki"
import { BROWSER, ENV_FILE, LANGUAGES, MORE, REST } from "./examples"

/** The examples as coloured HTML, by their code. Done while building, so the browser gets no highlighter. */
export async function highlightExamples(): Promise<Record<string, string>> {
  "use cache"
  const all = [
    ENV_FILE,
    BROWSER,
    REST,
    ...MORE,
    ...LANGUAGES.flatMap((l) => [
      { code: l.install, lang: "bash" },
      ...Object.values(l.examples),
      ...(l.browser ? [l.browser] : []),
    ]),
  ]
  const entries = all.map(async ({ code, lang }) => [
    code,
    await codeToHtml(code, {
      lang,
      themes: { light: "github-light-default", dark: "github-dark-default" },
      defaultColor: false,
    }),
  ])
  return Object.fromEntries(await Promise.all(entries)) as Record<
    string,
    string
  >
}
