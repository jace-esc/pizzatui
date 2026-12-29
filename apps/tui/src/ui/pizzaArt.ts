import { RGBA } from "@opentui/core";

/** Neighboring cells with the same colors. */
export interface ArtSpan {
  readonly text: string;
  readonly fg?: RGBA;
  readonly bg?: RGBA;
}
export type Art = ReadonlyArray<ReadonlyArray<ArtSpan>>;

// Each ink also has a tone, so the art still reads without color: a filled cell prints its tone
// character with one color in front and behind. Where two inks share a cell, the first is drawn.
const INKS = {
  k: { color: RGBA.fromIndex(235), tone: "█" },
  c: { color: RGBA.fromIndex(130), tone: "█" },
  r: { color: RGBA.fromIndex(160), tone: "█" },
  g: { color: RGBA.fromIndex(71), tone: "▓" },
  b: { color: RGBA.fromIndex(160), tone: "▇" },
  y: { color: RGBA.fromIndex(214), tone: "▒" },
  d: { color: RGBA.fromIndex(235), tone: " " },
};
type Ink = keyof typeof INKS;
const ORDER = Object.keys(INKS) as Ink[];

/** Two pixels share a cell, one above the other. */
class Pixels {
  readonly #pixels: (Ink | undefined)[][];
  constructor(width: number, height: number) {
    this.#pixels = Array.from({ length: height }, () =>
      Array<Ink | undefined>(width).fill(undefined),
    );
  }

  map(paint: (x: number, y: number, now: Ink | undefined) => Ink | undefined) {
    for (const [y, row] of this.#pixels.entries()) {
      for (const [x, now] of row.entries()) row[x] = paint(x, y, now) ?? now;
    }
  }

  stamp(left: number, top: number, rows: ReadonlyArray<string>) {
    for (const [y, row] of rows.entries()) {
      for (const [x, ink] of [...row].entries()) {
        const target = this.#pixels[top + y];
        if (ink !== " " && target && left + x < target.length) target[left + x] = ink as Ink;
      }
    }
  }

  toArt(): Art {
    const lines: ArtSpan[][] = [];
    for (let y = 0; y < this.#pixels.length; y += 2) {
      const line: ArtSpan[] = [];
      for (const [x, above] of (this.#pixels[y] ?? []).entries()) {
        const cell = toCell(above, this.#pixels[y + 1]?.[x], x, y);
        const last = line.at(-1);
        if (last && last.fg === cell.fg && last.bg === cell.bg) {
          line[line.length - 1] = { ...last, text: last.text + cell.text };
        } else {
          line.push(cell);
        }
      }
      lines.push(line);
    }
    return lines;
  }
}

function toCell(above: Ink | undefined, below: Ink | undefined, x: number, y: number): ArtSpan {
  if (!above && !below) return { text: " " };
  if (!below) return { text: "▀", fg: INKS[above!].color };
  if (!above) return { text: "▄", fg: INKS[below].color };
  if (above === below) {
    const { color, tone } = INKS[above];
    // Bricks leave their joints open.
    if (above === "b") return { text: (x + (y % 4) * 1.5) % 6 === 5 ? "▊" : tone, fg: color };
    return { text: tone, fg: color, bg: color };
  }
  return ORDER.indexOf(above) < ORDER.indexOf(below)
    ? { text: "▀", fg: INKS[above].color, bg: INKS[below].color }
    : { text: "▄", fg: INKS[below].color, bg: INKS[above].color };
}

const PEPPERONI = [" rrr ", "rrrrr", "rrrrr", " rrr "];
const BASIL = ["gg", "gg"];

/** Letters under melting cheese. The A is a slice standing on its crust. */
export const banner = (): Art => {
  const art = new Pixels(74, 18);
  const bar = "rrrrrrrrrrrr";
  const end = "rrrrrrrrrrr ";
  const stem = Array<string>(4).fill("rrrr");
  const bowl = Array<string>(4).fill("rrrr    rrrr");
  const diagonal = Array.from({ length: 8 }, (_, step) => `${" ".repeat(7 - step)}rrrrr`);
  const bars = [bar, bar, bar, bar];
  const z = [...bars, ...diagonal, ...bars];
  art.stamp(0, 0, [end, bar, bar, bar, ...bowl, bar, bar, bar, end, ...stem]);
  art.stamp(14, 0, [...stem, ...stem, ...stem, ...stem]);
  art.stamp(20, 0, z);
  art.stamp(34, 0, z);
  // How far the cheese has run down in each column.
  const melt = [
    ...[6, 10, 10, 6, 4, 6, 6, 4, 4, 8, 8, 5, 0, 0, 6, 12, 12, 6, 0, 0, 4, 8, 8],
    ...[4, 4, 4, 6, 6, 4, 4, 5, 4, 0, 0, 4, 4, 6, 6, 4, 4, 10, 10, 4, 4, 6, 4],
  ];
  art.map((x, y, now) => (y < (melt[x] ?? 0) && (now === "r" || y >= 4) ? "y" : undefined));
  art.map((x, y) => {
    const dx = Math.abs(x - 60);
    const dy = y + 0.5;
    const radius = Math.hypot(dx, dy);
    if (dx > dy * 0.68 + 0.6 || radius > 17.9) return undefined;
    return radius > 15 ? "c" : "y";
  });
  for (const [x, y] of [
    [58, 4],
    [54, 10],
    [61, 10],
  ] as const)
    art.stamp(x, y, PEPPERONI);
  art.stamp(59, 10, BASIL);
  return art.toArt();
};

/** A slice with a face. */
export const mascot = (): Art => {
  const art = new Pixels(19, 14);
  art.stamp(0, 0, [
    "    ccccccccccc    ",
    "  ccccccccccccccc  ",
    " ccccccccccccccccc ",
    " cccyyyyyyyyyyyccc ",
    "  yyykkyyyyykkyyy  ",
    "  yyykkyyyyykkyyy  ",
    "   yyyyykykyyyyy   ",
    "   yyyyyykyyyyyy   ",
    "    yggyyyrrryy    ",
    "    yggyyrrrrry    ",
    "     yyyyrrrry     ",
    "      yyyyrrr      ",
    "       yyyyy       ",
    "         y         ",
  ]);
  return art.toArt();
};

/** A pizza from above, with one slice on its way out. */
export const wholePizza = (): Art => {
  const art = new Pixels(40, 32);
  const sliceFrom = (7 * Math.PI) / 4;
  const disc = (centerX: number, centerY: number, slice: boolean) =>
    art.map((x, y) => {
      const dx = x + 0.5 - centerX;
      const dy = y + 0.5 - centerY;
      const radius = Math.hypot(dx, dy);
      const angle = (Math.atan2(dy, dx) + 2 * Math.PI) % (2 * Math.PI);
      if (radius > 15.9 || angle >= sliceFrom !== slice) return undefined;
      return radius > 13.3 ? "c" : "y";
    });
  disc(16, 16, false);
  disc(22, 14, true);
  const pepperoni: ReadonlyArray<readonly [number, number]> = [
    [9, 4],
    [17, 6],
    [4, 10],
    [11, 12],
    [4, 18],
    [9, 24],
    [14, 18],
    [18, 24],
    [22, 18],
    [28, 8],
  ];
  for (const [x, y] of pepperoni) art.stamp(x, y, PEPPERONI);
  for (const [x, y] of [
    [15, 4],
    [10, 10],
    [10, 20],
    [16, 24],
    [20, 20],
  ] as const) {
    art.stamp(x, y, BASIL);
  }
  return art.toArt();
};

/** A wood-fired oven with a pizza inside. */
export const oven = (): Art => {
  const art = new Pixels(37, 32);
  art.map((x, y) => {
    const dx = Math.abs(x - 18);
    const within = (radiusX: number, radiusY: number) =>
      Math.hypot(dx / radiusX, (26 - y) / radiusY) <= 1;
    if (y >= 28) return dx <= 17 ? "b" : undefined;
    if (y >= 26) return "c";
    if (within(11.4, 14.4)) return "d";
    if (within(13.4, 16.6)) return "c";
    if (within(17.6, 22.4)) return "b";
    return dx <= 3 && y < 8 ? (y < 2 ? "c" : "b") : undefined;
  });
  art.stamp(9, 14, [
    "       y          ",
    "       yy    y    ",
    "   y  yyy    yy   ",
    "   yy yryy  yyy   ",
    "  yyyyyrryy yryy  ",
    "  yryyrrryyyyrry  ",
    "  yrrrrrrryyrrry  ",
  ]);
  art.stamp(9, 21, [
    "   ccccccccccccc   ",
    " ccyyyrryyyyyyyycc ",
    "ccyyyyrryyyrryyyycc",
    " ccyyyyyyyyrryyycc ",
    "   ccccccccccccc   ",
  ]);
  return art.toArt();
};
