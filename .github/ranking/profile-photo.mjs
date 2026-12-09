export function imageFormat(bytes){
  return bytes[0]===255 && bytes[1]===216 && bytes[2]===255 ? 'image/jpeg' :
    bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71 ? 'image/png' :
    String.fromCharCode(...bytes.slice(0,4))==='RIFF' && String.fromCharCode(...bytes.slice(8,12))==='WEBP' ? 'image/webp' : '';
}

async function profileFetch(url, get) {
  const res = await get(url, {cache:'no-store', redirect:'error', signal:AbortSignal.timeout(8000)});
  if (!res.ok) throw Error('Profile service unavailable');
  return res;
}

export async function officialPhoto(member, sourceId, get = fetch) {
  let url;
  if (member.platform === '17LIVE') {
    if (!/^[a-f\d-]{36}$/i.test(sourceId)) throw Error('Unverified 17LIVE account');
    const profile = await (await profileFetch('https://wap-api.17app.co/api/v1/users/'+sourceId+'/info?onLive=1',get)).json();
    if (profile.userID !== sourceId || !/^[a-z\d._-]+\.(?:jpg|jpeg|png|webp)$/i.test(profile.picture)) throw Error('Unverified 17LIVE photo');
    url = 'https://cdn.17app.co/THUMBNAIL_'+profile.picture;
  } else {
    const profileURL = 'https://www.bigo.tv/user/'+encodeURIComponent(sourceId);
    const html = await (await profileFetch(profileURL,get)).text();
    const tag = html.match(/<img\b[^>]*\balt="Profile photo"[^>]*>/i)?.[0];
    const canonical = html.match(/<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/i)?.[1];
    if (canonical !== profileURL || !tag) throw Error('Unverified BIGO account');
    url = new URL(tag.match(/\bsrc="([^"]+)"/i)?.[1].replaceAll('&amp;','&'));
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.bigo.sg') || url.username || url.password || url.port) throw Error('Unverified BIGO image');
  }
  const response = await profileFetch(url,get);
  if (Number(response.headers.get('content-length')) > 2000000) throw Error('Image too large');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > 2000000 || bytes.length < 12) throw Error('Invalid image');
  const mime = imageFormat(bytes);
  if (!mime) throw Error('Invalid image format');
  return {bytes,mime};
}

