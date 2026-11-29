// Utilitários de interface. Todo o texto vindo de dados passa por esc().
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const TZ = 'Europe/Lisbon';
export function todayISO(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return p; // AAAA-MM-DD
}
export function isoDow(iso) { const d = new Date(iso + 'T12:00:00Z'); return ((d.getUTCDay() + 6) % 7) + 1; }
export function addDays(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function weekStart(iso) { return addDays(iso, 1 - isoDow(iso)); }
export const DOW = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
export const DOW_LONG = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
export function fmtDate(iso) { return new Intl.DateTimeFormat('pt-PT', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z')); }
export function fmtDateTime(ts) {
  return new Intl.DateTimeFormat('pt-PT', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
}
export function fmtShort(ts) {
  return new Intl.DateTimeFormat('pt-PT', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
}
/** Converte "AAAA-MM-DDTHH:MM" (hora de Lisboa) para ISO UTC. */
export function lisbonLocalToISO(local) {
  const [d, t] = local.split('T'); const guess = new Date(`${d}T${t}:00Z`);
  const shown = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(guess);
  const [h, m] = shown.split(':').map(Number); const [th, tm] = t.split(':').map(Number);
  const diff = (h * 60 + m) - (th * 60 + tm);
  return new Date(guess.getTime() - diff * 60000).toISOString();
}
export function dose(it) {
  const parts = [];
  if (it.sets) parts.push(`${it.sets} ${it.sets > 1 ? 'séries' : 'série'}`);
  if (it.reps) parts.push(`${it.reps} repetições`);
  if (it.duration_sec) parts.push(it.duration_sec >= 60 ? `${Math.round(it.duration_sec / 60)} min` : `${it.duration_sec} segundos`);
  return parts.join(' · ');
}
export function render(html, title) {
  const main = $('#main');
  main.innerHTML = html;
  // A CSP não permite style="" inline; as larguras das barras aplicam-se por CSSOM.
  main.querySelectorAll('[data-w]').forEach((e) => { e.style.width = e.dataset.w + '%'; });
  document.title = (title ? title + ' · ' : '') + 'FisioStudio';
  const h1 = main.querySelector('h1');
  if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: false }); }
  window.scrollTo(0, 0);
}
let toastTimer;
export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('is-on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('is-on'), 4000);
}
export function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.label = btn.textContent; btn.setAttribute('aria-busy', 'true'); btn.disabled = true; if (label) btn.textContent = label; }
  else { btn.removeAttribute('aria-busy'); btn.disabled = false; if (btn.dataset.label) btn.textContent = btn.dataset.label; }
}
export function confirmDialog(message, { confirm = 'Confirmar', danger = false, typed = '' } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.setAttribute('aria-labelledby', 'dlg-t');
    d.innerHTML = `<form method="dialog"><h2 id="dlg-t">${esc(message)}</h2>
      ${typed ? `<div class="field"><label for="dlg-in">Para confirmar, escreva ${esc(typed)}</label><input id="dlg-in" type="text" autocomplete="off"></div>` : ''}
      <div class="row"><button class="btn ${danger ? 'btn--danger' : 'btn--dark'}" value="ok">${esc(confirm)}</button>
      <button class="btn btn--ghost" value="cancel" formnovalidate>Cancelar</button></div></form>`;
    document.body.append(d);
    d.addEventListener('close', () => {
      const v = d.returnValue === 'ok' && (!typed || d.querySelector('#dlg-in').value.trim().toUpperCase() === typed);
      d.remove(); resolve(v);
    });
    d.showModal();
  });
}
export const ICON = {
  today: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12l5 5L20 6"/></svg>',
  week: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  appt: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  msg: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5l1.3-3.7A8 8 0 1 1 8.6 19z"/></svg>',
  user: '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
};
export function legal(CLINIC) {
  return `<footer class="legal"><p>${esc(CLINIC.firma)} · NIF ${esc(CLINIC.nif)} · Registo ERS n.º ${esc(CLINIC.ers)}</p>
  <p>Esta app complementa o acompanhamento na clínica e não o substitui. Não faz diagnósticos.</p>
  <p><a href="#/privacidade">Política de privacidade</a></p></footer>`;
}
