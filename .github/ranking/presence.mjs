const maxAge = 4 * 60 * 1000;

async function readPresence(target, get) {
  const id = target.sourceId;
  const options = {cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000)};
  if (target.platform === '17LIVE') {
    const res = await get('https://wap-api.17app.co/api/v1/users/' + encodeURIComponent(id) + '/info?onLive=1', options);
    if (!res.ok) throw Error('17LIVE profile unavailable');
    const data = await res.json();
    const stream = data.onliveInfo?.liveStreamID;
    if (data.userID !== id || typeof stream !== 'string') return null;
    if (stream === '') return false;
    return /^[1-9]\d*$/.test(stream) && stream === String(data.roomID) ? true : null;
  }
  if (target.platform !== 'BIGO') return null;
  const url = 'https://www.bigo.tv/' + encodeURIComponent(id);
  const res = await get(url, options);
  if (!res.ok) throw Error('BIGO room unavailable');
  const html = await res.text();
  const canonical = html.match(/<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/i)?.[1];
  const deepLink = html.match(/<meta\b[^>]*\bproperty="al:ios:url"[^>]*\bcontent="([^"]+)"/i)?.[1];
  if (canonical !== url || !deepLink) return null;
  const room = new URL(deepLink.replaceAll('&amp;', '&'));
  if (room.protocol !== 'bigolive:' || room.hostname !== 'livevideoshow' ||
      !/^[1-9]\d*$/.test(room.searchParams.get('uid') || '')) return null;
  const roomId = room.searchParams.get('roomid');
  if (roomId === '0') return false;
  return /^[1-9]\d*$/.test(roomId || '') ? true : null;
}

export async function syncPresence(origin, headers, targets, get = fetch) {
  const records = [];
  for (let i = 0; i < targets.length; i += 4) {
    await Promise.all(targets.slice(i, i + 4).map(async target => {
      const observed = Date.now();
      let live = null;
      try { live = await readPresence(target, get); } catch { /* Treat unreadable sources as unknown. */ }
      records.push({id: target.id, sourceId: target.sourceId, observed, live});
    }));
  }
  if (!records.length) return;
  const res = await get(origin + '/api/profile-presence', {method: 'POST',
    headers: {...headers, 'content-type': 'application/json'}, body: JSON.stringify(records),
    redirect: 'error', signal: AbortSignal.timeout(20000)});
  if (!res.ok) throw Error('Presence publish HTTP ' + res.status);
  const valid = records.filter(r => r.live !== null && Date.now() - r.observed < maxAge);
  console.log('Official broadcast status:', valid.length, '/', records.length, 'confirmed,', valid.filter(r => r.live).length, 'live');
}
