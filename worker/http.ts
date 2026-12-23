// Tiny HTTP helpers for the Worker.
export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
export const err = (message: string, status = 400) => json({ error: message }, status);
