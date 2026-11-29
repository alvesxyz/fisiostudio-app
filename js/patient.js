// Ecrãs do utente.
import { sb, loadPatientData, itemsForDay, setDone, videoSrc, isVideoSaved, saveVideo, isExternalPage, callFn } from './api.js';
import { render, esc, todayISO, weekStart, addDays, DOW, DOW_LONG, fmtDate, fmtDateTime, fmtShort, dose, toast, busy, confirmDialog, legal } from './ui.js';
import { CLINIC, VAPID_PUBLIC_KEY } from './config.js';
import { wipeLocal } from './store.js';

const isDone = (data, itemId, iso) => data.completions.some((c) => c.item_id === itemId && c.done_on === iso);
function offlineNote(d) { return d.offline ? `<p class="notice">Sem ligação: está a ver os dados guardados ${d.savedAt ? 'em ' + esc(fmtShort(d.savedAt)) : ''}.</p>` : ''; }

export async function viewToday(ctx) {
  const uid = ctx.profile.id; const iso = todayISO();
  let data; try { data = await loadPatientData(uid); } catch { return render(`<h1>Hoje</h1><p class="notice">Não foi possível carregar o seu programa. Ligue-se à internet e tente de novo.</p>`, 'Hoje'); }
  const items = itemsForDay(data.programs, iso);
  const done = items.filter((i) => isDone(data, i.id, iso)).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;
  render(`${offlineNote(data)}
  <section class="panel-dark"><h1>Hoje, ${esc(fmtDate(iso))}</h1>
    ${items.length ? `<p>${done} de ${items.length} exercícios feitos.</p>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${items.length}" aria-valuenow="${done}" aria-label="Exercícios feitos hoje"><span data-w="${pct}"></span></div>`
      : `<p>Hoje não tem exercícios marcados. Descanse ou faça o que a sua fisioterapeuta indicou.</p>`}
  </section>
  ${data.programs?.length ? '' : `<p class="mt-1 notice">Ainda não tem um programa ativo. A sua fisioterapeuta vai criá-lo depois da avaliação.</p>`}
  <ul class="plain mt-1 stack" aria-label="Exercícios de hoje">
  ${items.map((it) => { const d = isDone(data, it.id, iso); return `<li class="card ex">
      <div><h2 class="h3"><a href="#/exercicio/${it.id}">${esc(it.exercises?.title)}</a></h2><p class="dose">${esc(dose(it))}</p>${it.note ? `<p class="small muted">${esc(it.note)}</p>` : ''}</div>
      <button class="btn ${d ? '' : 'btn--primary'} done-btn" data-item="${it.id}" aria-pressed="${d}" aria-label="${d ? 'Feito' : 'Marcar como feito'}: ${esc(it.exercises?.title)}">${d ? 'Feito ✓' : 'Feito'}</button>
    </li>`; }).join('')}
  </ul>`, 'Hoje');
  document.querySelectorAll('.done-btn').forEach((b) => b.addEventListener('click', async () => {
    const now = b.getAttribute('aria-pressed') !== 'true';
    busy(b, true); const r = await setDone(uid, b.dataset.item, iso, now); busy(b, false);
    toast(r === 'queued' ? 'Guardado neste telemóvel. Enviamos quando houver internet.' : now ? 'Muito bem! Exercício registado.' : 'Registo retirado.');
    viewToday(ctx);
  }));
}

export async function viewExercise(ctx, itemId) {
  const uid = ctx.profile.id; const iso = todayISO();
  const data = await loadPatientData(uid).catch(() => null);
  const it = data?.programs?.flatMap((p) => p.program_items).find((i) => i.id === itemId);
  if (!it) return render(`<h1>Exercício</h1><p>Exercício não encontrado.</p><p><a class="btn btn--ghost" href="#/hoje">Voltar a Hoje</a></p>`, 'Exercício');
  const ex = it.exercises; const d = isDone(data, it.id, iso);
  render(`<p><a href="#/hoje">← Hoje</a></p>
  <div class="head"><h1>${esc(ex.title)}</h1><p>${esc(dose(it))} · ${it.days_of_week.length === 7 ? 'todos os dias' : it.days_of_week.map((x) => DOW[x - 1]).join(', ')}</p></div>
  <div id="vid" class="stack"></div>
  <div class="mt-1 card stack"><h2>Como fazer</h2><p class="pre">${esc(ex.instructions || 'Siga as indicações da sua fisioterapeuta.')}</p>${it.note ? `<p class="notice">${esc(it.note)}</p>` : ''}
  <p class="small muted">Se sentir dor forte, tonturas ou falta de ar, pare e fale com a clínica.</p></div>
  <p class="mt-1"><button class="btn ${d ? 'btn--ghost' : 'btn--primary'} done-btn btn--block" id="done" aria-pressed="${d}">${d ? 'Feito hoje ✓ (tocar para desfazer)' : 'Marcar como feito hoje'}</button></p>`, ex.title);
  document.getElementById('done').addEventListener('click', async () => { await setDone(uid, it.id, iso, !d); toast(!d ? 'Muito bem! Exercício registado.' : 'Registo retirado.'); viewExercise(ctx, itemId); });
  const box = document.getElementById('vid');
  if (ex.video_url && isExternalPage(ex.video_url)) { box.innerHTML = `<p><a class="btn btn--dark" href="${esc(ex.video_url)}" target="_blank" rel="noopener">Ver o vídeo (abre noutra página)</a></p>`; return; }
  if (!ex.video_path && !ex.video_url) { box.innerHTML = `<p class="muted">Este exercício ainda não tem vídeo.</p>`; return; }
  const src = await videoSrc(ex);
  if (!src) { box.innerHTML = `<p class="notice">O vídeo precisa de internet. Ligue-se, ou guarde-o para ver sem internet quando tiver rede.</p>`; return; }
  const saved = await isVideoSaved(ex.id);
  box.innerHTML = `<div class="video"><video controls playsinline preload="metadata" src="${esc(src)}" aria-label="Vídeo: ${esc(ex.title)}"></video></div>
    <p>${saved ? '<span class="muted">Vídeo guardado neste telemóvel para ver sem internet.</span>' : '<button class="btn btn--ghost" id="save">Guardar vídeo para ver sem internet</button>'}</p>`;
  document.getElementById('save')?.addEventListener('click', async (e) => {
    busy(e.target, true, 'A guardar…');
    try { await saveVideo(ex); toast('Vídeo guardado para ver sem internet.'); viewExercise(ctx, itemId); }
    catch { busy(e.target, false); toast('Não foi possível guardar o vídeo.'); }
  });
}

export async function viewWeek(ctx) {
  const uid = ctx.profile.id; const today = todayISO(); const ws = weekStart(today);
  let data; try { data = await loadPatientData(uid); } catch { return render(`<h1>Semana</h1><p class="notice">Sem dados guardados. Ligue-se à internet.</p>`, 'Semana'); }
  const days = [...Array(7)].map((_, i) => { const iso = addDays(ws, i); const items = itemsForDay(data.programs, iso); const done = items.filter((it) => isDone(data, it.id, iso)).length; return { iso, items: items.length, done }; });
  const planned = days.filter((d) => d.iso <= today).reduce((a, d) => a + d.items, 0); const doneT = days.reduce((a, d) => a + d.done, 0);
  const prev = [1, 2, 3].map((w) => { const s = addDays(ws, -7 * w); let p = 0, k = 0; for (let i = 0; i < 7; i++) { const iso = addDays(s, i); const its = itemsForDay(data.programs, iso); p += its.length; k += its.filter((it) => isDone(data, it.id, iso)).length; } return { s, p, k }; });
  render(`${offlineNote(data)}<div class="head"><h1>A sua semana</h1><p>${doneT} exercícios feitos${planned ? ` de ${planned} previstos até hoje` : ''}.</p></div>
  <ol class="plain week" aria-label="Dias desta semana">
  ${days.map((d, i) => `<li class="day ${d.iso === today ? 'is-today' : ''} ${d.items && d.done >= d.items ? 'is-full' : ''}"><b>${DOW[i]}</b><span>${d.items ? `${d.done}/${d.items}` : '–'}</span><span class="visually-hidden">${DOW_LONG[i]}: ${d.items ? `${d.done} de ${d.items} feitos` : 'sem exercícios'}</span></li>`).join('')}
  </ol>
  <div class="mt-1 card stack"><h2>Semanas anteriores</h2>
  <ul class="list">${prev.map((w) => `<li>Semana de ${esc(fmtDate(w.s))}: ${w.k} de ${w.p} feitos</li>`).join('')}</ul></div>`, 'Semana');
}

export async function viewAppointments(ctx) {
  const uid = ctx.profile.id;
  const { data, error } = navigator.onLine ? await sb.from('appointments').select('*').order('created_at', { ascending: false }) : { error: true };
  if (error) return render(`<h1>Consultas</h1><p class="notice">As consultas precisam de internet.</p><p><a class="btn btn--dark" href="tel:${CLINIC.tel}">Ligar ${CLINIC.phone}</a></p>`, 'Consultas');
  const now = new Date().toISOString();
  const up = data.filter((a) => a.status === 'confirmed' && a.starts_at >= now).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const req = data.filter((a) => a.status === 'requested');
  const past = data.filter((a) => !up.includes(a) && !req.includes(a)).slice(0, 8);
  const label = { requested: 'Pedido enviado', confirmed: 'Confirmada', declined: 'Não foi possível marcar', cancelled: 'Cancelada', attended: 'Realizada', missed: 'Faltou' };
  render(`<div class="head"><h1>Consultas</h1></div>
  <section class="stack" aria-labelledby="h-up"><h2 id="h-up">Próximas</h2>
  ${up.length ? up.map((a) => `<div class="card"><p><b>${esc(fmtDateTime(a.starts_at))}</b></p><p class="muted">${esc(a.service || 'Consulta')} · na FisioStudio</p>
     <p class="mt-06"><button class="btn btn--ghost" data-cancel="${a.id}">Cancelar esta consulta</button></p></div>`).join('') : '<p class="muted">Não tem consultas marcadas.</p>'}
  ${req.length ? `<h2>Pedidos à espera de confirmação</h2>${req.map((a) => `<div class="card"><p><b>${esc(a.service || 'Consulta')}</b></p><p class="muted">Preferência: ${esc(a.preferred || '—')}</p><p class="small muted">A clínica vai confirmar o dia e a hora.</p><p class="mt-06"><button class="btn btn--ghost" data-cancel="${a.id}">Cancelar pedido</button></p></div>`).join('')}` : ''}
  </section>
  <section class="mt-15 card" aria-labelledby="h-new"><h2 id="h-new">Pedir uma consulta</h2>
  <form id="f-appt" novalidate>
    <div class="field"><label for="svc">Para quê</label><select id="svc"><option>Fisioterapia</option><option>Fisioterapia pélvica</option><option>Fisioterapia pediátrica</option><option>Osteopatia</option><option>Pilates clínico</option><option>Terapia da fala</option><option>Terapia ocupacional</option><option>Drenagem ou massagem</option><option>Não sei, ajudem-me</option></select></div>
    <div class="field"><label for="pref">Que dias e horas lhe dão jeito?</label><input id="pref" type="text" maxlength="200" placeholder="Ex.: terças ou quintas, ao fim do dia" required aria-describedby="pref-err"><p class="notice notice--error" id="pref-err" hidden>Diga-nos quando lhe dá jeito.</p></div>
    <button class="btn btn--primary" type="submit">Pedir consulta</button>
  </form><p class="mt-06 small muted">Horário: segunda a sexta, 9h às 20h; sábado por marcação. Também pode ligar para o <a href="tel:${CLINIC.tel}">${CLINIC.phone}</a>.</p></section>
  ${past.length ? `<section class="mt-15 card"><h2>Histórico</h2><ul class="list mt-05">${past.map((a) => `<li>${a.starts_at ? esc(fmtShort(a.starts_at)) : esc(a.service || 'Pedido')}: ${label[a.status]}</li>`).join('')}</ul></section>` : ''}`, 'Consultas');
  document.querySelectorAll('[data-cancel]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmDialog('Cancelar esta consulta?', { confirm: 'Sim, cancelar' }))) return;
    const { error: e } = await sb.rpc('cancel_appointment', { appt: b.dataset.cancel });
    toast(e ? 'Não foi possível cancelar. Ligue para a clínica.' : 'Cancelada. Obrigado por avisar.'); viewAppointments(ctx);
  }));
  const f = document.getElementById('f-appt');
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); const pref = f.pref.value.trim(); const pe = document.getElementById('pref-err');
    if (!pref) { pe.hidden = false; f.pref.setAttribute('aria-invalid', 'true'); f.pref.focus(); return; }
    const b = f.querySelector('button'); busy(b, true, 'A enviar…');
    const { error: e2 } = await sb.from('appointments').insert({ patient_id: uid, service: f.svc.value, preferred: pref });
    busy(b, false); toast(e2 ? 'Não foi possível enviar o pedido.' : 'Pedido enviado. A clínica vai confirmar.'); if (!e2) viewAppointments(ctx);
  });
}

let pollTimer;
export async function viewMessages(ctx) {
  clearInterval(pollTimer);
  const uid = ctx.profile.id;
  async function draw(keepDraft) {
    const draft = keepDraft ? document.getElementById('body')?.value : '';
    const { data, error } = navigator.onLine ? await sb.from('messages').select('id,sender_id,body,created_at').eq('patient_id', uid).order('created_at') : { error: true };
    if (error) return render(`<h1>Mensagens</h1><p class="notice">As mensagens precisam de internet.</p>`, 'Mensagens');
    render(`<div class="head"><h1>Mensagens</h1><p>Fale com a equipa da FisioStudio. Respondemos em horário de funcionamento.</p></div>
    <p class="notice urgent" role="note"><b>Não use as mensagens para urgências.</b> Em caso de urgência ligue 112 ou para o SNS 24 (808 24 24 24).</p>
    <div class="mt-1 thread" aria-live="polite">${data.length ? data.map((m) => `<div class="msg ${m.sender_id === uid ? 'msg--me' : ''}"><span class="visually-hidden">${m.sender_id === uid ? 'Eu' : 'FisioStudio'}:</span> ${esc(m.body)}<time datetime="${m.created_at}">${esc(fmtShort(m.created_at))}</time></div>`).join('') : '<p class="muted">Ainda não há mensagens.</p>'}</div>
    <form id="f-msg" class="mt-1 card" novalidate><div class="field"><label for="body">Escrever mensagem</label><textarea id="body" maxlength="2000" required></textarea></div>
    <p class="small muted">Não é preciso descrever dados clínicos detalhados; falamos disso na consulta.</p>
    <button class="btn btn--primary" type="submit">Enviar</button></form>`, 'Mensagens');
    if (draft) document.getElementById('body').value = draft;
    sb.rpc('mark_messages_read', { conv: uid });
    document.dispatchEvent(new CustomEvent('unread-changed'));
    const f = document.getElementById('f-msg');
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); const body = f.body.value.trim(); if (!body) { f.body.focus(); return; }
      const b = f.querySelector('button'); busy(b, true, 'A enviar…');
      const { error: e2 } = await sb.from('messages').insert({ patient_id: uid, sender_id: uid, body });
      busy(b, false); if (e2) { toast('Não foi possível enviar.'); return; } f.body.value = ''; draw(false);
    });
  }
  await draw(false);
  pollTimer = setInterval(() => { if (location.hash.startsWith('#/mensagens') && document.visibilityState === 'visible') draw(true); else clearInterval(pollTimer); }, 30000);
}

function b64ToBytes(b64) { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); }

export async function viewAccount(ctx) {
  const p = ctx.profile; const ios = /iphone|ipad/i.test(navigator.userAgent); const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  let pushState = 'indisponível';
  if ('serviceWorker' in navigator && 'PushManager' in window) { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); pushState = sub ? 'ativas' : Notification.permission === 'denied' ? 'bloqueadas' : 'desligadas'; }
  render(`<div class="head"><h1>Conta</h1><p>${esc(p.full_name)} · ${esc(ctx.user.email)}</p></div>
  <section class="card stack" aria-labelledby="h-rem"><h2 id="h-rem">Lembretes</h2>
    <form id="f-rem" novalidate>
      <div class="field"><label for="rt">Hora do lembrete dos exercícios</label><input id="rt" type="time" value="${esc((p.reminder_time || '18:00').slice(0, 5))}"></div>
      <label class="check"><input type="checkbox" id="pr" ${p.push_reminders ? 'checked' : ''}> <span>Receber notificações neste telemóvel</span></label>
      <label class="check"><input type="checkbox" id="er" ${p.email_reminders ? 'checked' : ''}> <span>Receber por email quando não houver notificações</span></label>
      <button class="btn btn--dark" type="submit">Guardar lembretes</button>
    </form>
    <p>Notificações neste dispositivo: <b id="ps">${pushState}</b></p>
    ${pushState === 'indisponível' && ios && !standalone ? '<p class="notice">No iPhone, as notificações só funcionam com a app instalada: toque em Partilhar e depois em "Adicionar ao ecrã principal".</p>' : ''}
    ${pushState === 'desligadas' ? '<p><button class="btn btn--ghost" id="push-on">Ativar notificações neste dispositivo</button></p>' : ''}
    ${pushState === 'ativas' ? '<p><button class="btn btn--ghost" id="push-off">Desligar notificações neste dispositivo</button></p>' : ''}
    ${pushState === 'bloqueadas' ? '<p class="notice">As notificações estão bloqueadas nas definições do navegador.</p>' : ''}
  </section>
  <section class="card stack" aria-labelledby="h-data"><h2 id="h-data">Os seus dados</h2>
    <p class="muted">Consentimento dado em ${p.consent_at ? esc(fmtShort(p.consent_at)) : '—'}.</p>
    <div class="row"><button class="btn btn--ghost" id="export">Descarregar os meus dados</button><a class="btn btn--ghost" href="#/privacidade">Política de privacidade</a></div>
    <p class="small muted">Apagar a conta remove o seu programa, registos, consultas e mensagens. Não pode ser desfeito.</p>
    <p><button class="btn btn--danger" id="delete">Apagar a minha conta e os meus dados</button></p>
  </section>
  <p class="mt-1"><button class="btn btn--dark btn--block" id="logout">Sair</button></p>
  ${legal(CLINIC)}`, 'Conta');

  document.getElementById('f-rem').addEventListener('submit', async (e) => {
    e.preventDefault(); const f = e.target;
    const patch = { reminder_time: f.rt.value || '18:00', push_reminders: f.pr.checked, email_reminders: f.er.checked };
    const { error } = await sb.from('profiles').update(patch).eq('id', p.id);
    if (!error) Object.assign(p, patch); toast(error ? 'Não foi possível guardar.' : 'Lembretes guardados.');
  });
  document.getElementById('push-on')?.addEventListener('click', async () => {
    try {
      const perm = await Notification.requestPermission(); if (perm !== 'granted') { toast('Sem autorização para notificações.'); return; }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
      const j = sub.toJSON();
      const { error } = await sb.from('push_subscriptions').upsert({ user_id: p.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' });
      toast(error ? 'Não foi possível ativar.' : 'Notificações ativas neste dispositivo.'); viewAccount(ctx);
    } catch { toast('Este navegador não permite notificações.'); }
  });
  document.getElementById('push-off')?.addEventListener('click', async () => {
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) { await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
    toast('Notificações desligadas neste dispositivo.'); viewAccount(ctx);
  });
  document.getElementById('export').addEventListener('click', async () => {
    const tables = ['profiles', 'programs', 'program_items', 'completions', 'appointments', 'messages', 'push_subscriptions'];
    const out = { exportado_em: new Date().toISOString(), email: ctx.user.email };
    for (const t of tables) { const { data } = await sb.from(t).select('*'); out[t] = data; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'os-meus-dados-fisiostudio.json' }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  document.getElementById('delete').addEventListener('click', async () => {
    if (!(await confirmDialog('Apagar a conta e todos os seus dados?', { confirm: 'Apagar para sempre', danger: true, typed: 'APAGAR' }))) return;
    try { await callFn('delete-account', {}); await wipeLocal(); await sb.auth.signOut(); toast('Conta apagada.'); location.hash = '#/entrar'; }
    catch (e) { toast(e.message); }
  });
  document.getElementById('logout').addEventListener('click', async () => { await wipeLocal(); await sb.auth.signOut(); location.hash = '#/entrar'; });
}
