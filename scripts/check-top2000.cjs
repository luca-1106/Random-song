const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const key = t => (t.title+'\u0000'+t.artist).toLocaleLowerCase('nl');
const periods = [[1940,1959,5], [1960,1979,27], [1980,1999,32], [2000,2015,25], [2016,2026,11]];
for (const page of ['index.html','session.html']) {
  const sources = [...read(page).matchAll(/<script src="(library\/v2-[^"?]+\.js)(?:\?[^"]*)?"/g)].map(m=>m[1]);
  assert.equal(sources.at(-1), 'library/v2-merge.js');
  assert.equal(sources.filter(x=>x==='library/v2-top2000.js').length,1);
  function load(withTop) {
    const context={window:{}};
    for (const file of sources) if(withTop || file!=='library/v2-top2000.js') vm.runInNewContext(read(file),context,{filename:file});
    return context.window;
  }
  const baseline=load(false).TRACKS;
  const {TRACKS:all,LIB_V2_TOP2000:raw}=load(true);
  const top=all.filter(t=>t.genres.includes('top2000'));
  assert.equal(raw.length,100);
  assert.equal(top.length,100);
  assert.equal(new Set(raw.map(key)).size,100);
  assert.equal(new Set(top.map(t=>t.top2000Rank)).size,100);
  assert.ok(top.every(t=>Number.isInteger(t.top2000Rank)&&t.top2000Rank>=1&&t.top2000Rank<=2000));
  assert.ok(top.every(t=>t.includeInAll===true&&!t.genres.includes('kerst')),'Top 2000 missing from Alles or Christmas leaked in');
  const same=top.filter(t=>t.genres.length>1);
  assert.equal(same.length,4);
  assert.equal(top.filter(t=>t.genres.length===1).length,96);
  const original=new Map(baseline.map(t=>[key(t),t]));
  const merged=new Map(all.map(t=>[key(t),t]));
  for (const t of baseline) {
    const newTrack=merged.get(key(t));
    assert.ok(newTrack,'Existing history key lost: '+t.title);
    assert.deepEqual(Array.from(newTrack.genres).filter(g=>g!=='top2000'),Array.from(t.genres),'Existing genre membership changed');
    assert.equal(newTrack.year,t.year,'Existing year changed');
    assert.equal(newTrack.spotifyUri,t.spotifyUri,'Existing Spotify URI changed');
  }
  for(const t of same) assert.ok(original.has(key(t)),'Overlap does not preserve prior history key');
  assert.equal(all.filter(t=>t.includeInAll).length,978);
  assert.equal(all.filter(t=>t.genres.includes('kerst')).length,100);
  assert.ok(all.filter(t=>t.genres.includes('kerst')).every(t=>!t.includeInAll&&t.genres.length===1));
  assert.ok(new Set(raw.map(t=>t.artist)).size>=75);
  const credits=new Map();
  for(const t of raw) {
    assert.ok(!t.spotifyUri || /^spotify:track:[A-Za-z0-9]{22}$/.test(t.spotifyUri));
    for (const credit of new Set(t.artist.split(/ & | feat\. | ft\. /i).map(a=>a.toLocaleLowerCase('nl')))) credits.set(credit,(credits.get(credit)||0)+1);
  }
  assert.ok([...credits.values()].every(n=>n<=3));
  for (const [lo,hi,count] of periods) assert.equal(top.filter(t=>t.year>=lo&&t.year<=hi).length,count);
  console.log(page+': 100 Top 2000, 4 gedeelde historie-keys, 96 nieuwe opnamen, 978 in Alles; controles geslaagd.');
}
assert.ok(read('index.html').includes('value="top2000"'));
