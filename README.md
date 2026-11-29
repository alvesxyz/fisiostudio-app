# FisioStudio · App

App web instalável (PWA) para os utentes da FisioStudio fazerem os exercícios em casa e não faltarem às consultas, e para a equipa acompanhar a adesão.

- **Utente:** programa de hoje, vídeos, marcar exercícios como feitos (também sem internet), resumo da semana, lembretes (notificação ou email), mensagens com a clínica, pedir, ver e cancelar consultas, descarregar os seus dados e apagar a conta.
- **Fisioterapeuta:** criar utentes, prescrever programas (exercício, séries, repetições ou duração, dias), biblioteca de exercícios com vídeos privados, adesão por utente e indicadores (utentes ativos, exercícios concluídos na semana, faltas), marcações, mensagens.
- Fora do âmbito: diagnóstico, pagamentos, conteúdos clínicos genéricos.

## Como funciona

| Parte | O quê | Onde |
|---|---|---|
| Interface | HTML, CSS e JavaScript sem passo de compilação. `index.html` + `js/` + `assets/` | Qualquer alojamento estático (hoje: GitHub Pages) |
| Dados e contas | Supabase: Postgres com regras ao nível da linha (RLS), autenticação, armazenamento privado de vídeos | Região **eu-west-1 (Irlanda)** |
| Tarefas de servidor | Edge Functions em `supabase/functions/`: `create-patient`, `delete-account`, `send-reminders` | Supabase (UE) |
| Lembretes | `pg_cron` chama `send-reminders` a cada 15 min: consulta nas próximas 24 h, exercícios à hora escolhida, mensagens novas | Supabase |

Segurança e privacidade, no código:

- Cada tabela tem RLS. Um utente só lê e escreve as suas linhas, não muda o seu papel, não confirma consultas e não escreve em nome da clínica. Está tudo verificado em `tests/rls_test.py` (28 verificações).
- O registo público está desligado. As contas de utente são criadas pela fisioterapeuta, com palavra-passe temporária, e o utente tem de a trocar e dar consentimento explícito na primeira entrada.
- Os vídeos ficam num bucket privado e são servidos por ligações assinadas de 1 hora.
- Sem analytics, sem serviços de erros, sem fontes nem scripts de terceiros. A CSP só permite o próprio site e o Supabase. Os erros vão apenas para a consola do dispositivo, sem dados.
- Ao sair ou apagar a conta, a cópia local (IndexedDB) é apagada.

## Pôr online

### 1. Supabase (já feito para o projeto atual)

1. Criar projeto na região **Europe (Ireland) eu-west-1**.
2. Aplicar as migrações por ordem: `supabase/migrations/0001` a `0004` (editor SQL ou `supabase db push`). Para a `0005`, criar primeiro o segredo no Vault e trocar `<PROJECT_REF>` (instruções no próprio ficheiro).
3. Auth → definições: desligar "Allow new users to sign up"; Site URL = endereço da app; Redirect URLs = endereço da app seguido de `**`.
4. Segredos das funções (`supabase secrets set …`):
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (ex.: `mailto:fisiostudioab@gmail.com`). Gerar com `npx web-push generate-vapid-keys`.
   - `CRON_SECRET` (igual ao `cron_secret` do Vault), `APP_URL`, `APP_ORIGIN`.
   - Opcional, para lembretes por email: `BREVO_API_KEY`, `EMAIL_FROM`.
5. Publicar as funções: `supabase functions deploy create-patient delete-account send-reminders`.
6. Criar a conta da fisioterapeuta em Authentication → Users e, no editor SQL, executar `update profiles set role = 'physio', full_name = 'Nome' where id = '<id>';`.

### 2. Interface

1. Em `js/config.js`, pôr `SUPABASE_URL`, `SUPABASE_ANON_KEY` (é pública; a proteção está no RLS) e `VAPID_PUBLIC_KEY`.
2. Se mudar o endereço do Supabase, atualizar também a `Content-Security-Policy` em `index.html`.
3. Publicar a pasta tal como está. No GitHub: **Settings → Pages → Deploy from a branch → `main` / `/ (root)`**.
4. Ao alterar ficheiros, subir o `?v=` em `index.html` e o `VERSION` em `sw.js`, para os telemóveis receberem a versão nova.

