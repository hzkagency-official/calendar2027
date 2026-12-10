const dayMs = 86400000;
const jstDay = t => new Date(t + 9 * 3600000).toISOString().slice(0, 10);
const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id);
const ensure = (ok, message) => { if (!ok) throw Error(message); };

export function expectedDays(event, now) {
  const start = Date.parse(event.start), end = Date.parse(event.end) + 1000;
  ensure(jstDay(start) + 'T00:00:00+09:00' === event.start && (end-start) % dayMs === 0, '日単位で集計できない開催期間');
  ensure(now >= start && now < end, 'イベント期間外');
  const days = [];
  for (let t = start; t <= now; t += dayMs) days.push(t);
  return days;
}

// Bind the fetcher to its two published time references. The labels in this
// campaign mention May even though their timestamps and actual dates are December.
export function planContainers(event, refs, now) {
  const timeRefs = new Map(refs.number.map(r => [r.id, r]));
  const byDay = new Map();
  for (const f of refs.fetcher) {
    if (f.value?.type !== 'goapi.leaderboards.eventory') continue;
    const id = f.value.args[0];
    const start = timeRefs.get(f.id + '.starttime'), end = timeRefs.get(f.id + '.endtime');
    ensure(start && end && validId(id) && start.containerID === id && end.containerID === id, '公式の期間とコンテナIDが不一致');
    if (end.value - start.value !== 86400) continue;
    const startMs = start.value * 1000;
    ensure(!byDay.has(startMs) || byDay.get(startMs) === id, '同一日に異なる集計枠があります');
    byDay.set(startMs, id);
  }
  const days = expectedDays(event, now).map(start => ({start, id:byDay.get(start)}));
  validateCoverage(event, days, now);
  return days;
}

export function validateCoverage(event, days, now) {
  const starts = expectedDays(event, now);
  ensure(Array.isArray(days) && days.length === starts.length && days.every((x, i) => x.start === starts[i] && validId(x.id)), '期間内の日別コンテナが不足');
  ensure(new Set(days.map(d => d.id)).size === days.length, 'コンテナIDが重複');
}

async function json(url, timeoutMs = 9000) {
  const r = await fetch(url, {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(timeoutMs)});
  ensure(r.ok, '公式データの取得に失敗 HTTP ' + r.status);
  return r.json();
}

export async function loadContainer(id, get = json) {
  const rows = [], cursors = new Set(), users = new Set();
  let cursor = '';
  do {
    ensure(!cursors.has(cursor) && cursors.size < 500, 'ランキングのページ送りが異常');
    cursors.add(cursor);
    const url = new URL('https://wap-api.17app.co/api/v1/leaderboards/eventory');
    url.search = new URLSearchParams({containerID:id, cursor, count:'100'});
    const body = await get(url);
    if (body?.type !== id || !Array.isArray(body.data) || !Object.hasOwn(body, 'nextCursor')) {
      throw new IncompleteContainerError('コンテナ応答が不完全');
    }
    for (const r of body.data) {
      const u = r.userInfo;
      ensure(u && typeof u.userID === 'string' && u.userID && typeof u.displayName === 'string' &&
        Number.isSafeInteger(r.score) && r.score >= 0 && !users.has(u.userID), '日別行が不正または重複');
      users.add(u.userID);
      rows.push({name:u.displayName, profileId:u.userID, raw:r.score, photo:typeof u.picture==='string' && /^[a-z0-9._-]+$/i.test(u.picture)
        ? 'https://cdn.17app.co/THUMBNAIL_' + u.picture : undefined});
    }
    cursor = body.nextCursor;
    ensure(cursor === null || typeof cursor === 'string', 'ページ送りが不正');
  } while (cursor);
  return rows;
}

export class IncompleteContainerError extends Error {}

export async function readDay(day, get, now, pause) {
  const date = jstDay(day.start);
  for (const delay of [5000, 15000, 30000, 0]) {
    try {
      const rows = await loadContainer(day.id, get);
      if (!rows.length && day.start + dayMs <= now) {
        throw new IncompleteContainerError('終了した日の日別データが空です');
      }
      return rows;
    } catch (error) {
      if (!delay || !(error instanceof IncompleteContainerError)) {
        throw new Error(date + ' JST: ' + error.message, {cause: error});
      }
      console.warn(date + ' JST: ' + error.message + '。' + delay / 1000 + '秒後に再取得します');
      await pause(delay);
    }
  }
}

