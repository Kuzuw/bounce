// Mac sınaması: komutlar ve motorlar gerçekten çalışıyor mu? Sonuçlar günlüğe yazılır.
addEventListener('load', () => setTimeout(async () => {
  const call = (name, args) => __TAURI_INTERNALS__.invoke(name, args), all = {};
  const tell = (name) => call('diary_note', { lines: [`SINAMA ${JSON.stringify([name, ...all[name]])}`] });
  const run = async (name, work) => { const began = Date.now(); try { all[name] = [true, await work(), Date.now() - began]; } catch (error) { all[name] = [false, String(error?.message ?? error)]; } await tell(name); };
  const song = '/tmp/bounce sınama/konuşma.wav';
  await run('analiz', async () => Object.keys((await call('track_analyze', { path: song })).analysis ?? {}).length);
  await run('ses', async () => { const { load } = await import(`${location.origin}/js/audio.js`); const audio = await load({ path: song, modified: 1 }, { keep: false }); return [audio.numberOfChannels, audio.length]; });
  await run('indirici kur', () => call('media_setup', { id: 'a' }));
  for (const kind of ['mp3', 'flac', 'm4a']) await run(`çevir ${kind}`, () => call('media_make', { id: kind, from: song, kind, height: null }));
  await run('indir', () => call('media_make', { id: 'sc', from: 'https://soundcloud.com/forss/flickermood', kind: 'mp3', height: null }));
  await run('söz modeli', () => call('lyrics_download', { id: 'hizli' }));
  await run('söz', async () => (await call('lyrics_start', { path: song, quality: 'hizli', language: 'en', text: '' })).lines.flat().map((word) => word.text).join(' '));
  await run('motor denemesi', () => call('engine_check', {}));
  await run('video', async () => { const ask = (codec) => VideoEncoder.isConfigSupported({ codec, width: 1080, height: 1920, bitrate: 8e6, framerate: 30 }).then((one) => one.supported); return { h264: await ask('avc1.640028'), aac: typeof AudioEncoder === 'undefined' ? 'yok' : (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 192000 })).supported }; });
  for (const page of ['shorts', 'beat', 'visual', 'cover', 'download', 'tools']) await run(`sayfa ${page}`, async () => { document.getElementById('studio').click(); await new Promise((go) => setTimeout(go, 500)); const names = { shorts: 'Shorts', beat: 'Beat', visual: 'Visualizer', cover: 'Cover', download: 'Downloader', tools: 'Tools' }; document.querySelector('.more-pages[aria-expanded="false"]')?.click(); [...document.querySelectorAll('#rail button')].find((one) => one.title === names[page]).click(); await new Promise((go) => setTimeout(go, 1500)); return document.querySelector(page === 'visual' ? '#visual' : '#view').innerText.slice(0, 60); });
  all.bitti = [true]; await tell('bitti');
}, 4000));
