// Ecrãs da fisioterapeuta.
import { sb, callFn } from './api.js';
import { render, esc, todayISO, weekStart, addDays, DOW, DOW_LONG, fmtDate, fmtDateTime, fmtShort, lisbonLocalToISO, dose, toast, busy, confirmDialog } from './ui.js';

const fail = (t) => render(`<h1>${esc(t)}</h1><p class="notice notice--error">Não foi possível carregar. Verifique a ligação e tente de novo.</p>`, t);
const pct = (d, p) => (p ? Math.round((d / p) * 100) : null);
const meter = (d, p) => { const v = pct(d, p); return v === null ? '<span class="muted">sem plano</span>'
  : `<span class="meter" role="img" aria-label="${v}% de adesão"><span data-w="${Math.min(v, 100)}"></span></span> <b>${v}%</b> <span class="muted">(${d}/${p})</span>`; };

/* ---------- Utentes (painel) ---------- */
export async function viewPatients() {
  const ws = weekStart(todayISO()); const since30 = addDays(todayISO(), -30);
  const [adh, missed] = await Promise.all([
    sb.rpc('weekly_adherence', { week_start: ws }),
    sb.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'missed').gte('starts_at', since30),
  ]);
  if (adh.error) return fail('Utentes');
  const rows = adh.data; const week = new Date(Date.now() - 7 * 864e5).toISOString();
  const active = rows.filter((r) => r.last_seen_at && r.last_seen_at >= week).length;
  const doneW = rows.reduce((a, r) => a + r.done, 0); const planW = rows.reduce((a, r) => a + r.planned, 0);
  render(`<div class="between ai-end head row"><div><h1>Utentes</h1><p>Semana de ${esc(fmtDate(ws))}</p></div>
    <a class="btn btn--primary" href="#/utentes/novo">Novo utente</a></div>
  <ul class="stats" aria-label="Indicadores">
    <li class="stat"><b>${active}</b><span>utentes ativos (abriram a app nos últimos 7 dias) de ${rows.length}</span></li>
    <li class="stat"><b>${doneW}</b><span>exercícios concluídos esta semana${planW ? ` de ${planW} previstos` : ''}</span></li>
    <li class="stat"><b>${missed.count ?? 0}</b><span>faltas nos últimos 30 dias</span></li>
  </ul>
  ${rows.length ? `<div class="mt-1 table-wrap"><table class="table"><caption class="visually-hidden">Adesão desta semana por utente</caption>
    <thead><tr><th scope="col">Utente</th><th scope="col">Adesão esta semana</th><th scope="col">Último acesso</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><th scope="row"><a href="#/utente/${r.patient_id}">${esc(r.full_name || 'Sem nome')}</a></th><td>${meter(r.done, r.planned)}</td><td>${r.last_seen_at ? esc(fmtShort(r.last_seen_at)) : '<span class="muted">nunca</span>'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="mt-1 notice">Ainda não há utentes. Crie o primeiro.</p>'}`, 'Utentes');
}

export function viewNewPatient() {
  render(`<p><a href="#/utentes">← Utentes</a></p><div class="head"><h1>Novo utente</h1><p>Cria a conta com uma palavra-passe temporária. O utente escolhe outra e dá o consentimento na primeira entrada.</p></div>
  <form id="f-new" class="card" novalidate>
    <div class="field"><label for="nm">Nome</label><input id="nm" type="text" autocomplete="off" maxlength="120" required></div>
    <div class="field"><label for="em">Email</label><input id="em" type="email" autocomplete="off" required></div>
    <div class="field"><label for="ph">Telemóvel (opcional)</label><input id="ph" type="tel" autocomplete="off" maxlength="20"></div>
    <p class="notice notice--error" id="err" role="alert" hidden></p>
    <button class="btn btn--primary" type="submit">Criar conta</button>
  </form><div id="out"></div>`, 'Novo utente');
  const f = document.getElementById('f-new');
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); const err = document.getElementById('err'); err.hidden = true;
    const b = f.querySelector('button'); busy(b, true, 'A criar…');
    try {
      const r = await callFn('create-patient', { full_name: f.nm.value, email: f.em.value, phone: f.ph.value || undefined });
      f.hidden = true;
      document.getElementById('out').innerHTML = `<div class="card stack"><h2 tabindex="-1" id="ok-h">Conta criada</h2>
        <p>Entregue estes dados ao utente (em papel ou de viva voz). A palavra-passe só aparece agora.</p>
        <p>Email: <b>${esc(f.em.value.trim().toLowerCase())}</b></p><p>Palavra-passe temporária: <code class="secret">${esc(r.password)}</code></p>
        <div class="row"><a class="btn btn--dark" href="#/utente/${r.id}">Prescrever programa</a><a class="btn btn--ghost" href="#/utentes">Voltar</a></div></div>`;
      document.getElementById('ok-h').focus();
    } catch (x) { busy(b, false); err.textContent = x.message; err.hidden = false; }
  });
}

