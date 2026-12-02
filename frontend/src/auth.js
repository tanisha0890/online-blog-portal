const API =
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '/api' : 'http://localhost:4000/api');

async function request(path, payload, token) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('Cannot reach the login server. Make sure the API is running and Supabase is reachable.');
  }

  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Authentication failed. Please try again.');
  return result;
}

export async function registerAccount(account) {
  return request('/auth/register', account);
}

export async function signIn(identity, password) {
  const result = await request('/auth/login', { identity, password });
  const token = result.session?.access_token;
  if (!token || !result.user) throw new Error('The server did not return a valid login session.');
  localStorage.setItem('cms-token', token);
  if (result.session?.refresh_token) {
    localStorage.setItem('cms-refresh-token', result.session.refresh_token);
  }
  localStorage.setItem('cms-user', JSON.stringify(result.user));
  return result.user;
}

export async function refreshAuthSession() {
  const refreshToken = localStorage.getItem('cms-refresh-token');
  if (!refreshToken) return null;
  const result = await request('/auth/refresh', { refresh_token: refreshToken });
  const token = result.session?.access_token;
  if (!token || !result.user) return null;
  localStorage.setItem('cms-token', token);
  if (result.session?.refresh_token) {
    localStorage.setItem('cms-refresh-token', result.session.refresh_token);
  }
  localStorage.setItem('cms-user', JSON.stringify(result.user));
  return result.user;
}

export async function signOut(token) {
  if (token) {
    try {
      await request('/auth/logout', {}, token);
    } catch {
      // Clear the browser session even if the API is temporarily unavailable.
    }
  }
  localStorage.removeItem('cms-token');
  localStorage.removeItem('cms-refresh-token');
  localStorage.removeItem('cms-user');
}
