let access = sessionStorage.getItem('savefood.access');
let refresh = sessionStorage.getItem('savefood.refresh');
let renewing;

export function setTokens(tokens = {}) {
  access = tokens.access || null;
  refresh = tokens.refresh || null;
  for (const [name, value] of [['access', access], ['refresh', refresh]]) {
    if (value) sessionStorage.setItem('savefood.' + name, value);
    else sessionStorage.removeItem('savefood.' + name);
  }
}

export const hasSession = () => Boolean(access);

export async function api(path, { method = 'GET', body, auth = true, headers: extraHeaders = {} } = {}, retry = true) {
  const headers = { ...extraHeaders };
  if (auth && access) headers.Authorization = `Bearer ${access}`;
  const multipart = body instanceof FormData;
  if (body && !multipart) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/v1/' + path, {
    method, headers, body: body ? (multipart ? body : JSON.stringify(body)) : undefined,
  });
  if (response.status === 401 && auth && refresh && retry) {
    if (!renewing) renewing = api('auth/token/refresh/', {
      method: 'POST', body: { refresh }, auth: false,
    }).then(tokens => setTokens({ refresh, ...tokens })).catch(error => {
      setTokens(); throw error;
    }).finally(() => { renewing = null; });
    await renewing;
    return api(path, { method, body, auth }, false);
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({ detail: 'Сервер вернул неожиданный ответ.' }));
  if (!response.ok) {
    if (response.status === 401 && auth) setTokens();
    const message = data.detail || Object.entries(data).map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`).join('; ');
    throw new Error(String(message || `Ошибка ${response.status}`));
  }
  return data;
}

export async function all(path) {
  const rows = [];
  let next = path;
  while (next) {
    const page = await api(next);
    if (Array.isArray(page)) return page;
    rows.push(...page.results);
    next = page.next ? new URL(page.next, location.origin).pathname.replace('/api/v1/', '') + new URL(page.next, location.origin).search : null;
  }
  return rows;
}
