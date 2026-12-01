export function seatToken(id) {
  return localStorage.getItem('variation-lab-seat:' + id);
}

export async function gameRequest(id, action, body) {
  const path = id ? '/' + encodeURIComponent(id) : '';
  const suffix = action ? '/' + action : '';
  const token = id && seatToken(id);
  const response = await fetch(import.meta.env.BASE_URL + 'api/games' + path + suffix, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  if (data.token) localStorage.setItem('variation-lab-seat:' + data.id, data.token);
  return data;
}
