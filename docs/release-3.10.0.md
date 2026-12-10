# Deeds of Legend Foundry 3.10.0

Open an editable world creature or NPC. In **Deeds of Legend Abilities → Spells**, drag a spell onto the sheet. It now appears under **Spells**. Select its name to read the rules. Dropping the same source again keeps the existing copy. Removing a spell from the sheet leaves the compendium entry intact.

The DA can use **Edit SP** to set the creature’s reserve. Adding a spell leaves the reserve unchanged. **Cast** posts the spell to chat. A paid spell waits for the DA to confirm payment or interrupt casting. A spell with several listed costs asks which to use. **Post rules** displays the printed procedure when the cost needs a ruling. These controls also work on an NPC with a hidden combat profile.

Spells now have artwork keyed to their spellbook and purpose. The system also supplies art for default Actors, equipment, abilities, conditions and pack covers. It replaces recognized former defaults on existing Items and keeps custom artwork.

In Foundry 14.370, a DA dropped Burning Hands and Fire Bolt onto a creature, a Svellheim NPC with a combat profile and an NPC with its combat profile hidden. All three opened the spell, cast Fire Bolt without spending SP, paid 1 SP for Burning Hands, and removed the embedded spell. A second client received the settled spell in chat. The creature retained both spells after a reload.

The native spell regression runs with `node scripts/check-creature-spells.mjs` against an isolated local world. Set `HOL_TEST_URL`, `HOL_TEST_PLAYER`, `HOL_TEST_ALLOW_WRITES=1` and `HOL_TEST_ISOLATED_WORLD=1`. The optional Svellheim module exercises Kaelen’s NPC sheet.
