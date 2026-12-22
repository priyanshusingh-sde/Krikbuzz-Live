const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export async function getHealth(signal) {
  const response = await fetch(`${API_BASE}/api/health`, { signal });
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  return response.json();
}
