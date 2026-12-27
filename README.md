# Muziekmix

Een mobiele Spotify-randomizer. Kies een genre, koppel je eigen Spotify-account en start een sessie. De app speelt uitsluitend nummers uit het gekozen genre en herhaalt binnen die sessie geen nummer.

Na het onthullen toont de app de titel, artiest, het jaartal, de albumhoes en alle genres die aan het nummer in de muziekbibliotheek zijn gekoppeld.

## Voor je publiceert

1. Maak of open een app in het [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Kopieer de **Client ID** naar `config.js`, bij `spotifyClientId`.
3. Voeg de precieze publieke URL van de app toe als Redirect URI in het Spotify Developer Dashboard. Voor GitHub Pages is dat bijvoorbeeld `https://jouw-gebruikersnaam.github.io/Muziekspel/`.
4. Publiceer alle bestanden naar GitHub Pages via **Settings → Pages → Deploy from a branch → main → /(root)**.

De Client ID is openbaar en kan veilig in `config.js` staan. Zet **nooit** een Client Secret, Spotify-wachtwoord, access token of refresh token in de repository.

## Gebruik

1. Kies een genre.
2. Druk op **Koppelen** en log in met je eigen Spotify-account.
3. Open Spotify op de telefoon, computer of speaker waarop je wilt luisteren en maak dat apparaat actief.
4. Druk op **Start sessie**. Er opent een aparte sessiepagina en de app start daar direct een willekeurig nummer uit het geselecteerde genre.
5. Gebruik **Pauzeer**, **Verder luisteren** en **Volgend nummer**. De teller op de sessiepagina toont je voortgang; geen nummer wordt binnen die sessie herhaald.
6. Kies **Sessie beëindigen** om terug te gaan naar de genreselectie en een nieuwe sessie te starten.

## Spotify-vereisten en privacy

- Afspeelbediening via de Spotify Web API vereist Spotify Premium.
- In de huidige Development Mode gelden Spotify’s gebruikers- en endpointbeperkingen. Voeg vrienden zo nodig als geautoriseerde gebruiker toe in het Developer Dashboard.
- De app vraagt alleen `user-modify-playback-state` en `user-read-playback-state` aan.
- OAuth gebruikt Authorization Code met PKCE. Tokens worden uitsluitend in de lokale browseropslag van de ingelogde gebruiker bewaard; verschillende browsers delen geen sessie.
- Met **Spotify ontkoppelen** verwijder je de lokale tokens.

## Catalogus beheren

De actieve nummers staan in de bestanden `library/v2-*.js` en worden samengevoegd door `library/v2-merge.js`. Een item heeft minstens `title`, `artist`, `year` en `genres`. Voeg wanneer mogelijk een vaste Spotify URI toe om de exacte opname te gebruiken:

```js
{ title: 'Peg', artist: 'Steely Dan', year: 1978, genres: ['yachterock'], spotifyUri: 'spotify:track:TRACK_ID' }
```

Kerstmuziek heeft 100 eigen opnamen (`library/v2-kerst.js`), met maximaal drie nummers per artiest (uitsluitend binnen Kerstmuziek) en de verdeling 6 / 26 / 32 / 25 / 11 over 1940–1959, 1960–1979, 1980–1999, 2000–2015 en 2016–2026. Gecureerd op herkenbaarheid, met onder meer de [Nederlandse Kerst Top 40](https://www.top40.nl/kerst-top40), [NPO Radio 2 Top Kerst](https://www.nporadio2.nl/nieuws/npo-radio-2/9115c613-9c06-42ec-b6f4-4c1b304880a4/luister-aanstaande-vrijdag-naar-de-kerst-top-80) en [Official Charts](https://www.officialcharts.com/chart-news/biggest-christmas-songs-21st-century/) als referenties. Kersttracks worden alleen beschikbaar wanneer Kerstmuziek uitdrukkelijk is geselecteerd (ook bij multiselect); ze blijven uit Alles en uit alle automatische uitwijk- en herhaalpools van sessies zonder Kerstmuziek. Bestaande historie- en herhaalregels blijven gelden. Controleer de selectie met `node scripts/check-christmas.cjs`; de afspeel- en uitwijkregels worden getest met `node scripts/test-spotify-recovery.js`.

Top 2000 heeft 100 geselecteerde nummers uit de [officiële NPO Radio 2 Top 2000-lijst van 2026](https://www.nporadio2.nl/top2000/nieuws/d5bb01d3-85db-431c-ba25-75c7de179321/dit-is-de-npo-radio-2-top-2000-lijst-van-2026). De selectie is gespreid over de releaseperiodes (5 / 27 / 32 / 26 / 10) met één nummer per artiest als regel. Vier uitzonderingen hebben elk twee nummers: Queen en Pink Floyd vanwege hun twee noteringen in de top twintig, en Johnny Cash en Elvis Presley vanwege de beperkte keuze aan nummers van vóór 1960 (slechts zes in de officiële editie, waarvan drie van Elvis). De overige 92 artiesten/credits hebben ieder één nummer. De 14 vervangers uit de officiële lijst voegen geen extra overlap met andere genres toe. Het oorspronkelijke rangnummer staat in `top2000Rank`. Als alleen Top 2000 is geselecteerd, wordt bij het onthullen ook de positie in de editie van 2026 getoond. Kerstnummers zijn niet geselecteerd, zodat Kerstmuziek opt-in blijft. De selectie vermijdt overlap waar een herkenbaar alternatief bestaat; vijf bestaande opnamen behouden hun canonieke opname-identiteit en historie. De 95 nieuwe opnamen staan ook in Alles; het totaal is 977 unieke nummers in Alles.

De officiële titel, artiest en het NPO-jaartal zijn letterlijk overgenomen uit het Excel-bestand in respectievelijk `top2000Title`, `top2000Artist` en `top2000ListedYear`. Deze titel en artiest worden bij elk Top 2000-nummer getoond, ook bij afspelen via Alles of een ander genre. `year` is het eerste jaar waarin die opname officieel op single, EP of album verscheen, niet het Nederlandse hitjaar of jaartal van een heruitgave. Bij 22 nummers verschilt dat van het NPO-jaartal. De originele albumdata zijn onder meer nagekeken bij [Metallica](https://www.metallica.com/releases/), [U2](https://www.u2.com/products/war), [Oasis](https://www.oasisinet.com/music/whats-the-story-morning-glory/), [Michael Jackson](https://www.michaeljackson.com/albums/thriller/) en [Robbie Williams](https://robbiewilliams.com/pages/music-release/life-thru-a-lens).

Voor alle honderd nummers zijn de unieke Spotify-track-URI, Spotify-titel, gecrediteerde artiesten en speelduur rechtstreeks gecontroleerd tegen de openbare metadata van de Spotify-opname. Als vertrekpunt is de [officiële NPO Radio 2 Spotify-lijst 2026](https://open.spotify.com/playlist/1DTzz7Nh2rJBnyFbjsH1Mh) gebruikt; voor overige en ongeschikte opnamen zijn individuele originele releases geverifieerd. `top2000Playback` bevat de metadata, apart van de officiële presentatie en historie. De speler accepteert alleen de gecontroleerde URI of een geldige Spotify-relink, met overeenkomende titel, artiesten en speelduur (maximaal vijf seconden verschil). Bij een onbeschikbare of afwijkende opname zoekt hij niet naar een mogelijke vervanger: die track wordt overgeslagen en telt niet mee als afgespeeld. Dit geldt ook voor gedeelde Top 2000-opnamen in andere genres.

Na een afspeelverzoek bevestigt de speler eerst dat de gecontroleerde opname daadwerkelijk actief is. Een afwijkende Spotify-ID is alleen toegestaan als Spotify dezelfde opname bevestigt (relink, identieke ISRC met passende metadata of dezelfde albumtrack met passende metadata). Als de browserplayer achterloopt, kan de Web API het afspelen op precies hetzelfde browserapparaat bevestigen. Pas daarna zijn Onthullen en de volgende track beschikbaar en wordt de historie bijgewerkt. Een Top 2000-opname die ondanks een geslaagd afspeelverzoek niet kan worden bevestigd, wordt gepauzeerd en alleen voor die sessie overgeslagen: Volgend nummer probeert dan een andere opname, zonder een onjuist antwoord of historie-entry.

De globale historie en laatste-100-regel gelden over alle genres heen, ook bij multiselect. Opnamen die in meerdere genres voorkomen worden één keer geteld in Alles; bekende titelvarianten (zoals House of the Rising Sun van The Animals) delen dezelfde historie-ID, ook bij het uitlezen van oude historie. Controleer de selectie met `node scripts/check-top2000.cjs` en de metadataweergave en opnamevalidatie (gesimuleerde Spotify-antwoorden) met `node scripts/test-spotify-recovery.js`. De metadata van de 14 vervangende nummers zijn gecontroleerd op een afspeelbare audio-opname in de Nederlandse Spotify-catalogus, inclusief titel, credits en speelduur. De daadwerkelijke beschikbaarheid kan afhangen van het Spotify-account en de regio.

Bij een onbeschikbaar Spotify-afspeelapparaat controleert de speler eerst of Spotify Connect het browser-ID herkent. Een eventuele transfer wordt bevestigd voordat dezelfde opname opnieuw wordt geprobeerd. Als het ID niet meer werkt, wordt maximaal één nieuwe SDK-verbinding gemaakt. Bij handmatig opnieuw verbinden wordt de registratie gecontroleerd voordat de speler als verbonden wordt getoond. Er wordt nooit naar een ander apparaat uitgeweken; alleen bevestigde afspeelbeurten tellen mee.

Tijdens het afspelen wordt maximaal één volgende opname alvast geselecteerd en via Spotify gecontroleerd (metadata, geen audiobuffer). Bij Volgend nummer wordt opnieuw gecontroleerd of de opname nog in aanmerking komt. Vooruitselectie wijzigt de historie niet en toont geen genrekeuze; de historie wordt pas bijgewerkt nadat het afspelen is bevestigd.

Zonder URI zoekt de app naar een exacte titel- en artiestmatch en weigert zij duidelijke live-, cover-, karaoke- en tributeversies. Controleer toegevoegde nummers altijd zelf; een vooraf ingevulde URI is betrouwbaarder.

## Problemen oplossen

- **Spotify instellen vereist**: vul de Client ID in `config.js` in en publiceer opnieuw.
- **Redirect URI-mismatch**: de URL in Spotify moet exact gelijk zijn aan de gepubliceerde URL, inclusief eventuele repositorymap en afsluitende slash.
- **Geen actief apparaat**: open Spotify op het gewenste apparaat en speel daar kort muziek af.
- **403 / afspelen geweigerd**: controleer Premium en of het account is toegestaan voor je Developer-app.
- **Geen betrouwbare versie**: voeg een gecontroleerde `spotifyUri` toe aan dat catalogusitem.

## Controle

De code is statisch gecontroleerd op OAuth-PKCE met state-validatie, tokenverversing, de overgang van startpagina naar sessiepagina, genrefiltering, non-repeat selectie, zichtbare verbindingsstatus en foutmeldingen. Live OAuth en Spotify-afspelen moeten na het instellen van jouw Client ID, Redirect URI en Premium-account nog in de gepubliceerde app worden getest.
