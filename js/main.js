// Arranque e router da app (hash). Decide o que cada perfil pode ver; o RLS garante o resto no servidor.
import { sb, currentUser, flushQueue } from './api.js';
import { render, toast, ICON, esc } from './ui.js';
import { CONSENT_VERSION } from './config.js';
import { kv } from './store.js';
import { viewLogin, viewWelcome, viewNewPassword, viewPrivacy } from './auth.js';
import * as P from './patient.js';
import * as F from './physio.js';

const $ = (s) => document.querySelector(s);
let ctx = null; let recovering = false;

const PATIENT_TABS = [
  ['#/hoje', 'Hoje', ICON.today], ['#/semana', 'Semana', ICON.week], ['#/consultas', 'Consultas', ICON.appt],
  ['#/mensagens', 'Mensagens', ICON.msg], ['#/conta', 'Conta', ICON.user],
];
const PHYSIO_NAV = [['#/utentes', 'Utentes'], ['#/marcacoes', 'Marcações'], ['#/mensagens', 'Mensagens'], ['#/exercicios', 'Exercícios'], ['#/sair', 'Sair']];

function chrome(hash) {
  const role = ctx?.profile.role; const ready = ctx && !needsWelcome();
  $('#top').hidden = !ready || role !== 'physio';
  $('#tabbar').hidden = !ready || role !== 'patient';
  document.body.classList.toggle('no-tabbar', !(ready && role === 'patient'));
  const cur = (h) => (hash === h || hash.startsWith(h + '/') ? ' aria-current="page"' : '');
  if (ready && role === 'patient') $('#tabbar').innerHTML = PATIENT_TABS.map(([h, t, i]) => `<a href="${h}"${cur(h)}>${i}<span>${t}</span>${h === '#/mensagens' ? '<span class="badge" id="unread" hidden></span>' : ''}</a>`).join('');
  if (ready && role === 'physio') $('#topnav').innerHTML = PHYSIO_NAV.map(([h, t]) => `<a href="${h}"${cur(h)}>${t}${h === '#/mensagens' ? ' <span class="badge" id="unread" hidden></span>' : ''}</a>`).join('');
  refreshUnread();
}

async function refreshUnread() {
  const el = document.getElementById('unread'); if (!el || !ctx || !navigator.onLine) return;
  let q = sb.from('messages').select('id', { count: 'exact', head: true }).is('read_at', null).neq('sender_id', ctx.profile.id);
  if (ctx.profile.role === 'patient') q = q.eq('patient_id', ctx.profile.id);
  const { count } = await q;
  el.hidden = !count; el.textContent = count || ''; el.setAttribute('aria-label', `${count} por ler`);
}
document.addEventListener('unread-changed', refreshUnread);

const needsWelcome = () => ctx && (ctx.profile.must_change_password || (ctx.profile.role === 'patient' && ctx.profile.consent_version !== CONSENT_VERSION));

async function route() {
  const hash = location.hash || '#/';
  delete document.body.dataset.view;
  try { await routeInner(hash); } finally { document.body.dataset.view = hash; }
}

async function routeInner(hash) {
  if (!hash.startsWith('#/')) return; // âncoras internas (ex.: saltar para o conteúdo)
  const [, a, b] = hash.slice(1).split('/');

  if (a === 'privacidade') { chrome(hash); return viewPrivacy(); }
  if (recovering || a === 'nova-palavra-passe') { chrome(hash); if (ctx) return viewNewPassword(); }
  if (!ctx) { chrome(hash); if (a !== 'entrar') return void (location.hash = '#/entrar'); return viewLogin(); }
  if (a === 'entrar') return void (location.hash = '#/');
  if (a === 'sair') { await import('./store.js').then((m) => m.wipeLocal()); await sb.auth.signOut(); return; }
  if (needsWelcome()) { chrome(hash); return viewWelcome(ctx, () => { kv.set('profile:' + ctx.profile.id, ctx.profile); chrome('#/'); route(); }); }
  chrome(hash);

  try {
    if (ctx.profile.role === 'patient') {
      switch (a) {
        case '': case 'hoje': return await P.viewToday(ctx);
        case 'exercicio': return await P.viewExercise(ctx, b);
        case 'semana': return await P.viewWeek(ctx);
        case 'consultas': return await P.viewAppointments(ctx);
        case 'mensagens': return await P.viewMessages(ctx);
        case 'conta': return await P.viewAccount(ctx);
      }
    } else {
      switch (a) {
        case '': case 'utentes': return b === 'novo' ? F.viewNewPatient() : await F.viewPatients(ctx);
        case 'utente': return await F.viewPatient(ctx, b);
        case 'exercicios': return await F.viewExercises(ctx);
        case 'marcacoes': return await F.viewSchedule(ctx);
        case 'mensagens': return b ? await F.viewThread(ctx, b) : await F.viewInbox(ctx);
      }
    }
    render(`<h1>Página não encontrada</h1><p><a class="btn btn--dark" href="#/">Ir para o início</a></p>`, 'Não encontrada');
  } catch (e) {
    // Nunca enviamos erros para serviços externos: fica só na consola deste dispositivo, sem dados.
    console.error('Erro no ecrã', a, e?.name);
    render(`<h1>Algo correu mal</h1><p class="notice notice--error">Não foi possível abrir este ecrã. Verifique a ligação e tente de novo.</p><p><a class="btn btn--dark" href="#/">Voltar ao início</a></p>`, 'Erro');
  }
}

function setOnline() {
  $('#offline').hidden = navigator.onLine;
  if (navigator.onLine && ctx) flushQueue().then((n) => { if (n) toast(`${n} registo(s) enviado(s).`); });
}

async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); const h = $('#main h1') || $('#main'); h.tabIndex = -1; h.focus(); });
  addEventListener('online', setOnline); addEventListener('offline', setOnline);
  addEventListener('hashchange', route);

  ctx = await currentUser();
  sb.auth.onAuthStateChange(async (ev) => {
    if (ev === 'PASSWORD_RECOVERY') { recovering = true; ctx = await currentUser(); location.hash = '#/nova-palavra-passe'; return route(); }
    if (ev === 'SIGNED_IN' && !ctx) { ctx = await currentUser(); if (location.hash === '#/entrar' || !location.hash.startsWith('#/')) location.hash = '#/'; else route(); }
    if (ev === 'SIGNED_OUT') { ctx = null; recovering = false; location.hash = '#/entrar'; route(); }
    if (ev === 'USER_UPDATED') recovering = false;
  });
  if (ctx && navigator.onLine) sb.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', ctx.profile.id).then(() => {});
  setOnline();
  route();
  setInterval(() => { if (document.visibilityState === 'visible') refreshUnread(); }, 60000);
}
boot();
export { esc };
