// A clock for background.js. Chrome slows the timers of a hidden page to one a second, but not those of a worker.
onmessage = e => setTimeout(() => postMessage(e.data.id), e.data.ms);
