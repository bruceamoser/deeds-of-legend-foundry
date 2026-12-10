const ICONS = "systems/heroes-of-legend/assets/icons/";
export const DEFAULT_SPELL_ICON = `${ICONS}spell.svg`;

// Slots 1–8, followed by advanced pages a1–a3. These describe artwork
// subjects only. Casting and resolution never use the artwork classification.
const books = {
  flame: "bolt vessel cone forge bolt wall burst ward storm burst",
  water: "bolt vessel vessel wave wing wave storm wall cone burst wave",
  earth: "knot forge wall fracture portal forge ward wall forge figure storm",
  air: "wave wing cloud cone wing bolt wing wall bolt storm",
  restoration: "pulse heal voice cleanse heal voice cleanse heal heal renewal",
  transformation: "spark wing wing mask figure eye beast wing beast mask figure",
  growth: "leaf knot vessel voice thorn leaf ward portal renewal wall portal",
  decay: "cone bolt bolt cleanse pulse fracture leaf vessel pulse skull burst",
  thought: "voice book eye voice voice knot memory memory eye eye fracture",
  emotion: "voice ward pulse pulse voice skull beast spiral voice knot pulse",
  perception: "image image mask image veil image veil cloud mask mask image",
  dreams: "moon moon voice mask spiral skull moon rune moon skull portal",
  detection: "eye vessel skull eye veil book eye book eye path eye",
  farseeing: "moon eye path path eye vessel voice eye eye voice eye",
  echoes: "book memory book eye eye book path memory book memory eye",
  portents: "bolt spark spiral eye ward spark book voice eye ward",
  spirits: "pulse skull voice spirit ward skull knot portal veil skull renewal",
  calling: "beast beast spirit beast wing beast spirit dragon wing spirit portal",
  binding: "spark voice knot rune portal knot rune knot beast wall lock",
  passage: "wing portal veil portal portal rune wall portal portal portal",
  telekinesis: "bolt hand bolt ward wing fracture hand burst wall fracture spiral",
  shaping: "forge vessel figure lock forge forge forge fracture portal wall mask",
  animation: "spark spirit knot blade figure spark spark spark spark",
  imbuement: "spark blade blade rune voice spark rune blade rune ward",
  protection: "bolt ward ward blade ward ward pulse knot burst veil wall",
  unraveling: "eye fracture rune fracture bolt memory knot spiral burst fracture rune",
  sanctuary: "ward ward veil house house rune bell burst lock house",
  seals: "rune bell lock lock voice rune rune vessel mask veil",
  channeling: "bolt transfer transfer knot transfer spark transfer transfer spark fracture knot",
};
const namedSubjects = {
  "spell-mastery:meteor-swarm": ["flame", "storm"],
  "spell-mastery:storm-of-vengeance": ["air", "storm"],
  "spell-mastery:true-resurrection": ["restoration", "renewal"],
  "spell-mastery:foresight-shared-vigil": ["portents", "eye"],
  "spell-mastery:guards-and-wards-living-citadel": ["sanctuary", "house"],
  "spell-mastery:gate-world-anchor": ["seals", "portal"],
  "spell-mastery:demiplane": ["passage", "house"],
  "spell:animation:a3": ["animation", "figure"],
  "spell-mastery:simulacrum": ["animation", "mask"],
  "spell:imbuement:imbue-spell": ["imbuement", "rune"],
};

const signatureSubjects = {
  arcanist: ["imbuement", {
    "study-the-pattern": "eye",
    "deliberate-spark": "spark",
    "leave-a-window": "portal",
    "reading-the-weave": "book",
    "open-the-circle": "rune",
    "fold-the-distance": "ward",
  }],
  intellect: ["animation", {
    "make-it-last": "rune",
    "twofold-making": "forge",
    "masterwork-bond": "knot",
  }],
  odd: ["spirits", {
    "the-bargain": "knot",
    "useful-interruption": "voice",
    "pacts-claim": "rune",
    "wrong-place-for-that": "spirit",
    "change-the-question": "portal",
    "the-price-deferred": "bell",
    "strange-but-effective": "pulse",
    "an-unexpected-exit": "veil",
  }],
  protector: ["protection", {
    "healing-hands": "heal",
    "restoring-hands": "cleanse",
    "sheltering-hands": "ward",
    "drive-back-the-circle": "burst",
  }],
  shepherd: ["restoration", {
    "gentle-return": "heal",
    "borrowed-shape": "mask",
    "careful-transfer": "transfer",
    "bring-them-near": "portal",
    "shape-of-the-wild": "beast",
    "a-hand-in-darkness": "voice",
    "restore-composure": "pulse",
    "great-shape": "figure",
  }],
  warden: ["growth", {
    "read-the-passing": "voice",
    "bring-them-through": "beast",
  }],
};

export function spellIcon(record) {
  const [, book, page] = /^spell:([a-z]+):(a?[1-8])$/.exec(record?.id ?? "") ?? [];
  const index = page?.startsWith("a") ? Number(page.slice(1)) + 7 : Number(page) - 1;
  const [school, subject] = (Object.hasOwn(namedSubjects, record?.id) ? namedSubjects[record.id] : undefined) ?? [book, (Object.hasOwn(books, book) ? books[book].split(" ")[index] : undefined)];
  if (subject) return `${ICONS}spells/${school}-${subject}.svg`;
  const [, family, component] = /^ability-signature-([a-z]+)-([a-z-]+)$/.exec(record?.id ?? "") ?? [];
  const signature = Object.hasOwn(signatureSubjects, family) && signatureSubjects[family];
  const [palette, subjects] = signature || [];
  return subjects && Object.hasOwn(subjects, component) ? `${ICONS}spells/${palette}-${subjects[component]}.svg` : DEFAULT_SPELL_ICON;
}
