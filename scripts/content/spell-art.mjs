import { mkdir, writeFile } from "node:fs/promises";

const palettes = {
  flame: "#d67041", water: "#75c6e4", earth: "#c0a168", air: "#b5cce0",
  restoration: "#f1d684", transformation: "#bc87d5", growth: "#87c669", decay: "#a6b75a",
  thought: "#91b7f4", emotion: "#ee849b", perception: "#b4a0ed", dreams: "#9a9bdf",
  detection: "#e0bd70", farseeing: "#83c6ba", echoes: "#d1a287", portents: "#e8c794",
  spirits: "#a1d0ad", calling: "#76c7c0", binding: "#d99083", passage: "#80c3ed",
  telekinesis: "#97a7f7", shaping: "#e0a275", animation: "#dbb685", imbuement: "#f3d583",
  protection: "#e6c28a", unraveling: "#cf91b8", sanctuary: "#b8d6a3", seals: "#dda670",
  channeling: "#83ddd3",
};

// Center glyphs are drawn for legibility at the size of a Foundry directory icon.
const glyphs = {
  bell: "M18 38c6-3 6-10 6-15a8 8 0 0 1 16 0c0 5 0 12 6 15zM28 44q4 6 8 0",
  beast: "M19 39q0-4 6-8 7-11 14 0 6 4 6 8 0 8-13 3-13 5-13-3zM18 29l-3-5m12-3-2-7m12 7 2-7m7 15 3-5",
  blade: "M19 42 42 17l6-2-2 6-23 25M17 37l10 10m-7-4-6 6",
  bolt: "m38 13-20 21h13l-5 17 20-24H33z",
  book: "M32 20q-8-6-17-4v25q9-2 17 4 8-6 17-4V16q-9-2-17 4zm0 0v25",
  burst: "m32 12 4 12 12-5-5 11 10 5-12 4 3 11-12-6-10 6 1-12-11-3 10-6-5-10 11 5z",
  cleanse: "M32 14s-12 15-12 22a12 12 0 1 0 24 0c0-7-12-22-12-22zM26 37l4 4 8-9",
  cloud: "M19 35a7 7 0 0 1 0-14 10 10 0 0 1 19-1 8 8 0 1 1 5 15zM17 43h30m-23 6h16",
  cone: "m15 33 30-16m-30 16 32 1m-32-1 30 15m-8-28 8-3-2 8m-5 21 7 2-1-8",
  dragon: "m17 47 9-9-8-5 12-2 6-9-3-7 11 5 4 13-7-1-5 5 4 11m4-23h.1",
  eye: "M12 32q20-26 40 0-20 26-40 0zM38 32a6 6 0 1 0-12 0 6 6 0 1 0 12 0",
  figure: "M37 18a5 5 0 1 0-10 0 5 5 0 1 0 10 0m-5 7v12m-13-7 13 2 13-2M25 49l7-12 7 12",
  forge: "M13 28h38l-8 7h-9v8h10v5H20v-5h9v-8h-9zM24 19l3 3m6-8v7m9-4-4 5",
  fracture: "M14 28 22 17h20l8 11-18 21zM32 17l-6 13 10 3-4 16",
  hand: "M23 45q-7-7-9-14l4-2 7 7-2-18 5-2 3 13 2-16 5 1-1 16 5-11 4 2-4 14 6-5 3 4-10 15H26z",
  heal: "M32 46 17 33a9 9 0 1 1 15-10 9 9 0 1 1 15 10zM25 33h14m-7-6v12",
  house: "M14 31 32 15l18 16m-31-4v21h26V27M28 48V36h8v12",
  image: "M15 17h34v30H15zM16 41l10-11 7 7 5-6 10 10m-9-16h.1",
  knot: "M48 23c-12-13-20 7-25 14s-15 3-10-6 12-4 19 3 17 13 20 3c2-8-8-13-13-6",
  leaf: "M17 46c2-24 15-32 31-29-1 17-10 30-27 24m-4 5 22-20",
  lock: "M20 29h24v19H20zm4 0v-7a8 8 0 1 1 16 0v7m-8 7v5",
  mask: "M13 21q19 5 38 0l-5 18q-6 9-14 8-8 1-14-8zm6 10 8 3m18-3-8 3",
  memory: "M34 48h-9v-8h-7l4-8a13 13 0 1 1 15 10v6m-8-19 4-4 5 4-5 4z",
  moon: "M39 16A17 17 0 1 0 48 41 16 16 0 0 1 39 16zm6 8v8m-4-4h8",
  path: "m17 46 11-13 9 3 10-18m-9 3 9-3 2 9",
  portal: "M19 48V28a13 13 0 1 1 26 0v20zM26 48V28a6 6 0 1 1 12 0v20",
  pulse: "M13 34h10l5-13 7 24 5-11h11",
  renewal: "M22 47h20M32 45V21m-9 9 9-9 9 9M17 24l-4-4m34 4 4-4M32 14v-3",
  rune: "m32 14 15 10v16L32 50 17 40V24zm0 8v20m-6-6 12-8m-12 0 12 8",
  skull: "M22 41c-6-3-7-7-7-12a17 17 0 1 1 34 0c0 5-1 9-7 12v7H22zm4-11h.1m12 0h.1m-9 14v4m6-4v4",
  spark: "M32 13q1 15 18 19-17 3-18 19-2-16-18-19 16-4 18-19zm13 4v8m-4-4h8",
  spiral: "M32 34a5 5 0 1 0-6-7c-6 8 4 16 12 13 13-6 4-23-8-23-14 0-19 14-14 24 3 6 10 9 17 9",
  spirit: "M14 45q8-5 8-18a10 10 0 1 1 20 0q0 13 8 18-8 4-12-1-5 8-11 0-7 5-13 1zm13-17h.1m10 0h.1",
  storm: "M18 32a7 7 0 0 1 1-14 11 11 0 0 1 20 1 7 7 0 1 1 5 13zm16-2-8 10h9l-5 10m-9-13-5 8m31-8-5 8",
  thorn: "M15 41 48 21m-25 15-4-12 12 7m8-5-3-11 11 6m-16 9 2 13 8-18",
  transfer: "M15 24h32m-8-8 8 8-8 8M49 40H17m8-8-8 8 8 8",
  veil: "M15 25q8-8 17 0 9-8 17 0v21q-10-8-17 0-7-8-17 0zm17 0v21",
  vessel: "M27 15h10m-9 0v10l-9 12q-5 10 6 11h14q11-1 6-11l-9-12V15M23 36h18",
  voice: "M16 19h32v22H32l-9 7v-7h-7zM23 30h18",
  wall: "M15 22h34v21H15zm0 10h34M26 22v10m12 0v11",
  ward: "M32 15q8 6 16 6v9q0 12-16 19-16-7-16-19v-9q8 0 16-6zm-6 17 4 5 8-10",
  wave: "M13 37q8-1 10-9 5-16 22-11-8 2-7 10 1 7 13 7M13 44q6 4 12 0t12 0 13 0",
  wing: "M15 44q4-19 34-29-1 19-14 24zm0 0 22-16m-11 8 2-10m6 5 7 2",
};

export function renderSpellIcon(name) {
  const [book, subject] = name.split("-");
  const color = palettes[book];
  const glyph = glyphs[subject];
  if (!color || !glyph) throw new Error(`Unknown spell artwork: ${name}`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect x="1" y="1" width="62" height="62" rx="9" fill="#17232a" stroke="${color}" stroke-width="2"/>
  <path d="M7 18V7h11m28 0h11v11m0 28v11H46m-28 0H7V46" fill="none" stroke="${color}" opacity=".65"/>
  <path d="${glyph}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
</svg>\n`;
}

export async function writeSpellArt(output, documents) {
  const directory = new URL("assets/icons/spells/", output);
  await mkdir(directory, { recursive: true });
  const files = new Set(documents.map(document => document.img)
    .filter(img => img?.includes("/assets/icons/spells/"))
    .map(img => img.split("/").at(-1)));
  await Promise.all([...files].map(file => writeFile(new URL(file, directory), renderSpellIcon(file.slice(0, -4)))));
  return files.size;
}