/* ---------- Ficha do utente ---------- */
export async function viewPatient(_ctx, pid) {
  const ws = weekStart(todayISO());
  const [pr, progs, exs, appts, comp] = await Promise.all([
    sb.from('profiles').select('id,full_name,phone,consent_at,last_seen_at,role').eq('id', pid).single(),
    sb.from('programs').select('*, program_items(*, exercises(id,title))').eq('patient_id', pid).order('created_at', { ascending: false }),
    sb.from('exercises').select('id,title').order('title'),
    sb.from('appointments').select('*').eq('patient_id', pid).order('created_at', { ascending: false }).limit(10),
    sb.from('completions').select('item_id,done_on').eq('patient_id', pid).gte('done_on', addDays(ws, -21)),
  ]);
  if (pr.error || pr.data.role !== 'patient') return fail('Utente');
  const p = pr.data; const prog = progs.data?.find((x) => x.active);
  const items = (prog?.program_items ?? []).sort((a, b) => a.position - b.position);
  const weeks = [0, 1, 2, 3].map((w) => { const s = addDays(ws, -7 * w); let pl = 0, d = 0;
    for (let i = 0; i < 7; i++) { const iso = addDays(s, i); const dow = i + 1; if (s === ws && iso > todayISO()) continue;
      for (const it of items) if (it.days_of_week.includes(dow) && iso >= prog.start_date) { pl++; if (comp.data?.some((c) => c.item_id === it.id && c.done_on === iso)) d++; } }
    return { s, pl, d }; });
  const status = { requested: 'Pedido', confirmed: 'Confirmada', declined: 'Recusada', cancelled: 'Cancelada', attended: 'Realizada', missed: 'Faltou' };

  render(`<p><a href="#/utentes">← Utentes</a></p>
  <div class="head"><h1>${esc(p.full_name)}</h1><p>${p.phone ? esc(p.phone) + ' · ' : ''}${p.consent_at ? 'consentimento em ' + esc(fmtShort(p.consent_at)) : 'ainda não entrou na app'}</p></div>
  <div class="row"><a class="btn btn--dark" href="#/mensagens/${pid}">Mensagens</a><button class="btn btn--ghost" id="reset">Repor palavra-passe</button></div>
  <div id="pw"></div>

  <section class="mt-15 card stack" aria-labelledby="h-adh"><h2 id="h-adh">Adesão</h2>
    <ul class="plain stack">${weeks.map((w) => `<li>Semana de ${esc(fmtDate(w.s))}: ${meter(w.d, w.pl)}</li>`).join('')}</ul></section>

  <section class="mt-15 card stack" aria-labelledby="h-prog"><h2 id="h-prog">Programa</h2>
  ${prog ? `<form id="f-prog" class="grid-2" novalidate>
      <div class="field"><label for="pt">Nome do programa</label><input id="pt" type="text" value="${esc(prog.title)}" maxlength="120"></div>
      <div class="field"><label for="pe">Termina em (opcional)</label><input id="pe" type="date" value="${esc(prog.end_date ?? '')}"></div>
      <div class="row"><button class="btn btn--dark" type="submit">Guardar</button><button class="btn btn--ghost" type="button" id="end-prog">Terminar programa</button></div></form>
    ${items.length ? `<ol class="list stack">${items.map((it) => `<li><b>${esc(it.exercises?.title)}</b> · ${esc(dose(it)) || 'sem dose'} · ${it.days_of_week.length === 7 ? 'todos os dias' : it.days_of_week.map((d) => DOW[d - 1]).join(', ')}${it.note ? `<br><span class="small muted">${esc(it.note)}</span>` : ''}
      <br><button class="btn btn--ghost btn--sm" data-del="${it.id}" aria-label="Retirar ${esc(it.exercises?.title)} do programa">Retirar</button></li>`).join('')}</ol>` : '<p class="muted">Ainda sem exercícios.</p>'}
    <h3>Adicionar exercício</h3>
    ${exs.data?.length ? `<form id="f-item" novalidate class="stack">
      <div class="field"><label for="ex">Exercício</label><select id="ex">${exs.data.map((x) => `<option value="${x.id}">${esc(x.title)}</option>`).join('')}</select></div>
      <div class="grid-2"><div class="field"><label for="se">Séries</label><input id="se" type="number" min="1" max="20" inputmode="numeric" value="3"></div>
      <div class="field"><label for="re">Repetições</label><input id="re" type="number" min="1" max="200" inputmode="numeric" value="10"></div>
      <div class="field"><label for="du">Duração em segundos (opcional)</label><input id="du" type="number" min="5" max="7200" inputmode="numeric"></div></div>
      <fieldset><legend>Dias</legend><div class="chips">${DOW_LONG.map((d, i) => `<label class="chip"><input type="checkbox" name="dow" value="${i + 1}" checked> <span>${d}</span></label>`).join('')}</div></fieldset>
      <div class="field"><label for="no">Nota para o utente (opcional)</label><input id="no" type="text" maxlength="300"></div>
      <p class="notice notice--error" id="item-err" role="alert" hidden></p>
      <button class="btn btn--primary" type="submit">Adicionar ao programa</button></form>` : '<p>Primeiro crie exercícios na <a href="#/exercicios">biblioteca</a>.</p>'}`
  : `<p class="muted">Sem programa ativo.</p><form id="f-newprog" class="row" novalidate><div class="grow field"><label for="npt">Nome do programa</label><input id="npt" type="text" value="Programa de exercícios em casa" maxlength="120"></div><button class="btn btn--primary" type="submit">Criar programa</button></form>`}
  </section>

  <section class="mt-15 card stack" aria-labelledby="h-ap"><h2 id="h-ap">Consultas</h2>
    ${appts.data?.length ? `<ul class="list">${appts.data.map((a) => `<li>${a.starts_at ? esc(fmtShort(a.starts_at)) : 'Pedido: ' + esc(a.preferred || '')} · ${esc(a.service || '')} · ${status[a.status]}</li>`).join('')}</ul>` : '<p class="muted">Sem consultas.</p>'}
    <form id="f-ap" class="ai-end row" novalidate><div class="field"><label for="apd">Marcar consulta (dia e hora)</label><input id="apd" type="datetime-local" required></div><button class="btn btn--dark" type="submit">Marcar</button></form>
  </section>

  <section class="mt-15 card stack" aria-labelledby="h-del"><h2 id="h-del">Apagar conta</h2>
    <p class="small muted">Use quando o utente pedir. Apaga a conta e todos os dados associados.</p>
    <p><button class="btn btn--danger" id="del">Apagar conta e dados de ${esc(p.full_name)}</button></p></section>`, p.full_name);

  const again = () => viewPatient(_ctx, pid);
  document.getElementById('reset').addEventListener('click', async (e) => {
    if (!(await confirmDialog(`Criar nova palavra-passe temporária para ${p.full_name}?`, { confirm: 'Repor' }))) return;
    busy(e.target, true);
    try { const r = await callFn('create-patient', { action: 'reset', patient_id: pid });
      document.getElementById('pw').innerHTML = `<p class="mt-1 notice" role="status">Nova palavra-passe temporária: <code class="secret">${esc(r.password)}</code>. Só aparece agora.</p>`;
    } catch (x) { toast(x.message); } busy(e.target, false);
  });
  document.getElementById('f-newprog')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const me = (await sb.auth.getUser()).data.user.id;
    const { error } = await sb.from('programs').insert({ patient_id: pid, physio_id: me, title: e.target.npt.value.trim() || 'Programa', start_date: todayISO() });
    toast(error ? 'Não foi possível criar.' : 'Programa criado.'); again();
  });
  document.getElementById('f-prog')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    const { error } = await sb.from('programs').update({ title: f.pt.value.trim() || prog.title, end_date: f.pe.value || null }).eq('id', prog.id);
    toast(error ? 'Não foi possível guardar.' : 'Programa guardado.');
  });
  document.getElementById('end-prog')?.addEventListener('click', async () => {
    if (!(await confirmDialog('Terminar este programa? O utente deixa de o ver.', { confirm: 'Terminar' }))) return;
    await sb.from('programs').update({ active: false, end_date: todayISO() }).eq('id', prog.id); again();
  });
  document.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('Retirar este exercício do programa? Os registos dele também são apagados.', { confirm: 'Retirar', danger: true }))) return;
    const { error } = await sb.from('program_items').delete().eq('id', b.dataset.del); toast(error ? 'Não foi possível retirar.' : 'Retirado.'); again();
  }));
  document.getElementById('f-item')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; const err = document.getElementById('item-err');
    const days = [...f.querySelectorAll('[name=dow]:checked')].map((c) => +c.value);
    if (!days.length) { err.textContent = 'Escolha pelo menos um dia.'; err.hidden = false; return; }
    const n = (v) => (v ? +v : null);
    const { error } = await sb.from('program_items').insert({ program_id: prog.id, exercise_id: f.ex.value, sets: n(f.se.value), reps: n(f.re.value), duration_sec: n(f.du.value), days_of_week: days, note: f.no.value.trim() || null, position: items.length });
    if (error) { err.textContent = 'Não foi possível adicionar. Confirme os valores.'; err.hidden = false; return; }
    toast('Exercício adicionado.'); again();
  });
  document.getElementById('f-ap').addEventListener('submit', async (e) => {
    e.preventDefault(); const v = e.target.apd.value; if (!v) { e.target.apd.focus(); return; }
    const { error } = await sb.from('appointments').insert({ patient_id: pid, starts_at: lisbonLocalToISO(v), status: 'confirmed', service: 'Consulta' });
    toast(error ? 'Não foi possível marcar.' : 'Consulta marcada.'); again();
  });
  document.getElementById('del').addEventListener('click', async () => {
    if (!(await confirmDialog(`Apagar a conta de ${p.full_name} e todos os dados?`, { confirm: 'Apagar para sempre', danger: true, typed: 'APAGAR' }))) return;
    try { await callFn('delete-account', { patient_id: pid }); toast('Conta apagada.'); location.hash = '#/utentes'; } catch (x) { toast(x.message); }
  });
}

