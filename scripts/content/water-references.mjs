import { WATER_FLASK_MAXIMUM } from "../../src/rules/inventory.mjs";

const maximum = `d${WATER_FLASK_MAXIMUM}`;
const flaskRules = `**Supply die:** ${maximum}.

A full flask holds ${maximum} water. At the end of a travel day, roll once for each person who drank from it. A 1 steps ${maximum} down to d4 or empties a d4 flask. The last of the water still covers that day. An accessible source of safe water refills the flask to ${maximum}. An empty flask still has Bulk 1.`;

export function wildHarvestSupplyCaps(text) {
  return text.replace(/(Raise one Food Bundle or Water Flask of the chosen type by 1\/2\/3 supply die steps|Wild Harvest raises the supply by 2\/3\/4 steps), maximum d8\./g,
    (_, procedure) => `${procedure}, up to d8 for food or ${maximum} for water.`);
}

export function waterSupplyReference(markdown, path) {
  if (path === "design/equipment/water-flask.md") {
    return markdown.replace(/(?:\*\*Supply die:\*\*[^\n]*\n\nA full flask starts[^\n]*|Includes a filled reusable container[^\n]*)/, flaskRules);
  }
  if (path === "design/market.md") {
    return markdown
      .replace(/(\| \[Water Flask\]\(equipment\/water-flask\.md\) \| 3 \| )[^|\n]+/, (_, start) => `${start}${maximum} drinking water; check per person-day `)
      .replace(/Refill a flask to d8 from a safe water source for free\.|Fresh safe water can refill its flask freely;/,
        original => original.startsWith("Refill")
          ? `Refill a flask to ${maximum} from a safe water source for free.`
          : `Refill a flask to ${maximum} from a safe water source for free;`);
  }
  if (path === "design/player-book/manuscript/10-equipment.md") {
    return markdown.replace(/water\s+each time you drink, food for each person-day consumed,/, "water and food for each person-day consumed,");
  }
  if (path === "design/da-book/manuscript/07-treasure-and-rewards.md") {
    return markdown.replace(
      /A full Water Flask starts at d8\. Check it each time the hero drinks\. A safe\s+source refills it to d8\. A hero using Wild Harvest takes a Main Action that\s+lasts 1 hour\. Establish where they search and which supplies they can replenish\s+before the roll\. At the end of the hour, apply the rolled steps up to d8 for\s+each affected bundle or flask\./,
      `At the end of each travel day, check food and water once for each person who used them. A full Water Flask starts at ${maximum}. A safe source refills it to ${maximum}. A hero using Wild Harvest takes a Main Action that
lasts 1 hour. Establish where they search and which supplies they can replenish
before the roll. At the end of the hour, apply the rolled steps up to d8 for a Food Bundle or ${maximum} for a Water Flask.`);
  }
  if (path === "design/disciplines/wilderness.md" || path.startsWith("design/characters/"))
    return wildHarvestSupplyCaps(markdown);
  return markdown;
}
