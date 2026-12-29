import * as DateTime from "effect/DateTime";

/** Markup that is already safe to send. Everything else is escaped when interpolated. */
export class Html {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
}

type Interpolation = Html | string | number | false | null | ReadonlyArray<Html>;

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const render = (value: Interpolation): string => {
  if (value instanceof Html) return value.value;
  if (typeof value === "string") return value.replaceAll(/[&<>"']/g, (char) => ESCAPES[char] ?? "");
  if (typeof value === "number") return String(value);
  return value ? value.map((item) => item.value).join("") : "";
};

export const html = (strings: TemplateStringsArray, ...values: ReadonlyArray<Interpolation>) =>
  new Html(
    strings.reduce((markup, string, index) => {
      const value = values[index - 1];
      return markup + (value === undefined ? "" : render(value)) + string;
    }),
  );

/** The same tag under the name the formatter knows. */
export const css = html;

type Mark = "working" | "problems" | "down" | "clear" | "unknown";

// Shape as well as color tells the states apart.
const MARKS: Record<Mark, Html> = {
  working: html`<circle cx="10" cy="10" r="9.5" fill="currentColor" /><path
      class="cut"
      d="m5.8 10.4 2.8 2.8 5.6-6"
    />`,
  problems: html`<path d="M10 .6 19.8 18.6H.2z" fill="currentColor" /><path
      class="cut"
      d="M10 7v5.2M10 15v.2"
    />`,
  down: html`<path d="M6.1.6h7.8l5.5 5.5v7.8l-5.5 5.5H6.1L.6 13.9V6.1z" fill="currentColor" /><path
      class="cut"
      d="m6.6 6.6 6.8 6.8m0-6.8-6.8 6.8"
    />`,
  clear: html`<circle class="line" cx="10" cy="10" r="8.6" /><path
      class="line"
      d="m6.2 10.3 2.6 2.6 5-5.4"
    />`,
  unknown: html`<circle class="line" cx="10" cy="10" r="8.6" stroke-dasharray="3.4 2.6" /><path
      class="line"
      d="M7.6 7.8c.2-3 5-2.8 4.8 0-.1 1.7-2.4 1.8-2.4 3.5M10 14.2v.2"
    />`,
};

export const mark = (name: Mark) =>
  html`<svg class="mark ${name}" viewBox="0 0 20 20" aria-hidden="true">${MARKS[name]}</svg>`;

const T3_PATH =
  "M26.2 48.6C36 40.6 49 37 62.728 37C76.456 37 89.456 40.6 99.256 48.6C101.656 50.6 101.956 54 99.956 56.2C98.156 58.2 95.156 58.4 92.956 56.9C84.056 51 73.656 48.4 62.728 48.4C51.8 48.4 41.4 51 32.5 56.9C30.3 58.4 27.3 58.2 25.5 56.2C23.5 54 23.8 50.6 26.2 48.6ZM36.6 58.2C44.6 53.4 53.4 51.2 62.728 51.2C72.056 51.2 80.856 53.4 88.856 58.2C90.4 59.2 90.6 60.4 89.4 62L66.4 92.1C64.5 94.58 60.956 94.58 59.056 92.1L36.056 62C34.856 60.4 35.056 59.2 36.6 58.2ZM55.9 64C55.9 61.073 53.527 58.7 50.6 58.7C47.673 58.7 45.3 61.073 45.3 64C45.3 66.927 47.673 69.3 50.6 69.3C53.527 69.3 55.9 66.927 55.9 64ZM81.7 63.4C81.7 60.473 79.327 58.1 76.4 58.1C73.473 58.1 71.1 60.473 71.1 63.4C71.1 66.327 73.473 68.7 76.4 68.7C79.327 68.7 81.7 66.327 81.7 63.4ZM69.3 80.6C69.3 78.004 67.196 75.9 64.6 75.9C62.004 75.9 59.9 78.004 59.9 80.6C59.9 83.196 62.004 85.3 64.6 85.3C67.196 85.3 69.3 83.196 69.3 80.6ZM57.476 70.177C63.002 72.016 68.154 68.796 68.924 63.023C63.398 61.184 58.246 64.404 57.476 70.177Z";

const WORDMARK = html`<svg viewBox="15.5309 37 94.3941 56.96" aria-hidden="true">
  <path fill="currentColor" d="${T3_PATH}" />
</svg>`;

/** `assets/prod/logo.svg`, inline because the page may load nothing else. */
const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="10"/><path fill="#fff" d="${T3_PATH}"/></svg>`,
)}`;

const STYLE = css`
  * {
    box-sizing: border-box;
  }
  :root {
    color-scheme: dark;
  }
  body {
    margin: 0;
    background: #000;
    color: #f5f5f5;
    font:
      400 16px/1.55 -apple-system,
      BlinkMacSystemFont,
      "Segoe UI",
      Inter,
      system-ui,
      sans-serif;
  }
  main {
    max-width: 680px;
    margin: 0 auto;
    padding: 32px 20px 72px;
  }
  h1,
  h2,
  h3,
  p,
  ul,
  dl {
    margin: 0;
  }
  a {
    color: inherit;
    text-underline-offset: 3px;
  }
  :focus-visible {
    outline: 2px solid #fff;
    outline-offset: 3px;
    border-radius: 4px;
  }
  .brand {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 18px;
    line-height: 1.2;
    font-weight: 500;
    letter-spacing: -0.015em;
  }
  .brand svg {
    height: 13px;
  }
  .mark {
    width: 1em;
    height: 1em;
    flex: none;
    margin-top: 0.08em;
  }
  .mark path,
  .mark circle {
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .cut,
  .line {
    fill: none;
    stroke: var(--cut, #000);
    stroke-width: 2.2;
  }
  .line {
    stroke: currentColor;
    stroke-width: 2;
  }
  .mark.working {
    color: #0aac23;
  }
  .mark.problems {
    color: #fbb315;
  }
  .mark.down {
    color: #dc3c3d;
  }
  .mark.clear,
  .mark.unknown {
    color: #a3a3a3;
  }
  .now {
    display: flex;
    gap: 14px;
    align-items: flex-start;
    font-size: clamp(26px, 6vw, 36px);
    line-height: 1.15;
    font-weight: 700;
    letter-spacing: -0.025em;
    text-wrap: balance;
    overflow-wrap: anywhere;
  }
  .incident {
    margin-top: 44px;
  }
  .quiet {
    margin-top: 8px;
    font-size: 14px;
    color: #a3a3a3;
  }
  .log {
    margin-top: 10px;
  }
  .log div {
    display: grid;
    grid-template-columns: 84px 1fr;
    gap: 12px;
    padding: 11px 0;
    border-top: 1px solid #262626;
  }
  .log dt {
    color: #a3a3a3;
    font-variant-numeric: tabular-nums;
  }
  .log dd {
    margin: 0;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }
  footer {
    margin-top: 56px;
    color: #a3a3a3;
    font-size: 14px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 20px;
  }
`;

export const page = (input: {
  readonly title: string;
  readonly head?: Html;
  readonly body: Html;
}): string =>
  html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${input.title}</title>
        <link rel="icon" href="${FAVICON}" />
        <style>
          ${STYLE}
        </style>
        ${input.head ?? null}
      </head>
      <body>
        <main>
          <div class="brand" role="img" aria-label="T3 Code Status">
            ${WORDMARK}<span>Code Status</span>
          </div>
          ${input.body}
        </main>
      </body>
    </html> `.value;

const CONTENT_SECURITY_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; frame-ancestors 'none'";

export const pageHeaders = (formAction: "'none'" | "'self'") => ({
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": `${CONTENT_SECURITY_POLICY}; form-action ${formAction}`,
  "x-content-type-options": "nosniff",
  // Under "no-referrer" browsers send `Origin: null` with our own forms, which the admin refuses.
  "referrer-policy": "same-origin",
});

/** `21:06`, in UTC. */
export const clock = (at: number) =>
  DateTime.formatUtc(DateTime.makeUnsafe(at), {
    locale: "en-GB",
    hour: "2-digit",
    minute: "2-digit",
  });

/** `27 Dec 2026`, in UTC. */
export const day = (at: number) =>
  DateTime.formatUtc(DateTime.makeUnsafe(at), {
    locale: "en-GB",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** The time alone for today, the day and time otherwise. */
export const moment = (at: number, now: number) =>
  day(at) === day(now) ? clock(at) : `${day(at)}, ${clock(at)}`;
