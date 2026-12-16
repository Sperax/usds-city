/**
 * Sharing a conversation: a link that carries the conversation itself (no
 * server, nothing stored), and a 1200×630 card image drawn on a canvas, sent
 * through the system share sheet where there is one and downloaded where
 * there is not.
 *
 * The talk shape is small and flat: {names: [a, b], topic, lines: [{s: 0|1, text}], source}.
 * encodeTalk/decodeTalk have no DOM dependency, so Node tests can use them.
 */

export const SITE = 'https://usds-city.pages.dev/';
const LIMITS = { name: 40, topic: 60, text: 200, source: 60, lines: 8 };

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function b64url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Clean any talk-like object into the share shape; null when there is nothing to share. */
export function normalizeTalk(t) {
  if (!t || typeof t !== 'object') return null;
  const names = Array.isArray(t.names) ? t.names.slice(0, 2).map((n) => clip(n, LIMITS.name)) : [];
  if (names.length !== 2 || !names[0] || !names[1]) return null;
  const lines = (Array.isArray(t.lines) ? t.lines : [])
    .slice(0, LIMITS.lines)
    .map((l) => ({ s: Number(l?.s) === 1 ? 1 : 0, text: clip(l?.text, LIMITS.text) }))
    .filter((l) => l.text);
  if (!lines.length) return null;
  return { names, topic: clip(t.topic, LIMITS.topic), lines, source: clip(t.source, LIMITS.source) };
}

/** Talk → URL-safe string: compact JSON as base64url. */
export function encodeTalk(talk) {
  const t = normalizeTalk(talk);
  if (!t) return null;
  const compact = { n: t.names, t: t.topic, l: t.lines.map((l) => [l.s, l.text]), s: t.source };
  return b64url(new TextEncoder().encode(JSON.stringify(compact)));
}

/** URL string → talk, or null for anything malformed. Everything is clipped and later escaped on display. */
export function decodeTalk(str) {
  if (typeof str !== 'string' || !str || str.length > 6000 || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  try {
    const c = JSON.parse(new TextDecoder().decode(unb64url(str)));
    return normalizeTalk({ names: c.n, topic: c.t, lines: Array.isArray(c.l) ? c.l.map((x) => ({ s: x?.[0], text: x?.[1] })) : [], source: c.s });
  } catch {
    return null;
  }
}

export function talkLink(talk, base = SITE) {
  const code = encodeTalk(talk);
  return code ? `${base.replace(/[?#].*$/, '')}?talk=${code}` : null;
}

// ── The card ────────────────────────────────────────────────────

function wrap(ctx, text, width) {
  const words = text.split(' ');
  const out = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > width && line) {
      out.push(line);
      line = w;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Draw the share card. Returns the canvas (1200×630, the size link previews use). */
export function drawCard(talk, canvas = document.createElement('canvas')) {
  const t = normalizeTalk(talk);
  const W = 1200;
  const H = 630;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const font = (w, px) => `${w} ${px}px Inter, "Segoe UI", system-ui, -apple-system, sans-serif`;

  // Night sky with a warm glow from the fire pit.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#120f1a');
  bg.addColorStop(1, '#1d1410');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.82, H * 1.05, 20, W * 0.82, H * 1.05, 520);
  glow.addColorStop(0, 'rgba(255, 150, 60, 0.35)');
  glow.addColorStop(1, 'rgba(255, 150, 60, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  // String lights along the top.
  for (let i = 0; i < 24; i++) {
    const x = 30 + i * 49;
    const y = 26 + Math.sin(i * 0.55) * 7;
    ctx.fillStyle = ['#ffd27a', '#ffb54a', '#ff5fa8', '#7cf2c8'][i % 4];
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.fillStyle = '#7cf2c8';
  ctx.font = font(700, 22);
  ctx.fillText('OVERHEARD IN USDs CITY', 64, 86);
  ctx.fillStyle = '#f3efe8';
  ctx.font = font(700, 40);
  const title = t ? `${t.names[0]} & ${t.names[1]}${t.topic ? ` · ${t.topic}` : ''}` : 'USDs City';
  ctx.fillText(wrap(ctx, title, W - 128)[0], 64, 136);

  // Speech bubbles, alternating sides, as many as fit.
  let y = 172;
  const maxW = 760;
  for (const l of t?.lines || []) {
    ctx.font = font(500, 26);
    const rows = wrap(ctx, l.text, maxW - 48).slice(0, 3);
    const h = 26 + rows.length * 34 + 30;
    if (y + h > H - 70) break;
    const width = Math.min(maxW, Math.max(...rows.map((r) => ctx.measureText(r).width)) + 48);
    const x = l.s === 0 ? 64 : W - 64 - width;
    roundRect(ctx, x, y, width, h, 22);
    ctx.fillStyle = l.s === 0 ? 'rgba(255, 255, 255, 0.10)' : 'rgba(124, 242, 200, 0.18)';
    ctx.fill();
    ctx.fillStyle = l.s === 0 ? '#ffb54a' : '#7cf2c8';
    ctx.font = font(700, 18);
    ctx.fillText(t.names[l.s], x + 24, y + 30);
    ctx.fillStyle = '#f3efe8';
    ctx.font = font(500, 26);
    rows.forEach((r, i) => ctx.fillText(r, x + 24, y + 64 + i * 34));
    y += h + 14;
  }

  ctx.fillStyle = 'rgba(243, 239, 232, 0.55)';
  ctx.font = font(500, 20);
  const credit = t?.source && t.source !== 'scripted' ? 'Written live by a free LLM' : 'Scripted small talk';
  ctx.fillText(`${credit} · a night on the square where AI agents pay each other in USDs`, 64, H - 34);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#7cf2c8';
  ctx.font = font(700, 20);
  ctx.fillText('usds-city.pages.dev', W - 64, H - 34);
  ctx.textAlign = 'left';
  return canvas;
}

/**
 * Share a conversation: the system share sheet with the card image where the
 * browser can share files, otherwise download the card and copy the link.
 * Resolves to a short status for the person: 'shared', 'downloaded', 'cancelled' or 'failed'.
 */
export async function shareTalk(talk, base = SITE) {
  const t = normalizeTalk(talk);
  if (!t) return 'failed';
  const url = talkLink(t, base);
  const blob = await new Promise((resolve) => drawCard(t).toBlob(resolve, 'image/png'));
  const name = `usds-city-${t.names.join('-').toLowerCase().replace(/[^a-z0-9-]+/g, '')}.png`;
  const file = blob && typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;
  const text = `Overheard in USDs City: ${t.names[0]} & ${t.names[1]}${t.topic ? ` on ${t.topic}` : ''}`;
  try {
    if (file && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Overheard in USDs City', text: `${text}\n${url}` });
      return 'shared';
    }
    if (navigator.share && !file) {
      await navigator.share({ title: 'Overheard in USDs City', text, url });
      return 'shared';
    }
  } catch (e) {
    if (e?.name === 'AbortError') return 'cancelled';
    // Share sheet refused: fall through to download + copy.
  }
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // Clipboard blocked: the downloaded card is still worth having.
  }
  if (!blob) return 'failed';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}
