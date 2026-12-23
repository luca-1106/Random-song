// Controleer de daadwerkelijk geladen V2-catalogus op beide pagina's.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('nl').replace(/[^a-z0-9]+/g, ' ').trim();
const key = t => normalize(t.artist) + '\\0' + normalize(t.title);
const periods = [[1940,1959,6], [1960,1979,26], [1980,1999,32], [2000,2015,25], [2016,2026,11]];
const pages = ['index.html','session.html'];
let referenceKeys;
for (const page of pages) {
  const sources = [...read(page).matchAll(/<script src="(library\/v2-[^"?]+\.js)(?:\?[^"]*)?"/g)].map(m=>m[1]);
  assert.equal(sources.at(-1), 'library/v2-merge.js', page + ': merge moet als laatste worden geladen');
  assert.equal(sources.filter(s=>s==='library/v2-kerst.js').length,1,page + ': kerstcatalogus ontbreekt of dubbel geladen');
  const context = {window:{}};
  for (const file of sources) vm.runInNewContext(read(file), context, {filename:file});
  const all = context.window.TRACKS;
  const raw = context.window.LIB_V2_KERST;
  const christmas = all.filter(t=>t.genres.includes('kerst'));
  const allPool = all.filter(t=>t.includeInAll !== false);
  assert.equal(raw.length,100,'Ruwe kerstcatalogus');
  assert.equal(christmas.length,100,'Unieke kerstnummers');
  assert.equal(new Set(raw.map(key)).size,100,'Dubbele artiest/titel binnen kerst');
  assert.ok(christmas.every(t=>t.genres.length===1 && t.includeInAll===false),'Kerst mag niet overlappen met gewone genres of Alles');
  assert.ok(allPool.every(t=>!t.genres.includes('kerst')),'Kerst lekt naar Alles');
  const artists = new Map(), creditedArtists = new Map();
  for (const t of raw) {
    assert.ok(t.title.trim() && t.artist.trim(),'Ontbrekende metadata');
    assert.ok(Number.isInteger(t.year) && periods.some(([lo,hi])=>t.year>=lo&&t.year<=hi),'Onjuist jaar: '+t.title);
    assert.ok(!t.spotifyUri || /^spotify:track:[A-Za-z0-9]{22}$/.test(t.spotifyUri),'Onjuiste Spotify URI: '+t.title);
    const artist=normalize(t.artist);
    artists.set(artist,(artists.get(artist)||0)+1);
    // Tel ook gastartiesten mee bij als losse acts gecrediteerde duetten.
    for(const credit of new Set(t.artist.split(' & ').map(a=>normalize(a).replace(/^koor /,'')))) {
      creditedArtists.set(credit,(creditedArtists.get(credit)||0)+1);
    }
  }
  assert.ok(artists.size>=75,'Te weinig verschillende artiesten/bands');
  assert.ok([...artists.values(),...creditedArtists.values()].every(count=>count<=3),'Meer dan drie nummers per artiest');
  for(const [lo,hi,count] of periods) assert.equal(christmas.filter(t=>t.year>=lo&&t.year<=hi).length,count,`Verdeling ${lo}-${hi}`);
  const required = ['Eagles','Queen','Bruce Springsteen','Elvis Presley','Train','Coldplay','Paul McCartney','Bryan Adams','Michael Bublé'];
  for(const artist of required) assert.ok(christmas.some(t=>t.artist===artist),'Gewenste artiest ontbreekt: '+artist);
  assert.ok(christmas.some(t=>t.artist==='Eagles'&&t.title.toLowerCase()==='please come home for christmas'),'Eagles-kerstklassieker ontbreekt');
  const requiredRecordings = [
    ['Elvis Presley', 'Blue Christmas', 1957],
    ['Elvis Presley', 'White Christmas', 1957],
    ['Bing Crosby', 'White Christmas', 1942],
    ['The Jackson 5', 'I Saw Mommy Kissing Santa Claus', 1970],
    ['The Jackson 5', 'Santa Claus Is Coming To Town', 1970],
    ['Michael Bublé', 'Holly Jolly Christmas', 2011],
    ['John Williams', 'Carol of the Bells', 1990],
    ['Mariah Carey', 'Christmas (Baby Please Come Home)', 1994],
    ['Kelly Clarkson & Ariana Grande', 'Santa, Can’t You Hear Me', 2021],
    ['Sia', 'Candy Cane Lane', 2017]
  ];
  for (const [artist,title,year] of requiredRecordings) {
    assert.ok(christmas.some(t=>t.artist===artist && t.title===title && t.year===year), 'Gewenste opname ontbreekt: '+artist+' – '+title);
  }
  assert.equal(allPool.length,978,'Aantal nummers in Alles gewijzigd');
  assert.equal(all.filter(t=>t.genres.includes('pop')).length,100,'Pop is niet langer volledig');
  const keys=all.map(key).sort().join('\n');
  if(referenceKeys) assert.equal(keys,referenceKeys,'Catalogi van start- en sessiepagina verschillen');
  referenceKeys=keys;
  console.log(`${page}: ${christmas.length} kerstnummers, ${artists.size} verschillende artiesten/bands, ${allPool.length} nummers in Alles; alle controles geslaagd.`);
}
assert.ok(read('index.html').includes('value="kerst"'),'Kerstoptie ontbreekt in het menu');
console.log('NB: metadata en selectie statisch getest; actuele afspeelbaarheid/streamingaantallen vergen Spotify-toegang.');