### 3. Ligar a partir do site

Pôr no menu e no rodapé do site um link "Área do utente" para o endereço da app, por exemplo `https://alvesxyz.github.io/fisiostudio-app/`.

## Testar

```bash
python3 -m http.server 8000
```

Acessibilidade (axe-core, WCAG 2.0/2.1/2.2 A e AA, 16 ecrãs com os dois perfis, ecrã de telemóvel e de computador, mais o modo sem internet):

```bash
npm install
APP_URL=http://localhost:8000/ FS_PHYSIO_EMAIL=… FS_PHYSIO_PASSWORD=… FS_PATIENT_EMAIL=… FS_PATIENT_PASSWORD=… npm run test:a11y
```

Isolamento de dados (RLS), contra um projeto de teste:

```bash
SUPABASE_URL=… SUPABASE_ANON_KEY=… FS_PHYSIO_EMAIL=… FS_PHYSIO_PASSWORD=… FS_PATIENT_EMAIL=… FS_PATIENT_PASSWORD=… FS_PATIENT2_EMAIL=… FS_PATIENT2_PASSWORD=… python3 tests/rls_test.py
```

Utilizadores de teste (as palavras-passe não estão no repositório; foram entregues à parte):

| Perfil | Email |
|---|---|
| Fisioterapeuta | `fisio.teste@fisiostudio-app.pt` |
| Utente | `utente.teste@fisiostudio-app.pt` |
| Utente (para testar isolamento) | `utente2.teste@fisiostudio-app.pt` |

Apague estas contas antes de usar a app com utentes reais.

## Decisões que dependem da clínica (RGPD)

1. **Responsável pelo tratamento:** FISIOSTUDIO, UNIPESSOAL LDA. Confirmar e indicar o contacto para pedidos de titulares (e o Encarregado de Proteção de Dados, se existir).
2. **Contratos com subcontratantes (art. 28.º):** aceitar o DPA do Supabase (no painel, em Legal/DPA) e, se usar email, o do Brevo. O GitHub Pages só serve ficheiros estáticos, sem dados de saúde. Mesmo assim, para produção recomenda-se um alojamento na UE.
3. **Avaliação de impacto (AIPD):** há dados de saúde de forma regular. Recomenda-se fazê-la e guardá-la.
4. **Prazo de conservação** depois da alta (a política diz "a definir pela clínica").
5. **Validar os textos** da política de privacidade e do consentimento (`js/auth.js`), feitos como rascunho. Se mudar o texto, subir `CONSENT_VERSION` em `js/config.js`, e todos voltam a dar consentimento.
6. **Quem tem conta de fisioterapeuta:** todas as contas `physio` veem todos os utentes. Se precisar de separar por profissional, é preciso mudar as regras.
7. **Vídeos:** gravar sem rostos de utentes. Os textos dos exercícios são da responsabilidade clínica da equipa.
8. **Plano Supabase:** o plano gratuito pausa projetos inativos e não tem cópias de segurança diárias. Para uso real, passar ao Pro.

## O que falta

- Pôr a app online: ativar o GitHub Pages neste repositório (ver acima).
- Ligar a app a partir do site (link "Área do utente").
- Email: configurar o Brevo (ou outro fornecedor na UE) com domínio próprio e SMTP personalizado no Supabase. Sem isso, a "ligação para entrar", o "esqueci-me da palavra-passe" e os lembretes por email só chegam a membros da equipa do Supabase (limite do serviço de email por omissão).
- Notificações no iPhone: só funcionam com a app instalada no ecrã principal (iOS 16.4 ou superior). Está explicado ao utente no ecrã Conta.
- Conteúdo real: exercícios, instruções e vídeos (hoje há 2 exercícios de teste).
- Testes com utentes reais, incluindo seniores e leitores de ecrã (VoiceOver/TalkBack). O axe-core não apanha tudo.
- Os pontos da clínica na secção anterior (DPA, AIPD, conservação, textos).
- Ideias para depois: escolher horários livres na marcação (hoje é pedido + confirmação), lembrete de mensagem por email, relatório de adesão em PDF.

---
FISIOSTUDIO, UNIPESSOAL LDA · NIF 518753034 · Registo ERS n.º 182197