/* ---------- Biblioteca de exercícios ---------- */
export async function viewExercises() {
  const { data, error } = await sb.from('exercises').select('*').order('title');
  if (error) return fail('Exercícios');
  render(`<div class="head"><h1>Exercícios</h1><p>Biblioteca da clínica. Os vídeos ficam privados: só utentes com conta os veem.</p></div>
  <details class="card"><summary><b>Novo exercício</b></summary>
  <form id="f-ex" class="mt-1 stack" novalidate>
    <div class="field"><label for="t">Nome</label><input id="t" type="text" maxlength="120" required></div>
    <div class="field"><label for="i">Como fazer</label><textarea id="i" maxlength="2000"></textarea></div>
    <div class="field"><label for="v">Vídeo (MP4, até 100 MB)</label><input id="v" type="file" accept="video/mp4,video/webm,video/quicktime"></div>
    <div class="field"><label for="u">Ou link para o vídeo (opcional)</label><input id="u" type="url" placeholder="https://"></div>
    <p class="small muted">Grave vídeos sem rostos de utentes nem dados pessoais.</p>
    <p class="notice notice--error" id="ex-err" role="alert" hidden></p>
    <button class="btn btn--primary" type="submit">Guardar exercício</button></form></details>
  <ul class="plain mt-1 stack">${data.map((x) => `<li class="card"><h2 class="h3">${esc(x.title)}</h2>
    <p class="small muted">${x.video_path ? 'Vídeo carregado' : x.video_url ? 'Vídeo por link' : 'Sem vídeo'}</p>
    ${x.instructions ? `<p class="pre small">${esc(x.instructions)}</p>` : ''}
    <div class="row"><label class="btn btn--ghost btn--sm" for="up-${x.id}">${x.video_path ? 'Trocar vídeo' : 'Carregar vídeo'}</label><input class="visually-hidden" type="file" id="up-${x.id}" data-up="${x.id}" accept="video/mp4,video/webm,video/quicktime">
    <button class="btn btn--ghost btn--sm" data-rm="${x.id}" aria-label="Apagar ${esc(x.title)}">Apagar</button></div></li>`).join('')}</ul>`, 'Exercícios');

  async function upload(file, id) {
    if (file.size > 100 * 1024 * 1024) throw new Error('O vídeo tem mais de 100 MB.');
    const path = `${id}/${Date.now()}.${(file.name.split('.').pop() || 'mp4').toLowerCase()}`;
    const { error } = await sb.storage.from('exercise-videos').upload(path, file, { contentType: file.type || 'video/mp4' });
    if (error) throw new Error('Não foi possível carregar o vídeo.');
    await sb.from('exercises').update({ video_path: path }).eq('id', id);
  }
  document.getElementById('f-ex').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target; const err = document.getElementById('ex-err'); err.hidden = true;
    if (f.t.value.trim().length < 2) { err.textContent = 'Escreva o nome do exercício.'; err.hidden = false; f.t.focus(); return; }
    const b = f.querySelector('button[type=submit]'); busy(b, true, 'A guardar…');
    const me = (await sb.auth.getUser()).data.user.id;
    const { data: ex, error: e1 } = await sb.from('exercises').insert({ title: f.t.value.trim(), instructions: f.i.value.trim(), video_url: f.u.value.trim() || null, created_by: me }).select().single();
    try { if (e1) throw new Error('Não foi possível guardar.'); if (f.v.files[0]) await upload(f.v.files[0], ex.id); toast('Exercício guardado.'); viewExercises(); }
    catch (x) { busy(b, false); err.textContent = x.message; err.hidden = false; }
  });
  document.querySelectorAll('[data-up]').forEach((inp) => inp.addEventListener('change', async () => {
    if (!inp.files[0]) return; toast('A carregar o vídeo…');
    try { await upload(inp.files[0], inp.dataset.up); toast('Vídeo carregado.'); viewExercises(); } catch (x) { toast(x.message); }
  }));
  document.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('Apagar este exercício da biblioteca?', { confirm: 'Apagar', danger: true }))) return;
    const { error } = await sb.from('exercises').delete().eq('id', b.dataset.rm);
    toast(error ? 'Está em uso num programa. Retire-o primeiro dos programas.' : 'Apagado.'); if (!error) viewExercises();
  }));
}

