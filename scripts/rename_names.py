#!/usr/bin/env python3
"""One-shot display-name rename (ids never change). Usage: python3 -I scripts/rename_names.py [--dry]"""
import re, sys, pathlib
M = {
 # weapons
 'Riftbreaker':'Ruin','Bellbreaker':'Deathknell',"Warden's Edge":'Oathblade','Mirrorbrand':'Shatter',
 'Twin Fangs':'Wolffangs','Harbor Hooks':'Gaffs','Slagfangs':'Slagbite','Crownmaw Fangs':'Gnashers','Courtly Pair':'Silver Pair',
 'Anchorfall':'Drowner','Dawnspike':'Sunspear','Rosethorn Pike':'Thorn','Bastion Lance':'Rampart','Lantern Lance':'Beacon',"Tamer's Pike":'Beastbane',
 'Wisplight':'Wisp','Glasswing':'Mirage','Stormstring':'Tempest',
 # skins & crests
 'Kingsguard':'Paladin','Duskguard':'Moonsworn','Lanternguard':'Sunsworn','Scarlet Scarf':'Redwing','Stormfeather':'Stormwing',
 'Moonwing':'Moonmoth','Ironbristle':'Ironhide','Frostcoat':'Snowpelt','Ashen Exile':'Exile',
 'Bell Crest':'Tollkeeper','Briar Crest':'Thornwarden','Anchor Crest':'Tidecaller',
 # bosses / regions
 'Duchess of Briars':'Thornmother',"Duchess's Terrace":"Thornmother's Terrace",'The Dread Regent':'The Hollow King','Dread Regent':'Hollow King',
 'Crooked Ward':'Ashgate','Saltgrave Docks':'Saltgrave','Cinder Foundry':'Foundry','Hollow Menagerie':'Menagerie','Storm Belfry':'Stormbell',
 # enemies
 'Novice Cultist':'Cultist','Thornling':'Bramble','Drowned Dockhand':'Drowned','Gull Harrier':'Gull Raider','Shard Wraith':'Glasswraith',
 'Storm Acolyte':'Stormcaller','Crown Revenant':'Revenant','Regent Guard':'Crownguard',
 # attacks / phases
 'Heavy Swing':'Cleave','Crushing Anchor':'Dead Weight','Molten Wave':'Slag Tide','Forge Slam':'Anvil Fall','Mirror Cut':'Glass Cut',
 'Echo Slash':'Echo','Sealing Roar':'Roar','Storm Crescendo':'Thunderclap','Scepter Blow':'Scepter Strike','Burning Edict':'Pyre Edict',
 'Shield Bash':'Bash','Thicket Crush':'Thornmaw','Meltdown':'Wildfire','Grand Finale':'Finale',
 # contracts
 'Twin Victories':'Twin Wins','Steady Shield':'Iron Guard','Clean Cuts':'True Cuts','Double Harvest':'Double Sweep','Trusted Skill':"Hero's Call",
}
pat = re.compile(r'(?<![A-Za-z_])(' + '|'.join(re.escape(k) for k in sorted(M, key=len, reverse=True)) + r')(?![A-Za-z_])')
roots = ['src','tests','scripts','art','docs/COPY_INVENTORY.md']
skip = {'rename_names.py'}
dry = '--dry' in sys.argv; n = 0
for r in roots:
    p = pathlib.Path(r)
    files = [p] if p.is_file() else [f for f in p.rglob('*') if f.is_file()] if p.exists() else []
    for f in files:
        if f.name in skip or f.suffix not in ('.ts','.css','.cjs','.js','.py','.md','.json','.html','.txt'): continue
        try: s = f.read_text()
        except Exception: continue
        t, c = pat.subn(lambda m: M[m.group(1)], s)
        if c:
            n += c; print(f'{c:4d} {f}')
            if not dry: f.write_text(t)
print('total', n, '(dry)' if dry else '')
