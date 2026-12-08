# Deeds of Legend Foundry 3.9.0

All 192 creatures in the core bestiary have individually framed token art from
their existing paintings. New imports and tokens placed from those imports use
Foundry’s dynamic ring. Actor sheets and portrait popouts still show the full
portrait. The plain token image also uses that portrait when you disable the ring.

Existing world Actors and placed tokens keep their current artwork and settings.
To use the new subject on an existing creature, open its Prototype Token,
enable Dynamic Ring, and set Subject Texture to the matching creature WebP in
`systems/heroes-of-legend/assets/creature-token-subjects/`. Change placed tokens
through their Token Configuration.

In Foundry 14.370, every portrait and token subject loaded from the installed package. Canvas checks covered five creature types, the Adder’s summon form and a native drop of a three-square Red Dragon.

Foundry 14.370 also installed 3.9.0 into an empty Setup and updated a separate
3.8.0 installation through the native Update button. Both used local manifest
URLs serving the verified release archives. The upgraded world kept the test
Adder’s edited name, portrait, prototype image and ring setting. Its placed token
kept its own image and ring setting through migration and reload. The fresh and
upgraded worlds each loaded the 192-creature compendium.
