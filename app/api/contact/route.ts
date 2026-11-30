import { spawn } from "node:child_process";
import { addRequest, waNumber } from "../../_server/store";
import { appointment } from "../../site-config";

export const runtime = "nodejs";

// Envoi par le serveur e-mail de l’hébergeur (SafariCloud) : la boîte MAIL_TO est sur le même serveur, ni mot de passe ni service externe.
// Les champs arrivent déjà sans saut de ligne (voir field), donc rien ne peut s’insérer dans les en-têtes.
function sendLocalMail(to: string, subject: string, replyTo: string, text: string, html: string) {
  const b64 = (value: string) => Buffer.from(value, "utf8").toString("base64").replace(/.{76}/g, "$&\n");
  const boundary = `cams-${Date.now().toString(36)}`;
  const message = [
    `From: Site CAMS <${to}>`,
    `To: ${to}`,
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    `Subject: =?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(text),
    `--${boundary}`, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", b64(html),
    `--${boundary}--`, "",
  ].join("\n");
  return new Promise<void>((resolve, reject) => {
    const child = spawn("/usr/sbin/sendmail", ["-t", "-i", "-f", to], { timeout: 15_000 });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`sendmail exit ${code}`))));
    child.stdin.end(message);
  });
}

const attempts = new Map<string, { count: number; resetAt: number }>();
// Garde-fou global : l’adresse IP vient d’un en-tête falsifiable ; on plafonne aussi le total toutes adresses confondues.
let global = { count: 0, resetAt: 0 };

function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Caractères de contrôle et d’inversion d’écriture retirés (faux noms, sauts de ligne dans l’objet de l’e-mail) ; seul le motif garde ses retours à la ligne.
function field(body: Record<string, unknown>, key: string, multiline = false) {
  const value = body[key];
  if (typeof value !== "string") return "";
  const cleaned = value.replace(/[\u202a-\u202e\u2066-\u2069]/g, "");
  return (multiline ? cleaned.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "") : cleaned.replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ")).trim();
}

// Lit le corps sans jamais dépasser la limite, même si l’en-tête de taille est absent ou faux.
async function readBody(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

function frenchDate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  let sameOrigin = true;
  try {
    sameOrigin = !origin || !host || new URL(origin).host === host;
  } catch {
    sameOrigin = false;
  }
  if (!sameOrigin) return json({ error: "Requête refusée." }, 403);

  if (Number(request.headers.get("content-length") || 0) > 12_000) return json({ error: "Le formulaire est trop volumineux." }, 413);
  const raw = await readBody(request, 12_000);
  if (raw === null) return json({ error: "Le formulaire est trop volumineux." }, 413);

  // Seul un objet JSON est accepté : null, tableau ou nombre sont refusés au lieu de faire planter la route.
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    body = parsed as Record<string, unknown>;
  } catch {
    return json({ error: "Le formulaire est invalide." }, 400);
  }

  if (field(body, "website")) return json({ ok: true });

  const name = field(body, "name");
  const phone = field(body, "phone");
  const email = field(body, "email");
  const audience = field(body, "audience");
  const organization = field(body, "organization");
  const topic = field(body, "topic");
  const mode = field(body, "mode");
  const date = field(body, "date");
  const slot = field(body, "slot");
  const message = field(body, "message", true);

  if (name.length < 2 || name.length > 100) return json({ error: "Vérifiez le nom saisi." }, 400);
  if (!/^[0-9 +().-]{8,30}$/.test(phone)) return json({ error: "Vérifiez le numéro de téléphone." }, 400);
  if (email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return json({ error: "Vérifiez l’adresse e-mail saisie." }, 400);
  if (!appointment.audiences.includes(audience)) return json({ error: "Sélectionnez votre profil." }, 400);
  if (organization.length > 120) return json({ error: "Le nom de la structure est trop long." }, 400);
  if (!appointment.topics.includes(topic)) return json({ error: "Choisissez un domaine." }, 400);
  if (!appointment.modes.includes(mode)) return json({ error: "Choisissez un type de rendez-vous." }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return json({ error: "Choisissez une date valide." }, 400);
  if (!appointment.slots.includes(slot)) return json({ error: "Choisissez un créneau." }, 400);
  if (message.length > 1000) return json({ error: "Le message est trop long." }, 400);
  if (field(body, "consent") !== "oui") return json({ error: "Merci d’accepter d’être recontacté." }, 400);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now();
  if (attempts.size > 1000) for (const [key, entry] of attempts) if (entry.resetAt <= now) attempts.delete(key);
  const previous = attempts.get(ip);
  if ((previous && previous.resetAt > now && previous.count >= 5) || (global.resetAt > now && global.count >= 60)) return json({ error: "Trop de demandes. Réessayez dans quelques minutes." }, 429);
  if (!previous || previous.resetAt <= now) attempts.set(ip, { count: 1, resetAt: now + 15 * 60_000 });
  else previous.count += 1;
  if (global.resetAt <= now) global = { count: 1, resetAt: now + 15 * 60_000 };
  else global.count += 1;

  const rows: [string, string][] = [
    ["Nom", name],
    ["Téléphone / WhatsApp", phone],
    ["E-mail", email || "Non renseigné"],
    ["Profil", audience],
    ...(organization ? [["Structure", organization] as [string, string]] : []),
    ["Domaine", topic],
    ["Type de rendez-vous", mode],
    ["Date souhaitée", frenchDate(date)],
    ["Créneau", slot],
    ["Motif", message || "Non précisé"],
  ];
  // Chaque demande est gardée pour le tableau de bord, même si l’e-mail échoue.
  const channel = field(body, "channel") === "whatsapp" ? "whatsapp" : "email";
  let saved = true;
  try {
    await addRequest({ channel, name, phone, fields: rows });
  } catch (error) {
    console.error("CAMS request could not be saved", error instanceof Error ? error.message : "Unknown error");
    saved = false;
    if (channel === "whatsapp") return json({ error: "Demande non enregistrée." }, 500);
  }
  // Adresse du script Google (voir EMAIL_SETUP.md) : c’est le compte Gmail du cabinet qui envoie l’e-mail.
  // Chez SafariCloud, MAIL_TO (contact@cams.ci) passe avant le script Google.
  const scriptUrl = process.env.GOOGLE_SCRIPT_URL;
  const mailTo = process.env.MAIL_TO;
  if (channel === "whatsapp" || (saved && !scriptUrl && !mailTo)) return json({ ok: true });
  if (!scriptUrl && !mailTo) return json({ error: "La demande n’a pas pu être transmise. Utilisez WhatsApp." }, 503);

  const text = ["Nouvelle demande de rendez-vous reçue depuis le site CAMS.", "", ...rows.map(([k, v]) => `${k} : ${v}`)].join("\n");
  const whatsappLink = `https://wa.me/${waNumber(phone)}`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#1f2622">
<h2 style="color:#165a37;margin:0 0 4px">Nouvelle demande de rendez-vous</h2>
<p style="color:#4b544e;margin:0 0 18px">Reçue depuis le site du CAMS.</p>
<table style="width:100%;border-collapse:collapse;font-size:15px">${rows.map(([k, v]) => `<tr><td style="padding:9px 12px;border-bottom:1px solid #e5dfd2;color:#8a6416;font-weight:bold;width:40%;vertical-align:top">${escapeHtml(k)}</td><td style="padding:9px 12px;border-bottom:1px solid #e5dfd2;white-space:pre-wrap">${escapeHtml(v)}</td></tr>`).join("")}</table>
<p style="margin:20px 0 0"><a href="tel:${escapeHtml(phone.replace(/[^\d+]/g, ""))}" style="background:#165a37;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Appeler</a>&nbsp;
<a href="${escapeHtml(whatsappLink)}" style="background:#25d366;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Répondre sur WhatsApp</a></p>
</div>`;

  if (mailTo) {
    try {
      await sendLocalMail(mailTo, `Rendez-vous : ${name} — ${topic}`, email, text, html);
      return json({ ok: true });
    } catch (error) {
      console.error("CAMS contact email could not be sent by the server", error instanceof Error ? error.message : "Unknown error");
      if (saved) return json({ ok: true });
      return json({ error: "L’e-mail n’a pas pu être envoyé. Réessayez ou utilisez WhatsApp." }, 502);
    }
  }
  if (!scriptUrl) return json({ ok: true });
  try {
    const response = await fetch(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject: `Rendez-vous : ${name} — ${topic}`, replyTo: email, text, html }),
      signal: AbortSignal.timeout(15_000),
    });
    // En cas d’erreur, Google renvoie une page HTML avec le code 200 : seul « ok » vaut confirmation.
    if (!response.ok || (await response.text()).trim() !== "ok") {
      console.error("Google Apps Script rejected a CAMS contact request", response.status);
      if (saved) return json({ ok: true });
      return json({ error: "L’e-mail n’a pas pu être envoyé. Réessayez ou utilisez WhatsApp." }, 502);
    }
    return json({ ok: true });
  } catch (error) {
    console.error("CAMS contact email request failed", error instanceof Error ? error.message : "Unknown error");
    if (saved) return json({ ok: true });
    return json({ error: "Le service e-mail est indisponible. Réessayez ou utilisez WhatsApp." }, 502);
  }
}