/* ---------- Marcações ---------- */
export async function viewSchedule() {
  const { data, error } = await sb.from('appointments').select('*, profiles!appointments_patient_id_fkey(full_name)').in('status', ['requested', 'confirmed']).order('starts_at', { ascending: true, nullsFirst: true });
  if (error) return fail('Marcações');
  const name = (a) => esc(a.profiles?.full_name || 'Utente');
  const req = data.filter((a) => a.status === 'requested'); const conf = data.filter((a) => a.status === 'confirmed');
  const nowISO = new Date().toISOString();
  render(`<div class="head"><h1>Marcações</h1></div>
  <section class="stack" aria-labelledby="h-r"><h2 id="h-r">Pedidos (${req.length})</h2>
  ${req.length ? req.map((a) => `<form class="card stack" data-req="${a.id}" novalidate><p><b>${name(a)}</b> · ${esc(a.service || 'Consulta')}</p><p class="muted">Preferência: ${esc(a.preferred || '—')} · pedido em ${esc(fmtShort(a.created_at))}</p>
    <div class="ai-end row"><div class="field"><label for="d-${a.id}">Dia e hora</label><input id="d-${a.id}" name="when" type="datetime-local" required></div>
    <button class="btn btn--primary" type="submit">Confirmar</button><button class="btn btn--ghost" type="button" data-decline="${a.id}">Recusar</button></div></form>`).join('') : '<p class="muted">Sem pedidos novos.</p>'}</section>
  <section class="mt-15 stack" aria-labelledby="h-c"><h2 id="h-c">Confirmadas</h2>
  ${conf.length ? conf.map((a) => `<div class="card"><p><b>${esc(fmtDateTime(a.starts_at))}</b></p><p>${name(a)} · ${esc(a.service || 'Consulta')}</p>
    ${a.starts_at <= nowISO ? `<div class="mt-06 row"><button class="btn btn--dark btn--sm" data-mark="attended" data-id="${a.id}">Compareceu</button><button class="btn btn--ghost btn--sm" data-mark="missed" data-id="${a.id}">Faltou</button></div>`
      : `<p class="mt-06"><button class="btn btn--ghost btn--sm" data-mark="cancelled" data-id="${a.id}">Cancelar</button></p>`}</div>`).join('') : '<p class="muted">Sem consultas confirmadas.</p>'}</section>`, 'Marcações');
  const set = async (id, patch, msg) => { const { error: e } = await sb.from('appointments').update(patch).eq('id', id); toast(e ? 'Não foi possível guardar.' : msg); viewSchedule(); };
  document.querySelectorAll('[data-req]').forEach((f) => f.addEventListener('submit', (e) => {
    e.preventDefault(); if (!f.when.value) { f.when.focus(); toast('Escolha o dia e a hora.'); return; }
    set(f.dataset.req, { status: 'confirmed', starts_at: lisbonLocalToISO(f.when.value) }, 'Consulta confirmada.');
  }));
  document.querySelectorAll('[data-decline]').forEach((b) => b.addEventListener('click', () => set(b.dataset.decline, { status: 'declined' }, 'Pedido recusado. Diga ao utente por mensagem.')));
  document.querySelectorAll('[data-mark]').forEach((b) => b.addEventListener('click', () => set(b.dataset.id, { status: b.dataset.mark }, 'Registado.')));
}

