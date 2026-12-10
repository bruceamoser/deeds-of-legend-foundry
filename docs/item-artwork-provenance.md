# Native artwork

Deeds of Legend packages its own inventory, action, spell, condition and default
Actor icons. Equipment and Universal abilities use the category artwork in
`static/assets/icons/`. Discipline and class signature marks retain their approved
art in `static/assets/marks/` or the Workshop assets. Published creature portraits
and tokens retain the existing creature artwork.

Spell art combines a book palette with a glyph for the effect, such as a ward,
bolt or healing pulse. `src/rules/spell-icons.mjs` assigns this artwork by catalog
identity. `scripts/content/spell-art.mjs` draws and packages the SVGs used by the
current reference pack. These choices describe artwork only.

World migration recognizes Foundry's placeholder images and the exact former
core illustration for a known catalog Item. Different images, including other
core illustrations chosen by the user, retain their current paths. Actor
migration recognizes the default silhouette and preserves custom portraits
and token textures. The former core inventory paths documented in
`foundry-core-illustrations.json` are retained as historical migration evidence.
Compendium documents come from the pack generators.
