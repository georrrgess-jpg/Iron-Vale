# Ironvale naming guide

Every new name in the game (weapons, skins, crests, enemies, bosses, attacks, regions, missions, contracts)
follows this formula. Ids never change; only display `name` strings do.

## The formula

1. **One strong word, or two at most.** Say it out loud: if it needs a breath, cut it.
2. **Concrete over abstract.** A thing you can picture (Gaffs, Thorn, Rampart, Beacon) beats a concept (Eternal Resolve).
3. **Hard consonants, short vowels** for weapons and bosses (Ruin, Deathknell, Gnashers). Soft sounds for kind things (Beacon, Skylark).
4. **Earn the epic by tier.** Common = plain trade tool (Gaffs, Thorn). Rare = a trade plus a twist (Rampart, Beastbane). Epic/Legendary = one mythic noun (Ruin, Kingsbane-style, Deathknell, Crownfall).
5. **Names come from the place or the hero's story**, not from a template: harbor tools in Chapter 3, foundry words in Chapter 5.
6. **Bosses are an epithet or a role**: Bell Tyrant, Thornmother, The Hollow King. Never "The Ancient/Eternal/Dread X".

## Words to avoid (they read as generated)

- Stacked adjective + noun fantasy filler: Ancient, Eternal, Mystic, Arcane, Dread, Shadow, Whispering, Crimson, Ethereal.
- Interchangeable compounds: "-bringer", "-weaver", "-caller" on everything. Allow at most one per chapter.
- "of the" chains ("Blade of the Fallen Dawn"). Use a possessive or a single compound: Queen's Kiss, Oathblade.
- Generic suffixes: "-ling" for every small monster, "Crest/Pair/Edge" as a filler second word.
- Alliteration for its own sake (Scarlet Scarf).
- Anything lifted from another franchise (Kingsguard, Nightwatch).

## Quick test before shipping a name

- Fits on one line of an item card at 320 px wide.
- Not confusable with another name already in the same list.
- Could this appear in any random fantasy game? If yes, tie it to the chapter's place.
- Copy that mentions it still reads naturally ("Equip Ruin", "Ruin: +1 Attack on armor break").

## This revision (December 2026)

| Group | Old → New |
|---|---|
| Greatswords | Riftbreaker → Ruin, Bellbreaker → Deathknell, Warden's Edge → Oathblade, Mirrorbrand → Shatter |
| Twin blades | Twin Fangs → Wolffangs, Harbor Hooks → Gaffs, Slagfangs → Slagbite, Crownmaw Fangs → Gnashers, Courtly Pair → Silver Pair |
| Hammers | Anchorfall → Drowner |
| Spears | Dawnspike → Sunspear, Rosethorn Pike → Thorn, Bastion Lance → Rampart, Lantern Lance → Beacon, Tamer's Pike → Beastbane |
| Bows | Wisplight → Wisp, Glasswing → Mirage, Stormstring → Tempest |
| Skins | Kingsguard → Paladin, Duskguard → Moonsworn, Lanternguard → Sunsworn, Scarlet Scarf → Redwing, Stormfeather → Stormwing, Moonwing → Moonmoth, Ironbristle → Ironhide, Frostcoat → Snowpelt, Ashen Exile → Exile |
| Crests | Bell Crest → Tollkeeper, Briar Crest → Thornwarden, Anchor Crest → Tidecaller |
| Bosses | Duchess of Briars → Thornmother, The Dread Regent → The Hollow King |
| Regions | Crooked Ward → Ashgate, Saltgrave Docks → Saltgrave, Cinder Foundry → Foundry, Hollow Menagerie → Menagerie, Storm Belfry → Stormbell |
| Enemies | Novice Cultist → Cultist, Thornling → Bramble, Drowned Dockhand → Drowned, Gull Harrier → Gull Raider, Shard Wraith → Glasswraith, Storm Acolyte → Stormcaller, Crown Revenant → Revenant, Regent Guard → Crownguard |
| Attacks | Heavy Swing → Cleave, Crushing Anchor → Dead Weight, Molten Wave → Slag Tide, Forge Slam → Anvil Fall, Mirror Cut → Glass Cut, Echo Slash → Echo, Sealing Roar → Roar, Storm Crescendo → Thunderclap, Scepter Blow → Scepter Strike, Burning Edict → Pyre Edict, Shield Bash → Bash, Thicket Crush → Thornmaw, Meltdown → Wildfire, Grand Finale → Finale |
| Contracts | Twin Victories → Twin Wins, Steady Shield → Iron Guard, Clean Cuts → True Cuts, Double Harvest → Double Sweep, Trusted Skill → Hero's Call |

Kept on purpose (already simple and strong): Gatekeeper, Cindermaul, Kingsforge, Thunderpeal, Crownfall, Queen's Kiss,
Bell Tyrant, Anchorjaw, The Lantern Eater, Furnace King, Mirror Knight, Crownmaw, Queen of Knives, Gaolhound, Iron Peal,
Crossed Thorns, Double Tide, and all six hero names.

`scripts/rename_names.py` holds the mapping that was applied. For future renames, add rows to it, run with `--dry` first,
then apply and re-run `tsc` and `vitest`.