/* ---------- Mensagens ---------- */
export async function viewInbox() {
  const [{ data: msgs, error }, { data: pts }] = await Promise.all([
    sb.from('messages').select('patient_id,sender_id,body,created_at,read_at').order('created_at', { ascending: false }).limit(500),
    sb.from('profiles').select('id,full_name').eq('role', 'patient'),
  ]);
  if (error) return fail('Mensagens');
  const names = Object.fromEntries((pts ?? []).map((p) => [p.id, p.full_name]));
  const conv = new Map();
  for (const m of msgs) { const c = conv.get(m.patient_id) ?? { last: m, unread: 0 }; if (m.sender_id === m.patient_id && !m.read_at) c.unread++; conv.set(m.patient_id, c); }
  render(`<div class="head"><h1>Mensagens</h1></div>
  ${conv.size ? `<ul class="plain stack">${[...conv].map(([pid, c]) => `<li class="card"><a href="#/mensagens/${pid}"><b>${esc(names[pid] || 'Utente')}</b></a>${c.unread ? ` <span class="chip">${c.unread} por ler</span>` : ''}
    <p class="small muted">${esc(c.last.body.slice(0, 90))}${c.last.body.length > 90 ? '…' : ''} · ${esc(fmtShort(c.last.created_at))}</p></li>`).join('')}</ul>` : '<p class="muted">Ainda não há mensagens.</p>'}
  <p class="mt-1 small muted">Para escrever a um utente sem conversa, abra a ficha dele e toque em Mensagens.</p>`, 'Mensagens');
}

