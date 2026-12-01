import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
export function makeSpellAimFixture(spell = 21) {
const folder=mkdtempSync(join(tmpdir(),"por-spellaim-"));
const save=JSON.parse(readFileSync(new URL("../../qa/fixtures/slums-set-portraits/feeding-B.json",import.meta.url)));
for(const key of Object.keys(save.party).filter(key=>key.endsWith(".SAV"))) {
 const b=Buffer.from(save.party[key],"base64");
 b[0x2f]=5;b.fill(0,0x96,0x9e);b[0x9b]=6;b[0x47]=1;b[0x9a]=0;
 b.fill(0,0x17,0x2c);b[0x17]=spell;b[0x32+spell]=1;b[0x10f]=0;
 save.party[key]=b.toString("base64");
}
writeFileSync(folder+"/B.json",JSON.stringify(save));
return folder;
}
