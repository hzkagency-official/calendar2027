import {setTimeout as wait} from 'node:timers/promises';

export async function request(url, init = {}, send = fetch, pause = wait) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await send(url, {...init, redirect:'error', signal:AbortSignal.timeout(15000)});
    } catch (error) {
      if (attempt === 2) throw error;
    }
    if (response && (attempt === 2 || ![408,409,429,500,502,503,504].includes(response.status))) return response;
    const advised = response?.headers.get('retry-after');
    const delay = advised == null ? 0 : /^\d+$/.test(advised) ? Number(advised)*1000 : Date.parse(advised)-Date.now();
    if (delay > 30000) return response;
    await response?.body?.cancel();
    await pause(Math.max((attempt+1)*1000, Number.isFinite(delay) ? delay : 0));
  }
}