let pollTimer;
export async function viewThread(ctx, pid) {
  clearInterval(pollTimer);
  const me = ctx.profile.id;
  const { data: pr } = await sb.from('profiles').select('full_name').eq('id', pid).single();
  async function draw(keep) {
    const draft = keep ? document.getElementById('body')?.value : '';
    const { data, error } = await sb.from('messages').select('id,sender_id,body,created_at').eq('patient_id', pid).order('created_at');
    if (error) return fail('Mensagens');
    render(`<p><a href="#/mensagens">← Mensagens</a></p><div class="head"><h1>${esc(pr?.full_name || 'Utente')}</h1></div>
    <div class="thread" aria-live="polite">${data.length ? data.map((m) => `<div class="msg ${m.sender_id === pid ? '' : 'msg--me'}"><span class="visually-hidden">${m.sender_id === pid ? esc(pr?.full_name) : 'Clínica'}:</span> ${esc(m.body)}<time datetime="${m.created_at}">${esc(fmtShort(m.created_at))}</time></div>`).join('') : '<p class="muted">Sem mensagens.</p>'}</div>
    <form id="f-msg" class="mt-1 card" novalidate><div class="field"><label for="body">Responder</label><textarea id="body" maxlength="2000"></textarea></div>
    <button class="btn btn--primary" type="submit">Enviar</button></form>`, pr?.full_name || 'Mensagens');
    if (draft) document.getElementById('body').value = draft;
    sb.rpc('mark_messages_read', { conv: pid });
    document.getElementById('f-msg').addEventListener('submit', async (e) => {
      e.preventDefault(); const body = e.target.body.value.trim(); if (!body) return;
      const { error: e2 } = await sb.from('messages').insert({ patient_id: pid, sender_id: me, body });
      if (e2) { toast('Não foi possível enviar.'); return; } draw(false);
    });
  }
  await draw(false);
  pollTimer = setInterval(() => { if (location.hash === '#/mensagens/' + pid && document.visibilityState === 'visible') draw(true); else clearInterval(pollTimer); }, 30000);
}
