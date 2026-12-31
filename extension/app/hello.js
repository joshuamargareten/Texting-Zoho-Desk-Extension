// Tells background.js that the Texts tab has opened, so it can stop asking Desk for it.
try { new BroadcastChannel('texts').postMessage('open'); } catch (e) { /* not needed for anything else */ }
