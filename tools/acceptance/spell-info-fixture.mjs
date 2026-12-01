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

export function makeJavelinAimFixture() {
  const folder=makeSpellAimFixture();
  const saved=JSON.parse(readFileSync(join(folder,"B.json")));
  const rows=JSON.parse(readFileSync(new URL("../../game/content/items.json",import.meta.url))).records.flatMap(record=>record.rows);
  const template=rows.map(hex=>Buffer.from(hex,"hex")).find(row=>row.length===63 && row[0x2e]===21);
  for(const key of Object.keys(saved.party).filter(key=>key.endsWith(".SAV"))) {
    const character=Buffer.from(saved.party[key],"base64");
    character[0x2f]=2;
    character.fill(0,0x96,0x9e);
    character[0x98]=6;
    character.fill(0,0x17,0x2c);
    character[0xc7]=1;
    const item=Buffer.from(template);
    item[0x34]=1;item[0x35]=0;item[0x3c]=1;item[0x3d]=83;item[0x3e]=0;
    saved.party[key]=character.toString("base64");
    saved.party[key.replace(/\.SAV$/,".ITM")]=item.toString("base64");
  }
  writeFileSync(join(folder,"B.json"),JSON.stringify(saved));
  return folder;
}
