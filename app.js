(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const tracks = Array.isArray(window.TRACKS) ? window.TRACKS.filter(track => track?.title && track?.artist) : [];
  const genreNames = { alles: 'Alles', pop: 'Pop', rock: 'Rock', nederlands: 'Nederlandstalig', guilty: 'Guilty Pleasures', yachterock: 'Yachtrock', soul: 'Soul & R&B', funkdisco: 'Funk & Disco', country: 'Country & Folk', gitaarmuziek: 'Gitaarmuziek', bluesjazzswing: 'Blues, Jazz & Swing', top2000: 'Top 2000', kerst: 'Kerstmuziek' };
  // Dezelfde nummer-ID als in session.js, niet per genre.
  const canonicalHistoryKey = value => typeof window.canonicalHistoryKey === 'function' ? window.canonicalHistoryKey(value) : value;
  const trackKey = track => canonicalHistoryKey(`${track.title}\u0000${track.artist}`.toLocaleLowerCase('nl'));
  const uniqueTracks = list => [...new Map(list.map(track => [trackKey(track), track])).values()];
  const libraryKeys = new Set(uniqueTracks(tracks).map(trackKey));
  let selectedGenres = ['alles'];
  let actionInProgress = false;
  let spotifyConnectionIssue = window.SpotifyApp.connectionIssue() || '';
  let connectionVerified = false;
  let initializing = true;
  let spotifyProfileName = '';
  const spotifyIssueStorageKey = 'muziekmix.spotify.connectionIssue';
  const historyStorageKey = 'muziekmix.playedHistory.v1';
  const recentHistoryStorageKey = 'muziekmix.recentPlaybackHistory.v1';
  const readHistory = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(historyStorageKey) || '[]');
      return Array.isArray(parsed) ? [...new Set(parsed.filter(value => typeof value === 'string' && value).map(canonicalHistoryKey))] : [];
    } catch (_) {
      return [];
    }
  };
  const currentPlayedHistory = () => readHistory().filter(trackKeyValue => libraryKeys.has(trackKeyValue));
  const renderHistoryStatus = message => {
    const element = $('#historyStatus');
    const resetButton = $('#resetHistory');
    const playedCount = currentPlayedHistory().length;
    if (resetButton) resetButton.hidden = playedCount === 0;
    if (!element) return;
    element.textContent = message || (playedCount ? `${playedCount} nummers in je historie` : 'De volledige bibliotheek is beschikbaar');
  };

  const setError = message => {
    for (const id of ['#errorMessage','#spotifySetupError']) { const el = $(id); if (el) { el.textContent = message || ''; el.hidden = !message; } }
  };
  const setStatus = (title, detail, active = false) => { $('#statusText').textContent = title; $('#instruction').textContent = detail; $('#statusDot').classList.toggle('active', active); };
  const selectedLabel = () => {
    if (selectedGenres.includes('alles')) return genreNames.alles;
    if (selectedGenres.length === 1) return genreNames[selectedGenres[0]];
    if (selectedGenres.length === 2) return selectedGenres.map(value => genreNames[value]).join(' + ');
    return `${selectedGenres.length} genres geselecteerd`;
  };
  const poolForGenres = genres => {
    const all = genres.includes('alles');
    const matching = tracks.filter(track => {
      const trackGenres = Array.isArray(track.genres) ? track.genres : [track.genre].filter(Boolean);
      if (trackGenres.includes('kerst') && (all || !genres.includes('kerst'))) return false;
      return all ? track.includeInAll !== false : trackGenres.some(genre => genres.includes(genre));
    });
    return uniqueTracks(matching);
  };
  const pool = () => poolForGenres(selectedGenres);
  const availableCount = genres => {
    const played = new Set(readHistory());
    return poolForGenres(genres).filter(track => !played.has(trackKey(track))).length;
  };

  function renderGenres() {
    const available = availableCount(selectedGenres);
    $('#genreCount').textContent = `${available} beschikbaar`;
    $('#genreSelectionText').textContent = selectedLabel();
    document.querySelectorAll('#genreMenu input[type="checkbox"]').forEach(input => {
      input.checked = selectedGenres.includes(input.value);
      const option = input.closest('.genre-option');
      const count = option?.querySelector('.genre-available-count');
      if (count) count.textContent = String(availableCount([input.value]));
    });
  }

  function closeGenreMenu() {
    $('#genreMenu').hidden = true;
    $('#genreToggle').setAttribute('aria-expanded', 'false');
  }

  const spotifySourceLabel = source => source === 'shared'
    ? 'Gedeelde Developer-koppeling'
    : source === 'own'
      ? 'Eigen Developer-koppeling'
      : 'Ingebouwde Muziekmix-koppeling';

  const setBadge = (element, visible, text = 'Actief', issue = false) => {
    if (!element) return;
    element.hidden = !visible;
    element.textContent = text;
    element.classList.toggle('issue', issue);
  };

  function updateSpotifyManagementState() {
    const source = window.SpotifyApp.clientSource?.() || 'default';
    const active = window.SpotifyApp.hasSession() && !spotifyConnectionIssue && connectionVerified;
    const issue = Boolean(spotifyConnectionIssue);
    const relevant = window.SpotifyApp.hasSession() || issue;
    const sharedPath = source !== 'own';

    const current = $('#spotifyCurrentConnection');
    current.hidden = !relevant;
    current.classList.toggle('issue', issue);
    if (relevant) {
      $('#spotifyCurrentConnectionEyebrow').textContent = issue ? 'Aandacht nodig' : 'Huidige koppeling';
      $('#spotifyCurrentConnectionLabel').textContent = spotifySourceLabel(source);
      $('#spotifyCurrentConnectionAccount').textContent = issue
        ? 'De Spotify-toegang is niet meer geldig. Kies opnieuw of herstel deze koppeling.'
        : (active ? `Gekoppeld als ${spotifyProfileName || 'Spotify-gebruiker'}${window.SpotifyApp.hasRequiredScopes() ? '' : ' · opnieuw inloggen voor afspeelrechten'}` : 'De aanmelding is bewaard; toegang nog niet gecontroleerd.');
    }

    const badgeText = issue ? 'Herstellen' : active ? 'Actief' : 'Niet gecontroleerd';
    setBadge($('#spotifySharedPathActiveBadge'), relevant && sharedPath, badgeText, issue);
    setBadge($('#spotifyOwnPathActiveBadge'), relevant && !sharedPath, badgeText, issue);
    setBadge($('#spotifySharedClientActiveBadge'), relevant && source === 'shared', badgeText, issue);
    setBadge($('#spotifyDefaultClientActiveBadge'), relevant && source === 'default', badgeText, issue);

    $('#spotifySharedPathToggle').classList.toggle('active-connection', relevant && sharedPath);
    $('#spotifyOwnPathToggle').classList.toggle('active-connection', relevant && !sharedPath);
    $('#spotifySharedClientCard').classList.toggle('active-connection', relevant && source === 'shared');
    $('#spotifyDefaultClientCard').classList.toggle('active-connection', relevant && source === 'default');

    const sharedConnectButton = $('#connectSharedSpotifyApp');
    const defaultConnectButton = $('#useDefaultSpotifyApp');
    const ownConnectButton = $('#connectCustomSpotifyApp');

    const currentId = window.SpotifyApp.currentClientId();
    const sharedSame = $('#sharedSpotifyClientIdInput').value.trim() === currentId;
    const ownSame = $('#spotifyClientIdInput').value.trim() === currentId;
    sharedConnectButton.hidden = relevant && source === 'shared' && sharedSame;
    defaultConnectButton.hidden = relevant && source === 'default';
    ownConnectButton.hidden = relevant && source === 'own' && ownSame;
    sharedConnectButton.textContent = relevant ? 'Deze koppeling gebruiken' : 'Koppelen met deze Client ID';
    defaultConnectButton.textContent = 'Ingebouwde koppeling gebruiken';
    ownConnectButton.textContent = relevant ? 'Deze koppeling gebruiken' : 'Opslaan en Spotify koppelen';
    $('#reauthorizeSpotify').textContent = issue ? 'Opnieuw inloggen om te herstellen' : 'Opnieuw inloggen / ander account';
  }

  function renderConnection(profile) {
    if (profile?.display_name) spotifyProfileName = profile.display_name;
    const hasSession = window.SpotifyApp.hasSession();
    const connected = hasSession && !spotifyConnectionIssue && connectionVerified;
    const stored = hasSession && !spotifyConnectionIssue;
    const issue = Boolean(spotifyConnectionIssue);
    const source = window.SpotifyApp.clientSource?.() || 'default';

    $('#spotifyConnectionCard').classList.toggle('connected', connected);
    $('#spotifyConnectionCard').classList.toggle('issue', issue);
    $('#connectionIcon').classList.toggle('connected', connected);
    $('#connectionIcon').classList.toggle('issue', issue);

    $('#spotifyConnection').textContent = issue
      ? 'Spotify-koppeling heeft aandacht nodig'
      : connected
        ? `Gekoppeld als ${spotifyProfileName || 'Spotify-gebruiker'}`
        : stored ? 'Spotify-aanmelding bewaard' : 'Spotify niet gekoppeld';

    $('#connectionDetail').textContent = issue
      ? `${spotifySourceLabel(source)}: toegang vervallen of ingetrokken.`
      : connected
        ? `Via ${spotifySourceLabel(source).toLocaleLowerCase('nl')}.`
        : stored ? 'Toegang nog niet gecontroleerd. Probeer opnieuw.' : 'Kies een Developer-koppeling om Spotify te verbinden.';

    $('#connectSpotify').hidden = stored || issue;
    $('#manageSpotify').hidden = !stored && !issue;
    $('#disconnectSpotify').hidden = !stored && !issue;
    $('#manageSpotify').textContent = issue ? 'Herstellen' : 'Beheren';
    $('#spotifyConnectionCard').classList.toggle('has-two-actions', stored || issue);
    $('#connectSpotify').disabled = false;

    updateSpotifyManagementState();
  }

  function selectSpotifyPath(path = '') {
    const shared = path === 'shared';
    const own = path === 'own';
    const sharedToggle = $('#spotifySharedPathToggle');
    const ownToggle = $('#spotifyOwnPathToggle');
    const sharedPanel = $('#spotifySharedPathPanel');
    const ownPanel = $('#spotifyOwnPathPanel');

    sharedToggle.setAttribute('aria-expanded', String(shared));
    ownToggle.setAttribute('aria-expanded', String(own));
    sharedToggle.classList.toggle('selected', shared);
    ownToggle.classList.toggle('selected', own);
    sharedPanel.hidden = !shared;
    ownPanel.hidden = !own;
  }

  function openSpotifySetup() {
    const dialog = $('#spotifySetupDialog');
    if (!dialog || dialog.open || initializing) return;
    const note = $('#spotifySetupError');
    note.textContent = '';
    note.hidden = true;
    $('#spotifyRedirectUri').value = window.SpotifyApp.redirectUri?.() || '';
    const source = window.SpotifyApp.clientSource?.() || 'default';
    const currentClientId = window.SpotifyApp.currentClientId?.() || '';
    $('#spotifyClientIdInput').value = source === 'own' ? currentClientId : '';
    $('#sharedSpotifyClientIdInput').value = source === 'shared' ? currentClientId : '';

    updateSpotifyManagementState();

    if (window.SpotifyApp.hasSession() || spotifyConnectionIssue) {
      selectSpotifyPath(source === 'own' ? 'own' : 'shared');
    } else if (source === 'own' || source === 'shared') {
      selectSpotifyPath(source);
    } else {
      selectSpotifyPath('');
    }

    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }

  function closeSpotifySetup() {
    const dialog = $('#spotifySetupDialog');
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
  }

  async function copySpotifyRedirect() {
    const input = $('#spotifyRedirectUri');
    const value = input?.value || '';
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
    } catch (_) {
      input.focus();
      input.select();
      document.execCommand?.('copy');
      input.setSelectionRange(0, 0);
    }
    const button = $('#copySpotifyRedirect');
    const original = button.textContent;
    button.textContent = 'Gekopieerd';
    setTimeout(() => { button.textContent = original; }, 1400);
  }

  async function refreshConnection() {
    connectionVerified = false;
    spotifyConnectionIssue = window.SpotifyApp.connectionIssue() || spotifyConnectionIssue;
    if (!window.SpotifyApp.hasSession()) {
      renderConnection(null);
      if (spotifyConnectionIssue) setStatus('Spotify-koppeling herstellen','Kies Herstellen en log opnieuw in. Controleer zo nodig Users Management.');
      return false;
    }
    try {
      const profile = await window.SpotifyApp.profile();
      if (!profile?.id) throw new Error('Spotify gaf geen profiel terug.');
      spotifyConnectionIssue = '';
      connectionVerified = true;
      renderConnection(profile);
      return true;
    } catch (error) {
      spotifyConnectionIssue = window.SpotifyApp.connectionIssue() || '';
      renderConnection(null);
      if (spotifyConnectionIssue) {
        setError();
        setStatus('Spotify-koppeling herstellen','Kies Herstellen en log opnieuw in. Controleer zo nodig Users Management.');
      } else {
        setError(error.message || 'Spotify kon tijdelijk niet worden gecontroleerd.');
        setStatus('Spotify tijdelijk niet bereikbaar','Je aanmelding blijft bewaard. Probeer opnieuw.');
      }
      return false;
    }
  }

  async function guarded(action) {
    if (actionInProgress || initializing) return;
    actionInProgress = true;
    try {
      setError();
      await action();
    } catch (error) {
      setError(error.message || 'Er ging iets mis.');
      setStatus('Actie niet gelukt', 'Controleer de Spotify-koppeling en probeer opnieuw.');
    } finally {
      actionInProgress = false;
    }
  }

  $('#genreToggle').addEventListener('click', () => {
    renderGenres();
    const menu = $('#genreMenu');
    menu.hidden = !menu.hidden;
    $('#genreToggle').setAttribute('aria-expanded', String(!menu.hidden));
  });

  $('#genreMenu').addEventListener('change', event => {
    const input = event.target.closest('input[type="checkbox"]');
    if (!input) return;

    if (input.value === 'alles') {
      selectedGenres = input.checked ? ['alles'] : [];
    } else {
      selectedGenres = selectedGenres.filter(value => value !== 'alles');
      if (input.checked && !selectedGenres.includes(input.value)) selectedGenres.push(input.value);
      if (!input.checked) selectedGenres = selectedGenres.filter(value => value !== input.value);
    }

    if (!selectedGenres.length) selectedGenres = ['alles'];
    renderGenres();
    setStatus(`${selectedLabel()} geselecteerd`, 'Druk op Start sessie om door te gaan.');
  });

  document.addEventListener('click', event => {
    if (!event.target.closest('.genre-multi')) closeGenreMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeGenreMenu();
  });

  // Ververs alle genretellingen tegelijk wanneer een ander tabblad
  // afspeelgeschiedenis bijwerkt, of wanneer de startpagina terugkeert.
  const refreshHistoryDisplay = () => { renderGenres(); renderHistoryStatus(); };
  window.addEventListener('storage', event => {
    if (event.key === historyStorageKey || event.key === null) refreshHistoryDisplay();
  });
  window.addEventListener('pageshow', refreshHistoryDisplay);

  $('#resetHistory').addEventListener('click', () => {
    try {
      // Migratie voor oudere gebruikers: als de aparte recente historie nog
      // niet bestaat, bewaar dan eerst de laatste maximaal 100 bekende tracks.
      if (!localStorage.getItem(recentHistoryStorageKey)) {
        const fallbackRecent = readHistory().slice(-100);
        localStorage.setItem(recentHistoryStorageKey, JSON.stringify(fallbackRecent));
      }

      // Alleen de unieke "ooit afgespeeld"-historie wordt gewist.
      // De echte laatste 100 afspeelbeurten blijven behouden als recency-geheugen.
      localStorage.removeItem(historyStorageKey);
    } catch (_) {}
    renderGenres();
    renderHistoryStatus();
    setStatus('Bibliotheek vrijgegeven', 'Alle nummers kunnen opnieuw worden gekozen.');
  });

  $('#connectSpotify').addEventListener('click', openSpotifySetup);
  $('#manageSpotify').addEventListener('click', openSpotifySetup);
  $('#sharedSpotifyClientIdInput').addEventListener('input', updateSpotifyManagementState);
  $('#spotifyClientIdInput').addEventListener('input', updateSpotifyManagementState);
  $('#reauthorizeSpotify').addEventListener('click', () => guarded(async () => {
    await window.SpotifyApp.reauthorize();
    closeSpotifySetup();
  }));
  $('#spotifySharedPathToggle').addEventListener('click', () => selectSpotifyPath('shared'));
  $('#spotifyOwnPathToggle').addEventListener('click', () => selectSpotifyPath('own'));
  $('#closeSpotifySetup').addEventListener('click', closeSpotifySetup);
  $('#spotifySetupDialog').addEventListener('cancel', event => {
    event.preventDefault();
    closeSpotifySetup();
  });
  $('#copySpotifyRedirect').addEventListener('click', () => guarded(copySpotifyRedirect));
  $('#useDefaultSpotifyApp').addEventListener('click', () => guarded(async () => {
    await window.SpotifyApp.login({source:'default'});
    closeSpotifySetup();
  }));
  $('#connectCustomSpotifyApp').addEventListener('click', () => guarded(async () => {
    const clientId = $('#spotifyClientIdInput').value.trim();
    await window.SpotifyApp.login({source:'own',clientId});
    closeSpotifySetup();
  }));

  $('#connectSharedSpotifyApp').addEventListener('click', () => guarded(async () => {
    const clientId = $('#sharedSpotifyClientIdInput').value.trim();
    await window.SpotifyApp.login({source:'shared',clientId});
    closeSpotifySetup();
  }));

  $('#disconnectSpotify').addEventListener('click', () => {
    if (initializing || actionInProgress) return;
    window.SpotifyApp.clear();
    sessionStorage.removeItem(spotifyIssueStorageKey);
    connectionVerified = false;
    setError();
    spotifyConnectionIssue = '';
    spotifyProfileName = '';
    renderConnection(null);
    setStatus('Spotify ontkoppeld', 'Koppel een account om een sessie te starten.');
  });

  $('#startSession').addEventListener('click', () => guarded(async () => {
    if (!window.SpotifyApp.hasSession()) {
      openSpotifySetup();
      return;
    }

    // Controleer vlak vóór de sessie of juist déze Spotify-accountkoppeling
    // nog geldig is. Een Player-fout later mag dit niet meer onterecht bepalen.
    const validConnection = await refreshConnection();
    if (!validConnection) return;
    if (!window.SpotifyApp.hasRequiredScopes()) {
      setStatus('Spotify-aanmelding bijwerken','Er is een extra afspeelrecht nodig. Bevestig je Spotify-aanmelding opnieuw.');
      openSpotifySetup();
      return;
    }

    sessionStorage.setItem('muziekmix.session.genres', JSON.stringify(selectedGenres));
    sessionStorage.removeItem('muziekmix.session.genre');
    window.location.assign('session.html?v=device-recovery-2');
  }));

  (async () => {
    const storedIssue = sessionStorage.getItem(spotifyIssueStorageKey);
    sessionStorage.removeItem(spotifyIssueStorageKey);
    if (storedIssue && !window.SpotifyApp.hasSession()) {
      spotifyConnectionIssue = window.SpotifyApp.connectionIssue() || storedIssue;
      localStorage.setItem(spotifyIssueStorageKey, spotifyConnectionIssue);
    }
    renderGenres();
    renderHistoryStatus();
    $('#spotifyRedirectUri').value = window.SpotifyApp.redirectUri();
    renderConnection(null);
    const buttons = ['#connectSpotify','#manageSpotify','#disconnectSpotify','#startSession'].map($);
    buttons.forEach(button => button.disabled = true);
    try {
      let callbackError = '';
      try {
        const profile = await window.SpotifyApp.handleCallback();
        if (profile) spotifyConnectionIssue = '';
      } catch (error) { callbackError = error.message; }
      await refreshConnection();
      if (callbackError) setError(callbackError);
      if (connectionVerified && !window.SpotifyApp.hasRequiredScopes()) {
        setStatus('Spotify-aanmelding bijwerken','Log via Beheren opnieuw in om de benodigde afspeelrechten te bevestigen.');
      }
    } finally {
      initializing = false;
      buttons.forEach(button => button.disabled = false);
    }
  })();
})();
