// Cria (ou repõe a palavra-passe de) um utente. Só a fisioterapeuta pode chamar.
import { admin, caller, cors, json } from "../_shared/util.ts";

function tempPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return "Fs-" + Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await caller(req);
  if (!me || me.role !== "physio") return json({ error: "Sem permissão." }, 403);

  let body: { action?: string; email?: string; full_name?: string; phone?: string; patient_id?: string };
  try { body = await req.json(); } catch { return json({ error: "Pedido inválido." }, 400); }
  const a = admin();
  const password = tempPassword();

  if (body.action === "reset" && body.patient_id) {
    const { data: p } = await a.from("profiles").select("role").eq("id", body.patient_id).single();
    if (p?.role !== "patient") return json({ error: "Utente não encontrado." }, 404);
    const { error } = await a.auth.admin.updateUserById(body.patient_id, {
      password, user_metadata: { must_change_password: true },
    });
    if (error) return json({ error: "Não foi possível repor a palavra-passe." }, 400);
    await a.from("profiles").update({ must_change_password: true }).eq("id", body.patient_id);
    return json({ password });
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const full_name = (body.full_name ?? "").trim().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || full_name.length < 2) {
    return json({ error: "Indique o nome e um email válido." }, 400);
  }
  const { data, error } = await a.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name, must_change_password: true },
  });
  if (error) {
    const exists = /already|registered|exists/i.test(error.message);
    return json({ error: exists ? "Já existe uma conta com este email." : "Não foi possível criar a conta." }, 400);
  }
  if (body.phone) await a.from("profiles").update({ phone: String(body.phone).slice(0, 20) }).eq("id", data.user.id);
  return json({ id: data.user.id, password });
});
