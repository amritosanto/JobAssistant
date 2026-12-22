export function referenceResponse(
  user: { userId: string; email: string } | null,
  seed?: string,
) {
  const headers = {
    "Cache-Control": "private, no-store",
    "Content-Type": "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
  };
  const unavailable = () => new Response(null, { status: 404, headers });
  if (!user?.userId || !seed) return unavailable();
  const [owner, data] = seed.split("|");
  if (!data || !owner || owner !== user.email.trim().toLowerCase())
    return unavailable();
  return new Response(
    Uint8Array.from(atob(data), (c) => c.charCodeAt(0)),
    { headers },
  );
}
