"""Testes de isolamento (RLS) contra um projeto Supabase real, só com a chave pública (anon).

Corre num projeto de TESTE: cria exercícios, programas, consultas e mensagens marcados com
"[teste-rls]" e apaga no fim o que a fisioterapeuta pode apagar.

Variáveis: SUPABASE_URL, SUPABASE_ANON_KEY,
  FS_PHYSIO_EMAIL/FS_PHYSIO_PASSWORD, FS_PATIENT_EMAIL/FS_PATIENT_PASSWORD,
  FS_PATIENT2_EMAIL/FS_PATIENT2_PASSWORD
Uso: python3 tests/rls_test.py
"""
import datetime
import json
import os
import sys
import urllib.error
import urllib.request

URL = os.environ["SUPABASE_URL"].rstrip("/")
ANON = os.environ["SUPABASE_ANON_KEY"]
TAG = "[teste-rls]"


def rest(method, path, body=None, token=None):
    h = {"apikey": ANON, "Authorization": "Bearer " + (token or ANON),
         "Content-Type": "application/json", "Prefer": "return=representation"}
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(URL + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw)
        except ValueError:
            return e.code, raw.decode()


def login(prefix):
    s, d = rest("POST", "/auth/v1/token?grant_type=password",
                {"email": os.environ[prefix + "_EMAIL"], "password": os.environ[prefix + "_PASSWORD"]})
    assert s == 200, ("login falhou", prefix, s)
    return d["access_token"], d["user"]["id"]


F, fid = login("FS_PHYSIO")
A, a = login("FS_PATIENT")
B, b = login("FS_PATIENT2")
R = []


def ok(cond, msg):
    R.append(bool(cond))
    print(("PASS " if cond else "FAIL ") + msg)


today = datetime.date.today().isoformat()
s, ex = rest("POST", "/rest/v1/exercises", [
    {"title": TAG + " 1", "instructions": "teste"}, {"title": TAG + " 2", "instructions": "teste"}], token=F)
ok(s == 201, "fisio cria exercícios")
s, pa = rest("POST", "/rest/v1/programs", {"patient_id": a, "title": TAG + " A"}, token=F)
ok(s == 201, "fisio cria programa do utente A")
s, pb = rest("POST", "/rest/v1/programs", {"patient_id": b, "title": TAG + " B"}, token=F)
s, it = rest("POST", "/rest/v1/program_items", [
    {"program_id": pa[0]["id"], "exercise_id": ex[0]["id"], "sets": 3, "reps": 10, "duration_sec": None, "position": 0},
    {"program_id": pa[0]["id"], "exercise_id": ex[1]["id"], "sets": 2, "reps": None, "duration_sec": 30, "position": 1}], token=F)
ok(s == 201, "fisio cria itens")
s, itb = rest("POST", "/rest/v1/program_items", {"program_id": pb[0]["id"], "exercise_id": ex[0]["id"], "sets": 1, "reps": 5}, token=F)

s, d = rest("GET", "/rest/v1/programs?select=patient_id", token=A)
ok(s == 200 and d and all(x["patient_id"] == a for x in d), "A só vê os seus programas")
s, d = rest("GET", "/rest/v1/program_items?select=id,programs(patient_id)", token=A)
ok(all(x["programs"]["patient_id"] == a for x in d), "A só vê os seus itens")
s, d = rest("GET", "/rest/v1/profiles?select=id", token=A)
ok(len(d) == 1 and d[0]["id"] == a, "A só vê o seu perfil")
s, d = rest("POST", "/rest/v1/completions", {"item_id": it[0]["id"], "patient_id": a, "done_on": today}, token=A)
ok(s == 201, "A marca exercício feito")
s, d = rest("POST", "/rest/v1/completions", {"item_id": itb[0]["id"], "patient_id": b, "done_on": today}, token=A)
ok(s >= 400, "A não marca exercício em nome de B")
s, d = rest("POST", "/rest/v1/completions", {"item_id": itb[0]["id"], "patient_id": a, "done_on": today}, token=A)
ok(s >= 400, "A não usa item de B")
s, d = rest("PATCH", f"/rest/v1/profiles?id=eq.{a}", {"role": "physio"}, token=A)
ok(s >= 400, "A não muda o seu papel")
s, d = rest("PATCH", f"/rest/v1/profiles?id=eq.{b}", {"full_name": "intruso"}, token=A)
ok(s >= 400 or d == [], "A não altera perfil de B")
s, d = rest("POST", "/rest/v1/appointments", {"patient_id": a, "status": "confirmed", "starts_at": "2030-01-10T10:00:00Z"}, token=A)
ok(s >= 400, "A não cria consulta já confirmada")
s, ap = rest("POST", "/rest/v1/appointments", {"patient_id": a, "preferred": TAG, "service": "Fisioterapia"}, token=A)
ok(s == 201, "A pede consulta")
s, d = rest("PATCH", f"/rest/v1/appointments?id=eq.{ap[0]['id']}", {"status": "confirmed"}, token=A)
ok(s >= 400 or d == [], "A não confirma a própria consulta")
s, d = rest("POST", "/rest/v1/exercises", {"title": TAG + " intruso"}, token=A)
ok(s >= 400, "A não cria exercícios")
s, d = rest("POST", "/rest/v1/messages", {"patient_id": a, "sender_id": a, "body": TAG}, token=A)
ok(s == 201, "A envia mensagem")
s, d = rest("POST", "/rest/v1/messages", {"patient_id": b, "sender_id": a, "body": TAG}, token=A)
ok(s >= 400, "A não escreve na conversa de B")
s, d = rest("POST", "/rest/v1/messages", {"patient_id": a, "sender_id": fid, "body": TAG}, token=A)
ok(s >= 400, "A não se faz passar pela clínica")
for t in ("messages", "completions", "appointments", "programs"):
    s, d = rest("GET", f"/rest/v1/{t}?select=patient_id&patient_id=eq.{a}", token=B)
    ok(s == 200 and len(d) == 0, f"B não vê {t} de A")
s, d = rest("POST", "/rest/v1/rpc/cancel_appointment", {"appt": ap[0]["id"]}, token=B)
ok(s >= 400, "B não cancela consulta de A")
s, d = rest("GET", "/rest/v1/programs?select=*")
ok(s >= 400 or len(d) == 0, "anónimo não vê programas")
s, d = rest("POST", "/rest/v1/rpc/weekly_adherence", {"week_start": today}, token=A)
ok(s >= 400 or len(d) == 0, "utente não vê a adesão de todos")
s, d = rest("POST", "/rest/v1/rpc/weekly_adherence", {"week_start": today}, token=F)
ok(s == 200 and {a, b} <= {x["patient_id"] for x in d}, "fisio vê a adesão dos utentes")
s, d = rest("POST", "/rest/v1/rpc/cancel_appointment", {"appt": ap[0]["id"]}, token=A)
ok(s in (200, 204), "A cancela a sua consulta")
s, d = rest("POST", "/auth/v1/signup", {"email": "registo.publico@example.com", "password": "Abcdefgh123"})
ok(s >= 400, "registo público desligado")

# Limpeza (programas apagam itens e conclusões em cascata)
for p in (pa, pb):
    rest("DELETE", f"/rest/v1/programs?id=eq.{p[0]['id']}", token=F)
for e in ex:
    rest("DELETE", f"/rest/v1/exercises?id=eq.{e['id']}", token=F)

print("TOTAL", sum(R), "/", len(R))
sys.exit(0 if all(R) else 1)
