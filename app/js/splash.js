const text = { checking: 'Checking for updates…', current: 'Loading your library…', dev: 'Loading your library…', downloading: 'Downloading update…', starting: 'Starting Nexus…' };
nexus.app.onSplash((u) => { document.getElementById('s').textContent = text[u.state] || 'Starting…'; });
nexus.app.info().then((i) => { document.getElementById('v').textContent = `v${i.version}`; });
