// Función "publico": la usa la página publico.html (personas de afuera, sin cuenta).
//  - accion "ver": lista lo que hay disponible (sin cajas, préstamos ni personas).
//  - accion "pedir": guarda una solicitud de préstamo y avisa al grupo.
// Solo funciona con un enlace activo de la tabla "public_links".
// Se pega en Supabase → Edge Functions → Deploy new function → "publico".
// Esta función NO pide sesión ("Verify JWT" apagado): la protege el enlace.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (b, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function claveServidor() {
  const vieja = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (vieja) return vieja;
  const una = Deno.env.get('SUPABASE_SECRET_KEY');
  if (una) return una;
  const todas = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
  return todas.default || Object.values(todas)[0];
}

const corto = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const MAX_POR_HORA = 40;   // solicitudes por enlace en una hora (para que nadie llene la lista)

async function todas(admin, tabla, columnas, filtro = (q) => q) {
  const filas = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await filtro(admin.from(tabla).select(columnas)).order('id').range(i, i + 999);
    if (error) throw error;
    filas.push(...data);
    if (data.length < 1000) return filas;
  }
}

// Unidades que no están libres: prestadas o apartadas para un proyecto del grupo.
async function prestadasPor(admin, ids = null) {
  const activos = (col) => (q) => (ids ? q.is(col, null).in('component_id', ids) : q.is(col, null));
  const [loans, apartados] = await Promise.all([
    todas(admin, 'loans', 'id, component_id, quantity', activos('returned_at')),
    todas(admin, 'reservations', 'id, component_id, quantity', activos('released_at')).catch(() => []),
  ]);
  const m = new Map();
  for (const l of [...loans, ...apartados]) m.set(l.component_id, (m.get(l.component_id) || 0) + l.quantity);
  return m;
}

async function ver(admin) {
  const [components, prest] = await Promise.all([
    todas(admin, 'components', 'id, name, category, quantity, photo_url, notes'),
    prestadasPor(admin),
  ]);
  const items = components
    .map((c) => ({ id: c.id, name: c.name, category: c.category, disponibles: Math.max(0, c.quantity - (prest.get(c.id) || 0)), photo_url: c.photo_url, notes: c.notes || '' }))
    .filter((c) => c.disponibles > 0)
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
  return json({ items });
}

async function avisar(admin, titulo, cuerpo) {
  const pub = Deno.env.get('VAPID_PUBLIC_KEY'), priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return;
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:inventario@example.com', pub, priv);
  const { data: subs } = await admin.from('push_subscriptions').select('*');
  const payload = JSON.stringify({ title: titulo, body: cuerpo, tag: `solicitud-${Date.now()}`, url: '#prestamos' });
  await Promise.all((subs || []).map(async (s) => {
    try { await webpush.sendNotification(s.subscription, payload, { TTL: 60 * 60 * 24 }); } catch (e) {
      const code = e.statusCode;
      if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
    }
  }));
}

async function pedir(admin, token, b) {
  if (b.sitio) return json({ ok: true });   // campo trampa: lo llenan los robots, no las personas
  const nombre = corto(b.nombre, 80), contacto = corto(b.contacto, 80), mensaje = corto(b.mensaje, 300);
  if (nombre.length < 2) return json({ error: 'Escribe tu nombre.' }, 400);
  if (contacto.replace(/\D/g, '').length < 7 && !/\S+@\S+\.\S+/.test(contacto)) return json({ error: 'Escribe tu celular o tu correo para que te puedan contactar.' }, 400);
  const pedidos = (Array.isArray(b.items) ? b.items : []).slice(0, 10)
    .map((x) => ({ id: String(x.component_id || ''), n: Math.round(Number(x.quantity)) }))
    .filter((x) => /^[0-9a-f-]{36}$/i.test(x.id) && x.n > 0);
  if (!pedidos.length) return json({ error: 'Elige al menos un componente.' }, 400);

  const hace1h = new Date(Date.now() - 3600e3).toISOString();
  const { count } = await admin.from('loan_requests').select('id', { count: 'exact', head: true }).eq('link_token', token).gte('created_at', hace1h);
  if ((count || 0) >= MAX_POR_HORA) return json({ error: 'Llegaron muchas solicitudes en la última hora. Intenta más tarde.' }, 429);

  const ids = [...new Set(pedidos.map((x) => x.id))];
  const [{ data: comps, error }, prest] = await Promise.all([
    admin.from('components').select('id, name, quantity').in('id', ids),
    prestadasPor(admin, ids),
  ]);
  if (error) throw error;
  const porId = new Map(comps.map((c) => [c.id, c]));
  const ahora = new Date().toISOString();
  const filas = [];
  for (const x of pedidos) {
    const c = porId.get(x.id);
    if (!c) return json({ error: 'Uno de los componentes ya no está. Recarga la página.' }, 409);
    const disp = Math.max(0, c.quantity - (prest.get(c.id) || 0));
    if (x.n > disp) return json({ error: disp ? `De «${c.name}» solo hay ${disp} disponible${disp === 1 ? '' : 's'}.` : `«${c.name}» ya no está disponible.` }, 409);
    filas.push({ component_id: c.id, component_name: c.name, quantity: x.n, requester_name: nombre, requester_contact: contacto, message: mensaje, status: 'pendiente', link_token: token, created_at: ahora });
  }
  const ins = await admin.from('loan_requests').insert(filas);
  if (ins.error) throw ins.error;

  const que = filas.map((f) => `${f.quantity} × ${f.component_name}`).join(', ');
  const uno = filas.length === 1;
  await admin.from('activity').insert({
    kind: 'solicitud', component_id: uno ? filas[0].component_id : null, component_name: uno ? filas[0].component_name : null,
    actor_email: null, actor_name: `${nombre} (de afuera)`, detail: `pide prestado: ${que}`,
  });
  await avisar(admin, 'Solicitud de préstamo', `${nombre} pide prestado: ${que}`).catch((e) => console.error('push', e.message));
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL'), claveServidor());
    const b = await req.json().catch(() => ({}));
    const token = String(b.token || '').trim();
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return json({ error: 'Este enlace no es válido.' }, 404);
    const { data: link } = await admin.from('public_links').select('token, active').eq('token', token).maybeSingle();
    if (!link?.active) return json({ error: 'Este enlace ya no está activo. Pídele uno nuevo al grupo.' }, 404);
    return b.accion === 'pedir' ? await pedir(admin, token, b) : await ver(admin);
  } catch (e) {
    console.error(e);
    return json({ error: 'Algo falló. Intenta de nuevo en un momento.' }, 500);
  }
});
