export function seatToken(id) {
  return localStorage.getItem('variation-lab-seat:' + id);
}

export async function gameRequest(id, action, body) {
  const path = id ? '/' + encodeURIComponent(id) : '';
  const suffix = action ? '/' + action : '';
  const token = id && seatToken(id);
  const data = await playRequest('games' + path + suffix, body,
    token ? { Authorization: 'Bearer ' + token } : {});
  if (data.token) localStorage.setItem('variation-lab-seat:' + data.id, data.token);
  return data;
}


export async function playRequest(path, body, headers = {}) {
  const response = await fetch(import.meta.env.BASE_URL + 'api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  let data;
  try { data = await response.json(); } catch {
    throw new Error('The game server is unavailable.');
  }
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}
