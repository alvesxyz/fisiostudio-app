// Entrar, primeiro acesso (consentimento e palavra-passe) e política de privacidade.
import { sb } from './api.js';
import { render, esc, busy, toast, legal } from './ui.js';
import { CONSENT_VERSION, CLINIC } from './config.js';

const APP_URL = location.href.split('#')[0];

export function viewLogin() {
  render(`<div class="head"><h1>Entrar</h1><p>Use o email e a palavra-passe que recebeu da FisioStudio.</p></div>
  <form id="f-login" class="card" novalidate>
    <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required></div>
    <div class="field"><label for="pw">Palavra-passe</label><input id="pw" name="pw" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" required></div>
    <p class="notice notice--error" id="err" role="alert" hidden></p>
    <button class="btn btn--primary btn--block" type="submit">Entrar</button>
  </form>
  <div class="card stack">
    <h2>Outras formas de entrar</h2>
    <p class="muted">Enviamos uma ligação para o seu email. Ao abri-la neste dispositivo, entra sem palavra-passe.</p>
    <form id="f-link" novalidate>
      <div class="field"><label for="email2">Email</label><input id="email2" type="email" autocomplete="email" required></div>
      <div class="row"><button class="btn btn--ghost" type="submit">Enviar ligação para entrar</button>
      <button class="linkbtn" type="button" id="forgot">Esqueci-me da palavra-passe</button></div>
      <p id="link-status" role="status" class="muted"></p>
    </form>
    <p class="small muted">Ainda não tem conta? As contas são criadas pela clínica. Ligue para o <a href="tel:${CLINIC.tel}">${CLINIC.phone}</a>.</p>
  </div>
  ${legal(CLINIC)}`, 'Entrar');

  const f = document.getElementById('f-login'); const err = document.getElementById('err');
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); err.hidden = true;
    const email = f.email.value.trim().toLowerCase(), pw = f.pw.value.trim(); // copiar e colar traz muitas vezes espaços
    f.email.removeAttribute('aria-invalid'); f.pw.removeAttribute('aria-invalid');
    if (!email || !pw) { err.textContent = 'Indique o email e a palavra-passe.'; err.hidden = false; (email ? f.pw : f.email).setAttribute('aria-invalid', 'true'); return; }
    const b = f.querySelector('button[type=submit]'); busy(b, true, 'A entrar…');
    const { error } = await sb.auth.signInWithPassword({ email, password: pw });
    busy(b, false);
    if (error) { err.textContent = !navigator.onLine ? 'Sem ligação à internet. Tente quando tiver rede.' : error.status === 429 ? 'Demasiadas tentativas. Espere uns minutos e tente de novo.' : /confirm/i.test(error.message) ? 'Esta conta ainda não foi confirmada. Fale com a clínica.' : 'Email ou palavra-passe incorretos.'; err.hidden = false; f.pw.setAttribute('aria-invalid', 'true'); f.pw.focus(); return; }
    location.hash = '#/';
  });
  const fl = document.getElementById('f-link'); const st = document.getElementById('link-status');
  fl.addEventListener('submit', async (e) => {
    e.preventDefault(); const email = fl.email2.value.trim(); if (!email) { st.textContent = 'Indique o seu email.'; return; }
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: APP_URL } });
    st.textContent = error ? 'Não foi possível enviar. Confirme o email ou contacte a clínica.' : 'Se existir uma conta com este email, vai receber a ligação dentro de minutos.';
  });
  document.getElementById('forgot').addEventListener('click', async () => {
    const email = fl.email2.value.trim() || f.email.value.trim();
    if (!email) { st.textContent = 'Escreva primeiro o seu email no campo acima.'; fl.email2.focus(); return; }
    await sb.auth.resetPasswordForEmail(email, { redirectTo: APP_URL });
    st.textContent = 'Se existir uma conta com este email, vai receber uma ligação para criar uma palavra-passe nova.';
  });
}

