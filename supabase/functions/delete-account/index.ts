// Apaga a conta e todos os dados ligados (cascata). O próprio utente, ou a fisioterapeuta a pedido do utente.
import { admin, caller, cors, json } from "../_shared/util.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await caller(req);
  if (!me) return json({ error: "Sessão inválida." }, 401);
  let target = me.id;
  try {
    const body = await req.json();
    if (body?.patient_id && body.patient_id !== me.id) {
      if (me.role !== "physio") return json({ error: "Sem permissão." }, 403);
      target = body.patient_id;
    }
  } catch { /* sem corpo: apagar a própria conta */ }
  const a = admin();
  const { data: p } = await a.from("profiles").select("role").eq("id", target).single();
  if (target !== me.id && p?.role !== "patient") return json({ error: "Só é possível apagar contas de utentes." }, 400);
  const { error } = await a.auth.admin.deleteUser(target);
  if (error) return json({ error: "Não foi possível apagar a conta." }, 400);
  return json({ ok: true });
});
