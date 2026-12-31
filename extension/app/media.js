// Files for a provider that fetches them by link. Desk hands files to our connector as text, which ruins pictures, so a copy written
// as text (base64) waits on the ticket as a private attachment. The connector turns it back into the file for a locked link.
// The random ID in the file's name ties it to the reply.
const Files = {
  MAX: 600 * 1024, // what phone companies usually still accept in one MMS
  hex: b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''),
  // Big photos are made smaller. GIFs stay as they are, because they would lose their movement.
  async shrink(file) {
    if (file.size <= Files.MAX) return file;
    if (!/^image\/(?!gif)/.test(file.type)) throw new Error(`${file.name} is too large. A file can be up to 600 KB.`);
    const img = await createImageBitmap(file).catch(() => { throw new Error(`${file.name} cannot be read as a picture.`); });
    for (const [side, quality] of [[1600, 0.85], [1280, 0.8], [1024, 0.75], [800, 0.7], [640, 0.6]]) {
      const k = Math.min(1, side / Math.max(img.width, img.height)), c = h('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const small = await new Promise(r => c.toBlob(r, 'image/jpeg', quality));
      if (small && small.size <= Files.MAX) return new File([small], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    }
    throw new Error(`${file.name} is too large.`);
  },
  // Leaves the text copy on the ticket and returns the file under the name that carries its ID.
  async put(original, ticketId) {
    const file = await Files.shrink(await Media.finish(original)), data = await file.arrayBuffer(), id = Files.hex(crypto.getRandomValues(new Uint8Array(12)));
    const text = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = no; r.readAsDataURL(file); });
    const copy = await SDK.desk(`/tickets/${ticketId}/attachments`, {}, 'POST', {}, [{ key: 'file', file: new File([text], `sending-${id}.txt`, { type: 'text/plain' }) }]);
    if (!copy.id) throw new Error('Desk could not store the file.');
    const ext = (/\.(\w{1,5})$/.exec(file.name) || [])[1] || file.type.split('/')[1] || 'bin';
    await SDK.save('mm_' + id, 'mm', { t: ticketId, a: copy.id, e: ext.toLowerCase(), size: data.byteLength, sha: Files.hex(await crypto.subtle.digest('SHA-256', data)), at: Date.now() });
    return Object.assign(new File([data], `file-${id}.${ext.toLowerCase()}`, { type: file.type }), { copyId: copy.id });
  },
  // The provider has its own copy by then. If this page is closed earlier, the connector removes the copy at the next picture.
  clear(file, ticketId, wait = 180000) { setTimeout(() => SDK.desk(`/tickets/${ticketId}/attachments/${file.copyId}`, {}, 'DELETE').catch(e => console.error(e)), wait); },
};
// Pictures, sound and video from this computer. Desk must allow the camera or microphone first.
// Everything happens in one dialog: look or record, check the result, then attach it or try again.
const Media = {
  async allow(what) {
    const res = await ZOHODESK.get('device.' + what);
    const got = res['device.' + what] || res;
    if (got && got.errMsg) throw new Error(got.errMsg);
  },
  // Chrome records MP4 in fragments, which many phones cannot open. Sound becomes MP3, and video an ordinary MP4.
  // The two libraries (lib/) are loaded only when they are needed.
  async lib(file, name) {
    if (!window[name]) await new Promise((ok, no) => document.head.append(h('script', { src: `lib/${file}.js`, onload: ok, onerror: () => no(new Error('A part of this page could not be loaded. Refresh and try again.')) })));
    return window[name];
  },
  async finish(file) {
    const k = Media.kind(file), base = file.name.replace(/\.\w+$/, '');
    if (k === 'audio' && !/mpeg|mp3/.test(file.type)) {
      let sound; try { sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await file.arrayBuffer()); } catch (e) { return file; } // a kind the browser cannot read, such as AMR: sent as it is
      const lame = await Media.lib('lamejs', 'lamejs'), n = sound.length, all = Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i)), pcm = new Int16Array(n);
      for (let i = 0; i < n; i++) { let v = 0; for (const c of all) v += c[i]; pcm[i] = Math.max(-1, Math.min(1, v / all.length)) * 32767; }
      const enc = new lame.Mp3Encoder(1, 44100, sound.duration > 95 ? 32 : 48), parts = [];
      // Not more than 1152 samples at a time: with more, the encoder answers with silence.
      for (let i = 0; i < n; i += 1152) { parts.push(new Uint8Array(enc.encodeBuffer(pcm.subarray(i, i + 1152)))); if (i % 115200 === 0) await new Promise(r => setTimeout(r)); }
      parts.push(new Uint8Array(enc.flush())); const made = new File(parts, base + '.mp3', { type: 'audio/mpeg' });
      // Compare the loudness with the recording, so that a silent file is never sent.
      const loud = b => { let sum = 0; const c = b.getChannelData(0); for (let i = 0; i < c.length; i += 7) sum += c[i] * c[i]; return Math.sqrt(sum / (c.length / 7)); };
      const before = loud(sound), after = loud(await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await made.arrayBuffer())); if (before > 0.002 && after < before / 4) throw new Error('The sound could not be prepared for a phone.');
      return made;
    }
    if (k === 'video') {
      const bytes = new Uint8Array(await file.arrayBuffer()); let broken = /webm/.test(file.type);
      for (let i = 0; !broken && i < bytes.length - 3; i++) broken = bytes[i] === 109 && bytes[i + 1] === 111 && bytes[i + 2] === 111 && bytes[i + 3] === 102; // "moof", the mark of a fragment
      if (!broken) return file;
      const M = await Media.lib('mediabunny', 'Mediabunny'), output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const job = await M.Conversion.init({ input: new M.Input({ source: new M.BlobSource(file), formats: M.ALL_FORMATS }), output }); if (!job.isValid) throw new Error('This video cannot be prepared for a phone.');
      await job.execute(); return new File([output.target.buffer], base + '.mp4', { type: 'video/mp4' });
    }
    return file;
  },
  kind: f => (/^image\//.test(f.type) ? 'img' : /^video\//.test(f.type) ? 'video' : /^audio\//.test(f.type) ? 'audio' : ''),
  time: s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`,
  // The time limits keep a recording small enough for an MMS.
  kinds: {
    audio: { types: ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm'], opts: { audioBitsPerSecond: 128000 }, most: 90, name: 'voice-note' },
    video: { types: ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm'], opts: { videoBitsPerSecond: 180000, audioBitsPerSecond: 24000 }, most: 20, name: 'video' },
  },
  photo: () => Media.studio('photo'),
  record: withVideo => Media.studio(withVideo ? 'video' : 'audio'),
  async studio(mode) {
    if (mode !== 'photo') await Media.allow('microphone');
    if (mode !== 'audio') await Media.allow('camera');
    const stream = await navigator.mediaDevices.getUserMedia({ audio: mode !== 'photo', video: mode === 'audio' ? false : mode === 'photo' ? { width: { ideal: 1280 } } : { width: { ideal: 480 }, frameRate: { ideal: 15 } } });
    return new Promise(done => {
      const title = { photo: 'Take a picture', video: 'Record a video', audio: 'Voice note' }[mode];
      const stage = h('div', { class: 'stage ' + mode }), info = h('div', { class: 'recline', role: 'status' }), bar = h('div', { class: 'recbar' });
      let url = '', rec = null, frame = 0, timer = 0, sound = null, open = true;
      const button = (label, cls, onclick) => h('button', { type: 'button', class: 'recbtn ' + cls, onclick }, label);
      const quiet = () => { cancelAnimationFrame(frame); clearInterval(timer); if (sound) { sound.close(); sound = null; } };
      const forget = () => { if (url) URL.revokeObjectURL(url); url = ''; };
      // Closes everything at once: the camera light goes off, and the file, if any, goes to the message box.
      const end = file => { if (!open) return; open = false; quiet(); if (rec && rec.state !== 'inactive') rec.stop(); stream.getTracks().forEach(t => t.stop()); forget(); if (box.open) box.close(); box.remove(); done(file); };
      const box = h('dialog', { class: 'studio', 'aria-label': title, onclose: () => end(null) },
        h('div', { class: 'studiohead' }, h('b', {}, title), h('button', { type: 'button', class: 'x', 'aria-label': 'Close', onclick: () => end(null) }, '✕')), stage, info, bar);
      const live = () => { const v = h('video', { autoplay: true, muted: true, playsInline: true }); v.srcObject = stream; stage.replaceChildren(v); return v; };
      // The result, before it is attached.
      function check(made, retry) {
        forget(); url = URL.createObjectURL(made); const k = Media.kind(made);
        stage.replaceChildren(k === 'img' ? h('img', { src: url, alt: 'Your picture' }) : h(k, { src: url, controls: true, 'aria-label': 'Your recording' }));
        info.replaceChildren(`${Math.max(1, Math.round(made.size / 1024))} KB`);
        bar.replaceChildren(button(mode === 'photo' ? 'Take again' : 'Record again', '', retry), button('Attach', 'main', () => end(made))); bar.lastChild.focus();
      }
      function shoot() {
        const v = live(); info.replaceChildren(); const go = button('', 'shutter', () => {
          const c = h('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
          c.toBlob(b => { if (open && b) check(new File([b], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }), shoot); }, 'image/jpeg', 0.85);
        }); go.setAttribute('aria-label', 'Take picture'); bar.replaceChildren(go); go.focus();
      }
      // Bars that follow the real loudness, so a silent microphone is noticed at once.
      function bars() {
        const c = h('canvas', { class: 'wave', width: 640, height: 160 }), g = c.getContext('2d'), past = Array(64).fill(0); let last = 0; stage.replaceChildren(c);
        sound = new AudioContext(); sound.resume(); const ear = sound.createAnalyser(); ear.fftSize = 1024; sound.createMediaStreamSource(stream).connect(ear); const data = new Uint8Array(ear.fftSize);
        const paint = t => {
          frame = requestAnimationFrame(paint); if (t - last < 55) return; last = t; ear.getByteTimeDomainData(data);
          let sum = 0; for (const v of data) sum += (v - 128) ** 2; past.push(Math.min(1, Math.sqrt(sum / data.length) / 34)); past.shift();
          g.clearRect(0, 0, 640, 160); g.fillStyle = '#0a73eb'; past.forEach((v, i) => { const x = i * 10 + 2, y = Math.max(6, v * 148); g.beginPath(); g.roundRect(x, 80 - y / 2, 6, y, 3); g.fill(); });
        }; frame = requestAnimationFrame(paint);
      }
      function begin() {
        const kind = Media.kinds[mode], type = kind.types.find(t => MediaRecorder.isTypeSupported(t)), parts = []; let size = 0; const from = performance.now();
        if (mode === 'audio') bars(); else live();
        rec = new MediaRecorder(stream, { ...kind.opts, ...(type ? { mimeType: type } : {}) });
        rec.ondataavailable = e => { parts.push(e.data); size += e.data.size; if (mode === 'video' && size > 560 * 1024 && rec.state === 'recording') rec.stop(); };
        rec.onstop = () => { quiet(); if (!open) return; const t = rec.mimeType.split(';')[0], ext = t === 'audio/mp4' ? 'm4a' : t.split('/')[1]; const again = mode === 'audio' ? begin : ready;
          info.replaceChildren(h('span', { class: 'sending' }, 'Preparing', h('i', {}), h('i', {}), h('i', {}))); bar.replaceChildren();
          Media.finish(new File(parts, `${kind.name}-${Date.now()}.${ext}`, { type: t })).then(f => { if (open) check(f, again); }, e => { console.error(e); if (open) { info.replaceChildren(h('span', { class: 'bad' }, e.message)); bar.replaceChildren(button('Record again', 'main', again)); } }); };
        const clock = h('b', {}, '0:00'); info.replaceChildren(h('span', { class: 'live' }, h('i', {}), 'Recording'), clock, h('span', { class: 'muted' }, 'of ' + Media.time(kind.most)));
        timer = setInterval(() => { const s = (performance.now() - from) / 1000; clock.textContent = Media.time(s); if (s >= kind.most && rec.state === 'recording') rec.stop(); }, 200);
        const stop = button('Stop', 'stop', () => rec.state === 'recording' && rec.stop()); bar.replaceChildren(stop); stop.focus(); rec.start(500);
      }
      function ready() { live(); info.replaceChildren(h('span', { class: 'muted' }, `Up to ${Media.kinds.video.most} seconds`)); const go = button('Start recording', 'main', begin); bar.replaceChildren(go); go.focus(); }
      document.body.append(box); box.showModal();
      try { ({ photo: shoot, video: ready, audio: begin })[mode](); } catch (e) { console.error(e); end(null); }
    });
  },
};
