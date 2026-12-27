const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const key = t => (t.title+'\u0000'+t.artist).toLocaleLowerCase('nl');
const periods = [[1940,1959,5], [1960,1979,27], [1980,1999,32], [2000,2015,26], [2016,2026,10]];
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
  assert.equal(new Set(raw.map(t=>t.top2000Playback.uri)).size,100,'Spotify opname dubbel');
  const rawByRank=new Map(raw.map(t=>[t.top2000Rank,t]));
  for (const t of top) {
    const official=rawByRank.get(t.top2000Rank);
    assert.ok(official.top2000Title&&official.top2000Artist);
    assert.ok(Number.isInteger(official.top2000ListedYear));
    assert.ok(Number.isInteger(official.year));
    for (const field of ['top2000Title','top2000Artist','top2000ListedYear','year','spotifyUri']) assert.equal(t[field],official[field],field+' niet overgenomen');
    assert.equal(JSON.stringify(t.top2000Playback),JSON.stringify(official.top2000Playback));
    assert.match(t.top2000Playback.uri,/^spotify:track:[A-Za-z0-9]{22}$/);
    assert.equal(t.spotifyUri,t.top2000Playback.uri);
    assert.ok(t.top2000Playback.title&&t.top2000Playback.artists.length>0&&Number.isInteger(t.top2000Playback.durationMs));
  }
  assert.ok(top.every(t=>t.includeInAll===true&&!t.genres.includes('kerst')),'Top 2000 missing from Alles or Christmas leaked in');
  const same=top.filter(t=>t.genres.length>1);
  assert.equal(same.length,5);
  assert.equal(top.filter(t=>t.genres.length===1).length,95);
  const original=new Map(baseline.map(t=>[key(t),t]));
  const merged=new Map(all.map(t=>[key(t),t]));
  for (const t of baseline) {
    const newTrack=merged.get(key(t));
    assert.ok(newTrack,'Existing history key lost: '+t.title);
    assert.deepEqual(Array.from(newTrack.genres).filter(g=>g!=='top2000'),Array.from(t.genres),'Existing genre membership changed');
    assert.equal(newTrack.year,t.year,'Existing year changed');
    if (!newTrack.genres.includes('top2000')) assert.equal(newTrack.spotifyUri,t.spotifyUri,'Existing Spotify URI changed');
  }
  for(const t of same) assert.ok(original.has(key(t)),'Overlap does not preserve prior history key');
  assert.equal(all.filter(t=>t.includeInAll).length,977);
  assert.equal(all.filter(t=>t.genres.includes('kerst')).length,100);
  assert.ok(all.filter(t=>t.genres.includes('kerst')).every(t=>!t.includeInAll&&t.genres.length===1));
  assert.ok(new Set(raw.map(t=>t.artist)).size>=75);
  const byRank=rank=>rawByRank.get(rank);
  const animals = top.find(t=>t.top2000Rank===161);
  assert.deepEqual(Array.from(animals.genres).sort(),['bluesjazzswing','rock','top2000']);
  assert.equal(animals.title,'House of the Rising Sun');
  assert.equal(animals.top2000Title,'The House Of The Rising Sun');
  assert.equal(all.filter(t=>t.artist==='The Animals'&&/house of the rising sun/i.test(t.title)).length,1);
  const canonicalize = load(true).canonicalHistoryKey;
  assert.equal(canonicalize('the house of the rising sun\u0000the animals'),key(animals));
  assert.equal(canonicalize('house of the rising sun\u0000the animals'),key(animals));
  assert.equal(byRank(77).top2000Title,'Running Up That Hill (Albumversie)');
  assert.equal(byRank(454).top2000Artist,'Avicii ft. Aloe Blacc');
  assert.equal(byRank(134).top2000Title,'Riders On The Storm (Albumversie)');
  assert.ok(byRank(134).top2000Playback.durationMs>420000,'Riders On The Storm niet de albumversie');
  assert.equal(byRank(518).top2000Artist,'Gorillaz');
  assert.deepEqual(Array.from(byRank(518).top2000Playback.artists),['Gorillaz','De La Soul']);
  assert.equal(byRank(195).year,1967);
  assert.equal(byRank(203).year,1990);
  assert.equal(byRank(255).year,1977);
  assert.equal(byRank(426).year,2013);
  assert.equal(byRank(487).year,2009);
  assert.ok(byRank(155).top2000Playback.durationMs>500000,'Insomnia niet de albumversie');
  assert.equal(byRank(78).year,1982);
  assert.equal(byRank(14).year,1991);
  assert.equal(byRank(31).year,2015);
  // One track per artist is the rule, including featured artists. Only
  // these four curated exceptions are permitted to have exactly two.
  const normalize = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('nl').trim();
  const exceptions = new Set(['queen','pink floyd','johnny cash','elvis presley']);
  const credits = new Map();
  for (const t of top) {
    // Official credits and verified Spotify recording credits both count.
    // Using a Set per track avoids counting a credited artist twice.
    const names = [t.artist,t.top2000Artist,...t.top2000Playback.artists];
    const trackCredits = new Set(names.flatMap(name=>name.split(/ & | feat\. | ft\. | featuring /i)).map(normalize));
    for (const credit of trackCredits) credits.set(credit,(credits.get(credit)||0)+1);
  }
  for (const [artist,count] of credits) assert.ok(count <= (exceptions.has(artist)?2:1),artist+' exceeds the artist quota: '+count);
  assert.deepEqual([...credits].filter(([,n])=>n===2).map(([name])=>name).sort(),[...exceptions].sort());
  assert.equal(new Set(raw.map(t=>t.top2000Artist)).size,96);
  for (const [lo,hi,count] of periods) assert.equal(top.filter(t=>t.year>=lo&&t.year<=hi).length,count);
  console.log(page+': 100 Top 2000, 5 gedeelde historie-keys, 95 nieuwe opnamen, 977 in Alles; controles geslaagd.');
}
assert.ok(read('index.html').includes('value="top2000"'));
