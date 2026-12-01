# python3 tools/restoration-flags.py out/ecl.txt   (after: npm run tools -- disasm)
#
# Every read and write of the council's commission table (ECL globals 0x4aa6 + N) in the disassembled
# ECL scripts, by area (an ECL block number is its area). Used for docs/design/phlan-restoration.md (#401).
import json, re, sys
names = {a['id']: a['label'] for a in json.load(open('src/maps/geography-model.json'))['areas']}
comm = {0:'Norris bonus',1:'Sokal Keep',2:'Temple area',3:'Bivant rescue',4:'records:discourses',5:'records:descriptions',6:'records:maps',7:'records:histories',8:'records:records',9:'records:small',10:'Podal Plaza auction',11:'Graveyard',12:'Kovel Mansion',13:'Stojanow river',14:'Zhentil packet',15:'Lizardmen',16:'Kobolds',17:'Nomads',18:'Cadorna payment',19:'Stojanow Gate',20:'Valjevo Castle (Tyranthraxus)',21:'Slums',22:'(unused)',23:'Temple of Bane keep-all',24:'Cadorna traitor offer',25:'Cadorna passing'}
block=None; rows={}
for line in open(sys.argv[1]):
    m=re.match(r'; (ECL\d)\.DAX block (\d+)',line)
    if m: block=(m.group(1),int(m.group(2))); continue
    for g in re.findall(r'mem 0x(4a[a-b][0-9a-f])',line):
        n=int(g,16)-0x4aa6
        if 0<=n<26:
            op=line.split()[1] if len(line.split())>1 else ''
            kind='write' if re.match(r'^\w+\s+(SAVE|ADD|SUBTRACT|SAVE TABLE)',line) and line.rstrip().endswith('0x'+g) else 'read'
            rows.setdefault(n,[]).append((block,kind,line.strip()[:110]))
for n in sorted(rows):
    print(f'## {n} 0x{0x4aa6+n:04x} {comm[n]}')
    for (f,b),kind,l in rows[n]:
        print(f'  {f}#{b:<2} {names.get(b,"?")[:26]:26} {kind:5} {l}')
