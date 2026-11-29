// Lembretes (chamado pelo pg_cron a cada 15 min, com cabeçalho secreto).
// Textos sem dados clínicos. Push (VAPID) e, se configurado, email (Brevo, UE).
import webpush from "npm:web-push@3.6.7";
import { admin, json } from "../_shared/util.ts";

const TZ = "Europe/Lisbon";
const APP_URL = Deno.env.get("APP_URL") ?? "";

function lisbonNow() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(g("weekday")) + 1;
  return { date: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}`, dow };
}
function fmtTime(iso: string) {
  return new Intl.DateTimeFormat("pt-PT", { timeZone: TZ, weekday: "long", day: "numeric", month: "long",
    hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}

async function sendEmail(to: string, subject: string, text: string) {
  const key = Deno.env.get("BREVO_API_KEY"); const from = Deno.env.get("EMAIL_FROM");
  if (!key || !from) return false;
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", headers: { "api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ sender: { email: from, name: "FisioStudio" }, to: [{ email: to }], subject,
      textContent: text + "\n\n" + APP_URL + "\n\nFISIOSTUDIO, UNIPESSOAL LDA · NIF 518753034 · Registo ERS n.º 182197" }),
  });
  return r.ok;
}

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return json({ error: "forbidden" }, 403);
  const a = admin();
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  const pushOn = !!(pub && priv);
  if (pushOn) webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") ?? "mailto:fisiostudioab@gmail.com", pub!, priv!);

  async function push(userId: string, title: string, body: string, url: string, tag: string) {
    if (!pushOn) return 0;
    const { data: subs } = await a.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
    let sent = 0;
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title, body, url, tag }), { TTL: 3600 });
        sent++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await a.from("push_subscriptions").delete().eq("id", s.id);
      }
    }
    return sent;
  }
  async function emailOf(userId: string) {
    const { data } = await a.auth.admin.getUserById(userId);
    return data.user?.email ?? null;
  }

  const now = lisbonNow();
  const counts = { appointments: 0, exercises: 0, messages: 0 };

  // 1) Consultas confirmadas nas próximas 24 h
  const in24 = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const { data: appts } = await a.from("appointments").select("id, patient_id, starts_at")
    .eq("status", "confirmed").is("reminded_at", null).gt("starts_at", new Date().toISOString()).lte("starts_at", in24);
  for (const ap of appts ?? []) {
    const { data: prof } = await a.from("profiles").select("push_reminders, email_reminders").eq("id", ap.patient_id).single();
    const when = fmtTime(ap.starts_at);
    const msg = `Tem consulta na FisioStudio: ${when}. Se não puder vir, avise-nos na app ou pelo 963 108 844.`;
    const n = prof?.push_reminders ? await push(ap.patient_id, "Lembrete de consulta", msg, "./#/consultas", "appt-" + ap.id) : 0;
    if (n === 0 && prof?.email_reminders) { const e = await emailOf(ap.patient_id); if (e) await sendEmail(e, "Lembrete de consulta na FisioStudio", msg); }
    await a.from("appointments").update({ reminded_at: new Date().toISOString() }).eq("id", ap.id);
    counts.appointments++;
  }

  // 2) Exercícios do dia, à hora escolhida, se ainda não fez nenhum
  const { data: pats } = await a.from("profiles").select("id, reminder_time, push_reminders, email_reminders")
    .eq("role", "patient").not("reminder_time", "is", null);
  for (const p of pats ?? []) {
    if ((p.reminder_time as string).slice(0, 5) > now.time) continue;
    const { data: logged } = await a.from("reminder_log").select("user_id").eq("user_id", p.id).eq("kind", "exercise").eq("sent_on", now.date);
    if (logged?.length) continue;
    const { data: progs } = await a.from("programs").select("id, start_date, end_date, program_items(id, days_of_week)")
      .eq("patient_id", p.id).eq("active", true);
    const items = (progs ?? []).filter((g) => g.start_date <= now.date && (!g.end_date || g.end_date >= now.date))
      .flatMap((g) => (g.program_items ?? []).filter((i: { days_of_week: number[] }) => i.days_of_week.includes(now.dow)));
    if (!items.length) continue;
    const { data: done } = await a.from("completions").select("id").eq("patient_id", p.id).eq("done_on", now.date);
    if ((done?.length ?? 0) >= items.length) continue;
    const msg = `Tem ${items.length} exercício${items.length > 1 ? "s" : ""} para hoje. Quando acabar, marque-os como feitos.`;
    const n = p.push_reminders ? await push(p.id, "Exercícios de hoje", msg, "./#/hoje", "ex-" + now.date) : 0;
    if (n === 0 && p.email_reminders) { const e = await emailOf(p.id); if (e) await sendEmail(e, "Os seus exercícios de hoje", msg); }
    await a.from("reminder_log").insert({ user_id: p.id, kind: "exercise", sent_on: now.date });
    counts.exercises++;
  }

  // 3) Mensagens novas da clínica (não lidas, por notificar, com mais de 2 min)
  const cutoff = new Date(Date.now() - 2 * 60 * 1000).toISOString();
  const { data: msgs } = await a.from("messages").select("id, patient_id, sender_id").is("read_at", null)
    .is("notified_at", null).lte("created_at", cutoff);
  const byPatient = new Map<string, string[]>();
  for (const m of msgs ?? []) if (m.sender_id !== m.patient_id) byPatient.set(m.patient_id, [...(byPatient.get(m.patient_id) ?? []), m.id]);
  for (const [pid, ids] of byPatient) {
    await push(pid, "Nova mensagem da FisioStudio", "Tem uma resposta da clínica na app.", "./#/mensagens", "msg-" + pid);
    await a.from("messages").update({ notified_at: new Date().toISOString() }).in("id", ids);
    counts.messages++;
  }
  return json({ ok: true, ...counts });
});
