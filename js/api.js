// Acesso a dados (Supabase). O RLS garante que cada utente só recebe as suas linhas.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { kv, queue } from './store.js';
import { todayISO, weekStart, addDays } from './ui.js';

export const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'fs-auth' },
});

export async function currentUser() {
  const { data } = await sb.auth.getSession();
  const user = data.session?.user; if (!user) return null;
  let profile = null;
  if (navigator.onLine) {
    const r = await sb.from('profiles').select('*').eq('id', user.id).single();
    profile = r.data; if (profile) kv.set('profile:' + user.id, profile);
  }
  profile ??= await kv.get('profile:' + user.id);
  return profile ? { user, profile } : null;
}

/** Programa ativo + itens + conclusões da semana. Usa a cópia local se estiver offline. */
export async function loadPatientData(uid) {
  const key = 'patient:' + uid; const ws = weekStart(todayISO());
  if (!navigator.onLine) return { ...(await kv.get(key)), offline: true };
  try {
    const [p, c] = await Promise.all([
      sb.from('programs').select('id,title,start_date,end_date,active,program_items(id,sets,reps,duration_sec,days_of_week,note,position,exercises(id,title,instructions,video_path,video_url))')
        .eq('active', true).order('created_at'),
      sb.from('completions').select('id,item_id,done_on').gte('done_on', addDays(ws, -21)),
    ]);
    if (p.error || c.error) throw p.error || c.error;
    const pending = await queue.all();
    const data = { programs: p.data, completions: mergePending(c.data, pending), savedAt: Date.now() };
    kv.set(key, data); return data;
  } catch {
    const cached = await kv.get(key); if (cached) return { ...cached, offline: true }; throw new Error('sem dados');
  }
}
function mergePending(list, pending) {
  let out = [...list];
  for (const op of pending) {
    if (op.type === 'done') out.push({ id: 'local-' + op.id, item_id: op.item_id, done_on: op.done_on });
    if (op.type === 'undo') out = out.filter((c) => !(c.item_id === op.item_id && c.done_on === op.done_on));
  }
  return out;
}

export function itemsForDay(programs, iso) {
  const dow = ((new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1;
  return (programs ?? []).filter((g) => g.start_date <= iso && (!g.end_date || g.end_date >= iso))
    .flatMap((g) => (g.program_items ?? []).filter((i) => i.days_of_week.includes(dow)))
    .sort((a, b) => a.position - b.position);
}

/** Marca ou desmarca um exercício. Offline: fica na fila e atualiza a cópia local. */
export async function setDone(uid, itemId, iso, done) {
  const key = 'patient:' + uid; const cached = await kv.get(key);
  if (cached) {
    cached.completions = done ? [...cached.completions, { id: 'tmp', item_id: itemId, done_on: iso }]
      : cached.completions.filter((c) => !(c.item_id === itemId && c.done_on === iso));
    await kv.set(key, cached);
  }
  if (!navigator.onLine) { await queue.add({ type: done ? 'done' : 'undo', item_id: itemId, done_on: iso, uid }); return 'queued'; }
  const r = done
    ? await sb.from('completions').upsert({ item_id: itemId, patient_id: uid, done_on: iso }, { onConflict: 'item_id,done_on', ignoreDuplicates: true })
    : await sb.from('completions').delete().eq('item_id', itemId).eq('done_on', iso);
  if (r.error) { await queue.add({ type: done ? 'done' : 'undo', item_id: itemId, done_on: iso, uid }); return 'queued'; }
  return 'ok';
}

export async function flushQueue() {
  if (!navigator.onLine) return 0;
  const ops = await queue.all(); let n = 0;
  for (const op of ops) {
    const r = op.type === 'done'
      ? await sb.from('completions').upsert({ item_id: op.item_id, patient_id: op.uid, done_on: op.done_on }, { onConflict: 'item_id,done_on', ignoreDuplicates: true })
      : await sb.from('completions').delete().eq('item_id', op.item_id).eq('done_on', op.done_on);
    if (!r.error || /violates row-level|foreign key/i.test(r.error.message)) { await queue.remove(op.id); n++; }
  }
  return n;
}

// Vídeos ---------------------------------------------------------------
const VCACHE = 'videos-v1';
const vkey = (id) => new URL(`__video/${id}`, location.href.split('#')[0]).href;
export function isExternalPage(url) { return /youtube\.com|youtu\.be|vimeo\.com/i.test(url ?? ''); }
export async function videoSrc(ex) {
  if ('caches' in window) { const hit = await caches.open(VCACHE).then((c) => c.match(vkey(ex.id))); if (hit) return URL.createObjectURL(await hit.blob()); }
  if (!navigator.onLine) return null;
  if (ex.video_path) { const { data } = await sb.storage.from('exercise-videos').createSignedUrl(ex.video_path, 3600); return data?.signedUrl ?? null; }
  if (ex.video_url && !isExternalPage(ex.video_url)) return ex.video_url;
  return null;
}
export async function isVideoSaved(id) { return 'caches' in window && !!(await caches.open(VCACHE).then((c) => c.match(vkey(id)))); }
export async function saveVideo(ex) {
  const src = ex.video_path ? (await sb.storage.from('exercise-videos').createSignedUrl(ex.video_path, 600)).data?.signedUrl : ex.video_url;
  if (!src) throw new Error('Sem vídeo');
  const res = await fetch(src); if (!res.ok) throw new Error('Falhou');
  await (await caches.open(VCACHE)).put(vkey(ex.id), new Response(await res.blob(), { headers: { 'Content-Type': res.headers.get('Content-Type') || 'video/mp4' } }));
}

export async function callFn(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    let msg = 'Não foi possível concluir. Tente de novo.';
    try { msg = (await error.context.json()).error || msg; } catch { /* mensagem genérica */ }
    throw new Error(msg);
  }
  return data;
}