/** Primeiro acesso: consentimento explícito e, se for o caso, palavra-passe nova. */
export function viewWelcome(ctx, onDone) {
  const { profile } = ctx; const needPw = profile.must_change_password; const needConsent = profile.role === 'patient' && profile.consent_version !== CONSENT_VERSION;
  render(`<div class="head"><h1>Bem-vindo${profile.full_name ? ', ' + esc(profile.full_name.split(' ')[0]) : ''}</h1>
    <p>Antes de começar, precisamos de ${needConsent && needPw ? 'duas coisas' : 'uma coisa'}.</p></div>
  <form id="f-w" class="card" novalidate>
    ${needPw ? `<fieldset class="stack"><legend><h2>Crie a sua palavra-passe</h2></legend>
      <div class="field"><label for="p1">Palavra-passe nova <span class="hint">(pelo menos 8 caracteres)</span></label><input id="p1" type="password" autocomplete="new-password" minlength="8" required aria-describedby="p-err"></div>
      <div class="field"><label for="p2">Repita a palavra-passe</label><input id="p2" type="password" autocomplete="new-password" required></div>
      <p class="notice notice--error" id="p-err" hidden></p></fieldset>` : ''}
    ${needConsent ? `<fieldset class="stack"><legend><h2>Os seus dados</h2></legend>
      <p class="muted">Esta app guarda o seu programa de exercícios, os exercícios que marca como feitos, as suas consultas e as mensagens com a clínica. Não guarda diagnósticos. Os dados ficam em servidores na União Europeia e só a equipa da FisioStudio os vê.</p>
      <label class="check"><input type="checkbox" id="c1" required> <span>Autorizo a ${esc(CLINIC.firma)} a tratar estes dados de saúde para me acompanhar nos exercícios em casa, nas consultas e nas mensagens. Sei que posso retirar o consentimento e apagar a conta a qualquer momento, em Conta.</span></label>
      <label class="check"><input type="checkbox" id="c2" required> <span>Li a <a href="#/privacidade" target="_blank" rel="noopener">política de privacidade</a>.</span></label>
      <p class="notice notice--error" id="c-err" hidden>Para usar a app, precisamos das duas confirmações.</p></fieldset>` : ''}
    <button class="btn btn--primary btn--block" type="submit">Continuar</button>
  </form>
  <p><button class="linkbtn" id="out" type="button">Sair</button></p>`, 'Bem-vindo');

  document.getElementById('out').addEventListener('click', () => sb.auth.signOut().then(() => { location.hash = '#/entrar'; }));
  const f = document.getElementById('f-w');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (needPw) {
      const p1 = f.querySelector('#p1'), p2 = f.querySelector('#p2'), pe = f.querySelector('#p-err');
      pe.hidden = true; p1.removeAttribute('aria-invalid');
      if (p1.value.length < 8) { pe.textContent = 'A palavra-passe tem de ter pelo menos 8 caracteres.'; pe.hidden = false; p1.setAttribute('aria-invalid', 'true'); p1.focus(); return; }
      if (p1.value !== p2.value) { pe.textContent = 'As duas palavras-passe não são iguais.'; pe.hidden = false; p2.setAttribute('aria-invalid', 'true'); p2.focus(); return; }
    }
    if (needConsent) {
      const ce = f.querySelector('#c-err'); ce.hidden = true;
      if (!f.querySelector('#c1').checked || !f.querySelector('#c2').checked) { ce.hidden = false; f.querySelector('#c1').focus(); return; }
    }
    const b = f.querySelector('button[type=submit]'); busy(b, true, 'A guardar…');
    if (needPw) {
      const { error } = await sb.auth.updateUser({ password: f.querySelector('#p1').value });
      if (error) { busy(b, false); toast('Não foi possível guardar a palavra-passe. Tente outra.'); return; }
    }
    const patch = { must_change_password: false };
    if (needConsent) Object.assign(patch, { consent_version: CONSENT_VERSION, consent_at: new Date().toISOString() });
    const { error } = await sb.from('profiles').update(patch).eq('id', profile.id);
    busy(b, false);
    if (error) { toast('Não foi possível guardar. Tente de novo.'); return; }
    Object.assign(profile, patch); onDone();
  });
}

export function viewNewPassword() {
  render(`<div class="head"><h1>Palavra-passe nova</h1></div>
  <form id="f-np" class="card" novalidate>
    <div class="field"><label for="np">Palavra-passe nova <span class="hint">(pelo menos 8 caracteres)</span></label><input id="np" type="password" autocomplete="new-password" required></div>
    <p class="notice notice--error" id="np-err" hidden></p>
    <button class="btn btn--primary" type="submit">Guardar</button></form>`, 'Palavra-passe nova');
  const f = document.getElementById('f-np');
  f.addEventListener('submit', async (e) => {
    e.preventDefault(); const v = f.np.value; const er = document.getElementById('np-err');
    if (v.length < 8) { er.textContent = 'Pelo menos 8 caracteres.'; er.hidden = false; return; }
    const { error } = await sb.auth.updateUser({ password: v });
    if (error) { er.textContent = 'A ligação expirou. Peça outra no ecrã de entrada.'; er.hidden = false; return; }
    toast('Palavra-passe guardada.'); location.hash = '#/';
  });
}

export function viewPrivacy() {
  render(`<div class="head"><h1>Política de privacidade</h1><p>Rascunho para validação pela clínica. Versão ${esc(CONSENT_VERSION)}.</p></div>
  <div class="card stack">
    <h2>Quem trata os dados</h2><p>${esc(CLINIC.firma)}, NIF ${esc(CLINIC.nif)}, registo ERS n.º ${esc(CLINIC.ers)}. Contacto: <a href="mailto:${esc(CLINIC.email)}">${esc(CLINIC.email)}</a>, <a href="tel:${CLINIC.tel}">${esc(CLINIC.phone)}</a>.</p>
    <h2>Que dados</h2><p>Nome, email e, se o der, telemóvel. O programa de exercícios definido pela fisioterapeuta, os exercícios que marca como feitos, as consultas pedidas e marcadas, as mensagens com a clínica e as preferências de lembretes. A app não guarda diagnósticos nem relatórios clínicos.</p>
    <h2>Para quê e com que base</h2><p>Para o acompanhar nos exercícios em casa, lembrar consultas e falar com a clínica. Como são dados de saúde, a base é o seu consentimento explícito (artigo 9.º, n.º 2, alínea a), do RGPD).</p>
    <h2>Onde ficam</h2><p>Em servidores na União Europeia (Supabase, região da Irlanda). Os emails de lembrete, se ativos, são enviados por um fornecedor na UE. Não usamos ferramentas de análise de terceiros nem publicidade.</p>
    <h2>Quem vê</h2><p>Só a equipa da FisioStudio. Outros utentes nunca têm acesso aos seus dados.</p>
    <h2>Durante quanto tempo</h2><p>Enquanto tiver conta. O prazo de conservação depois da alta será definido pela clínica.</p>
    <h2>Os seus direitos</h2><p>Pode ver e descarregar os seus dados, corrigir o nome e o telemóvel, retirar o consentimento e apagar a conta e todos os dados, em Conta. Pode também reclamar junto da CNPD (www.cnpd.pt).</p>
    <h2>Mensagens</h2><p>As mensagens não são para urgências. Em caso de urgência ligue 112 ou para o SNS 24 (808 24 24 24).</p>
  </div>
  <p><a class="btn btn--ghost" href="#/">Voltar</a></p>${legal(CLINIC)}`, 'Privacidade');
}
