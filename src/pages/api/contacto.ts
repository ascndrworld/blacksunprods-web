import type { APIRoute } from "astro";
import { SITE as BRAND, absUrl, hasWhatsapp, hasPhone, phoneLabel } from "../../config/site.mjs";
import { clientTypeLabel, prioridad, PRIORIDAD_TXT, type Lead } from "../../lib/dossier";
import { createNotionLead } from "../../lib/notionLead";

// Endpoint bajo demanda (serverless en Vercel); el resto del sitio sigue estático.
export const prerender = false;

// ── Config de remitentes/destinatario (sale de src/config/site.mjs) ──
const OWNER_EMAIL = BRAND.email;                         // firma y reply_to de la auto-respuesta
const NOTIFY_TO   = BRAND.notifyTo;                      // a quién le llega el aviso (ver site.mjs)
const FROM_NOTIFY = `Web ${BRAND.name} <${BRAND.notifySender}>`; // remitente del aviso (no es info@: ver site.mjs)
const FROM_REPLY  = `${BRAND.name} <${BRAND.email}>`;     // remitente de la auto-respuesta

// ── Marca (para el diseño de los emails) ──
const SITE = BRAND.url;
const BAND = absUrl(BRAND.emailBanner); // logo sobre banda (imagen: Gmail no la recolorea)
const IG   = BRAND.instagram;
const IG_LABEL = IG.replace(/^https?:\/\/(www\.)?/, "");

// ── Vía urgente para la auto-respuesta ──
// El email que recibe el cliente decía "menos de 24 horas" y no daba
// ninguna forma de contactar: un técnico de ayuntamiento con el pliego
// cerrando esta semana se quedaba esperando sin saber que podía escribir.
// Solo aparece si hay número real (ver los guards de site.mjs).
const URGENT_WA   = hasWhatsapp() ? `https://wa.me/${BRAND.whatsapp}` : "";
const URGENT_TEL  = hasPhone() ? phoneLabel() : "";

const RESEND_API_KEY =
  import.meta.env.RESEND_API_KEY ??
  (globalThis as any).process?.env?.RESEND_API_KEY;

// ── Telegram (aviso instantáneo de nuevo lead) ──
const TELEGRAM_BOT_TOKEN =
  import.meta.env.TELEGRAM_BOT_TOKEN ??
  (globalThis as any).process?.env?.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID =
  import.meta.env.TELEGRAM_CHAT_ID ??
  (globalThis as any).process?.env?.TELEGRAM_CHAT_ID;

// ── Airtable (CRM: cada lead queda registrado como fila) ──
const AIRTABLE_TOKEN =
  import.meta.env.AIRTABLE_TOKEN ??
  (globalThis as any).process?.env?.AIRTABLE_TOKEN;
const AIRTABLE_BASE_ID =
  import.meta.env.AIRTABLE_BASE_ID ??
  (globalThis as any).process?.env?.AIRTABLE_BASE_ID;
const AIRTABLE_TABLE =
  import.meta.env.AIRTABLE_TABLE ??
  (globalThis as any).process?.env?.AIRTABLE_TABLE;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function esc(s: string) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function isValidEmail(v: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

/**
 * Pasa el teléfono que escribió el cliente a los dígitos que quiere wa.me
 * (prefijo de país incluido, sin "+" ni espacios).
 *
 * Devuelve "" cuando no puede estar seguro, y entonces el aviso no pinta
 * el enlace de WhatsApp: un enlace a un número equivocado es peor que no
 * tener enlace, porque acabas escribiéndole a un desconocido.
 */
function waDigits(raw: string): string {
  const d = String(raw).replace(/\D/g, "");
  if (!d) return "";
  // 00 34 ... → 34 ...
  const n = d.startsWith("00") ? d.slice(2) : d;
  // Nueve dígitos y empieza por 6/7/8/9: móvil o fijo español sin prefijo.
  if (/^[6789]\d{8}$/.test(n)) return "34" + n;
  // Ya trae prefijo de país (España u otro): se usa tal cual.
  if (n.length >= 11 && n.length <= 15) return n;
  return "";
}

// "Plantilla" base de los emails: cabecera (banda con logo, imagen) + cuerpo claro + pie.
// El cuerpo es claro a propósito: Gmail recolorea fondos pero NO imágenes, así que la
// banda negra con el logo crema se ve siempre bien, y el resto sobrevive al modo oscuro.
function shell(body: string, preheader = "") {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
</head>
<body style="margin:0;padding:0;background-color:#e7e2d4;">
  ${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(preheader)}&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;&#8203;&nbsp;</div>` : ""}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e7e2d4" style="background-color:#e7e2d4;">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid rgba(0,0,0,0.08);">
        <tr><td style="padding:0;font-size:0;line-height:0;">
          <img src="${BAND}" alt="${BRAND.name}" width="600" style="display:block;border:0;width:100%;max-width:600px;height:auto;">
        </td></tr>
        <tr><td style="padding:40px;font-family:Montserrat,Helvetica,Arial,sans-serif;color:#141414;">
          ${body}
        </td></tr>
        <tr><td align="center" style="padding:26px 40px;border-top:1px solid rgba(0,0,0,0.08);font-family:Montserrat,Helvetica,Arial,sans-serif;text-align:center;">
          <p style="margin:0;font-size:12px;line-height:1.7;letter-spacing:0.03em;color:#8a857a;text-align:center;">
            ${BRAND.name} · ${BRAND.tagline}<br>
            <a href="${SITE}" style="color:#5a564e;text-decoration:none;">${BRAND.domainLabel}</a>
            &nbsp;·&nbsp;
            <a href="${IG}" style="color:#5a564e;text-decoration:none;">Instagram</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function field(label: string, value: string) {
  return `<tr><td style="padding:0 0 20px;">
    <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#9a948a;margin:0 0 4px;">${label}</div>
    <div style="font-size:16px;line-height:1.5;color:#141414;">${value}</div>
  </td></tr>`;
}

const BTN = "display:inline-block;background:#000000;color:#F3F3F0;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;padding:14px 30px;";
const BTN2 = "display:inline-block;background:#ffffff;color:#141414;border:1px solid #141414;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;text-decoration:none;padding:13px 22px;";
const P = "margin:0 0 16px;font-size:16px;line-height:1.65;color:#4a4744;";

// Fila de botones para los emails.
function buttons(list: [string, string, boolean?][]) {
  // Enlaces inline-block: en móvil bajan solos de línea, sin depender de flex.
  const links = list.filter(([href]) => href).map(([href, label, primary]) =>
    `<a href="${esc(href)}" style="${primary ? BTN : BTN2}line-height:1.2;margin:0 8px 10px 0;">${label}</a>`).join("");
  return `<div style="margin:6px 0 0;font-size:0;line-height:0;">${links}</div>`;
}

// Resumen compacto: solo lo que el cliente rellenó (nada de «No indicado»).
function summaryRows(rows: [string, string | undefined][]) {
  return rows.filter(([, v]) => v && String(v).trim()).map(([k, v]) =>
    `<tr><td style="padding:7px 16px 7px 0;font-size:13px;color:#8a857a;white-space:nowrap;vertical-align:top;">${k}</td><td style="padding:7px 0;font-size:15px;line-height:1.45;color:#141414;">${esc(String(v))}</td></tr>`).join("");
}

const firstName = (n: string) => n.trim().split(/\s+/)[0] || n;

// Qué hacer con cada prioridad (lo mismo que el manual de Notion).
const PRIO_ACCION: Record<string, string> = {
  A: "Llámale hoy. Si no coge, manda el WhatsApp de abajo, que ya está escrito.",
  B: "Respóndele en 24–48 h. Tienes la primera respuesta escrita en los botones.",
  C: "Poco presupuesto para un evento completo: ofrécele alquiler técnico o un artista suelto.",
};

// Primera respuesta lista para enviar (plantillas del manual).
function primeraRespuesta(lead: Lead, prio: string) {
  const n = firstName(lead.name);
  const yo = `Soy ${BRAND.ownerName}, de ${BRAND.name}.`;
  if (prio === "C") {
    return `Hola, ${n}. ${yo} Gracias por escribirnos. Con ese presupuesto no podemos producir el evento completo, pero sí podemos ayudarte con alquiler de sonido e iluminación o con un artista o DJ. ¿Te cuento opciones y precios?`;
  }
  const que = lead.eventType || (lead.date ? `vuestro evento (${lead.date})` : "vuestro evento");
  return `Hola, ${n}. ${yo} Gracias por escribirnos por ${que}. Para darte un presupuesto ajustado, ¿te viene bien que hablemos 10 minutos hoy o mañana? Así cerramos fecha, sitio, número de personas y lo que necesitáis.`;
}

const ORIGEN: Record<string, string> = {
  home: "Formulario corto de la home",
  contacto: "Formulario completo (/contacto)",
};

async function sendEmail(payload: Record<string, unknown>) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Resend ${res.status}: ${detail}`);
  }
  return res.json();
}

// Envía un mensaje al chat de Telegram del dueño (parse_mode HTML; escapa el
// contenido con esc()). replyMarkup opcional = botones inline (aprobar/descartar).
async function sendTelegram(text: string, replyMarkup?: unknown) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    console.warn("Telegram sin configurar (faltan TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID).");
    return;
  }
  const body: Record<string, unknown> = {
    chat_id: TELEGRAM_CHAT_ID,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  };
  if (replyMarkup) body.reply_markup = replyMarkup;

  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Telegram ${res.status}: ${detail}`);
  }
  return res.json();
}

// Las propuestas de /artistas llegan por este mismo endpoint con clientType
// "artista". No son clientes: cambian el asunto, los campos del aviso y la
// auto-respuesta, y no llevan el botón de dossier (investigar a quien nos
// contrata no aplica a quien quiere tocar).
const isArtist = (lead: Lead) => lead.clientType === "artista";

// Texto plano con lo propio del artista, para Airtable (columna "Consulta").
function artistSummary(lead: Lead) {
  return [
    lead.artistName && `Nombre artístico: ${lead.artistName}`,
    lead.goal && `Busca: ${lead.goal}`,
    lead.style && `Estilo: ${lead.style}`,
    lead.fee && `Caché neto: ${lead.fee}${lead.travel ? ` (${lead.travel})` : ""}`,
    lead.sound && `Sonido propio: ${lead.sound}`,
    lead.video && `Vídeo: ${lead.video}`,
    lead.links && `Enlaces:\n${lead.links}`,
    lead.consulta && `Mensaje:\n${lead.consulta}`,
  ].filter(Boolean).join("\n\n");
}

// Convierte en enlaces las URL que el artista pegó (una por línea o separadas
// por espacios). El resto del texto se escapa tal cual.
function linkify(text: string) {
  return esc(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#141414;text-decoration:underline;word-break:break-all;">$1</a>')
    .replace(/\n/g, "<br>");
}

// Registra el lead en Airtable (CRM). Nunca lanza: si algo falla (config
// ausente, API caída, campo inexistente) avisa por consola y devuelve null,
// para no romper la respuesta al usuario. Devuelve el id del registro creado
// ("rec…") por si más adelante se quiere actualizar su Estado.
async function createLead(lead: Lead): Promise<string | null> {
  if (!AIRTABLE_TOKEN || !AIRTABLE_BASE_ID || !AIRTABLE_TABLE) {
    console.warn(
      "Airtable sin configurar (faltan AIRTABLE_TOKEN / AIRTABLE_BASE_ID / AIRTABLE_TABLE)."
    );
    return null;
  }

  try {
    // El nombre de la tabla puede llevar espacios o acentos: hay que escaparlo.
    const url = `https://api.airtable.com/v0/${AIRTABLE_BASE_ID}/${encodeURIComponent(AIRTABLE_TABLE)}`;

    // Una propuesta de artista va a la misma tabla, sin columnas nuevas:
    // la disciplina ocupa "Tipo de evento", la ciudad "Municipio/Recinto" y
    // el resto (nombre artístico, enlaces…) se junta en "Consulta".
    const artist = isArtist(lead);
    const fields: Record<string, string> = {
      Nombre: artist && lead.artistName ? `${lead.artistName} (${lead.name})` : lead.name,
      Email: lead.email,
      "Tipo de cliente": clientTypeLabel(lead.clientType),
      "Tipo de evento": lead.eventType,
      "Municipio/Recinto": lead.location,
      Fecha: lead.date,
      Aforo: lead.capacity,
      Consulta: artist ? artistSummary(lead) : [lead.budget && `Presupuesto: ${lead.budget}`, lead.consulta].filter(Boolean).join("\n\n"),
      Estado: "Nuevo",
      Fuente: "Web",
    };
    // Solo se manda si el cliente lo dejó: así un lead sin teléfono entra
    // igual aunque la columna todavía no exista en la tabla.
    if (lead.phone) fields["Teléfono"] = lead.phone;

    const send = (f: Record<string, string>) =>
      fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${AIRTABLE_TOKEN}`,
          "Content-Type": "application/json",
        },
        // typecast: si "Tipo de cliente" es de selección, Airtable crea la
        // opción que falte (p. ej. "Artista / grupo") en vez de rechazar el lead.
        body: JSON.stringify({ fields: f, typecast: true }),
      });

    let res = await send(fields);

    // Airtable rechaza el registro entero si menciona una columna que no
    // existe. Antes que perder el lead, se reintenta sin esa columna: el
    // dato se pierde, el cliente no. Pasa al añadir un campo aquí y
    // olvidarse de crearlo en la tabla.
    if (!res.ok && res.status === 422) {
      const body = await res.text().catch(() => "");
      // Se busca sobre el mensaje ya parseado: en el JSON crudo las comillas
      // que rodean el nombre del campo vienen escapadas y no casan.
      let message = body;
      try {
        message = JSON.parse(body)?.error?.message ?? body;
      } catch {}
      const unknown = message.match(/Unknown field name:\s*"?([^"]+)"?/)?.[1]?.trim();
      if (unknown && unknown in fields) {
        console.warn(
          `Airtable no tiene la columna "${unknown}": se reintenta sin ella. Créala en la tabla para no perder ese dato.`
        );
        delete fields[unknown];
        res = await send(fields);
      } else {
        console.warn(`Lead no registrado en Airtable — 422: ${body}`);
        return null;
      }
    }

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(`Lead no registrado en Airtable — ${res.status}: ${detail}`);
      return null;
    }

    const data: any = await res.json();
    return data?.id ?? null;
  } catch (err) {
    console.warn("Lead no registrado en Airtable:", err);
    return null;
  }
}

export const POST: APIRoute = async ({ request }) => {
  if (!RESEND_API_KEY) {
    console.error("Falta RESEND_API_KEY en el entorno.");
    return json(500, { error: "config" });
  }

  let data: any;
  try {
    data = await request.json();
  } catch {
    return json(400, { error: "Petición inválida." });
  }

  const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
  const lead: Lead = {
    name: str(data.name),
    email: str(data.email),
    phone: str(data.phone, 40),
    clientType: str(data.clientType, 40),
    eventType: str(data.eventType),
    location: str(data.location),
    date: str(data.date),
    capacity: str(data.capacity, 40),
    consulta: str(data.consulta, 600),
    artistName: str(data.artistName, 120),
    style: str(data.style, 120),
    goal: str(data.goal, 80),
    links: str(data.links, 600),
    budget: str(data.budget, 40),
    fee: str(data.fee, 60),
    travel: str(data.travel, 40),
    sound: str(data.sound, 40),
    video: str(data.video, 400),
    adult: data.adult === true,
    terms: data.terms === true,
  };
  const artist = isArtist(lead);
  const { name, email, consulta } = lead;
  const tipo = clientTypeLabel(lead.clientType);
  const website = data.website || ""; // honeypot
  const source = str(data.source, 20);

  // Bot: fingimos éxito y no enviamos nada
  if (website) return json(200, { ok: true });

  if (!name || !email) return json(400, { error: "Completa al menos nombre y email." });
  if (!isValidEmail(email)) return json(400, { error: "Revisa el formato del email." });
  // 20/12: las propuestas de artista que buscan fechas tienen que traer las
  // condiciones aceptadas, el caché y un vídeo (así no hay que pedirlos a mano).
  if (artist && (!lead.goal || /fechas/i.test(lead.goal))) {
    if (!lead.adult || !lead.terms) return json(400, { error: "Para mandar la propuesta tienes que ser mayor de 18 y aceptar las condiciones." });
    if (!lead.fee || !lead.video) return json(400, { error: "Indica tu caché neto y un enlace a un vídeo en directo." });
  }
  const prio = prioridad(lead);

  // Altas en el CRM en paralelo (no lanzan nunca). Notion se espera hasta 4 s
  // para poder poner el enlace a la ficha en el aviso.
  const leadRecord = createLead(lead);
  const notionRecord = createNotionLead(lead);
  const notionUrl = await Promise.race([notionRecord, new Promise<null>((r) => setTimeout(() => r(null), 4000))]);

  const wa = waDigits(lead.phone);
  const reply = primeraRespuesta(lead, prio);
  const replySubject = `${BRAND.name} · ${lead.eventType || "tu evento"}`;
  const mailtoReply = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(replySubject)}&body=${encodeURIComponent(reply + "\n\nUn saludo,\n" + BRAND.ownerName)}`;
  const waReply = wa ? `https://wa.me/${wa}?text=${encodeURIComponent(reply)}` : "";
  const telLink = lead.phone ? `tel:${wa ? "+" + wa : lead.phone.replace(/\s/g, "")}` : "";

  const phoneField = lead.phone ? field("Teléfono", `<a href="tel:${esc(waDigits(lead.phone) ? "+" + waDigits(lead.phone) : lead.phone)}" style="color:#141414;text-decoration:underline;">${esc(lead.phone)}</a>${waDigits(lead.phone) ? ` · <a href="https://wa.me/${waDigits(lead.phone)}" style="color:#141414;text-decoration:underline;">WhatsApp</a>` : ""}`) : "";
  const emailField = field("Email", `<a href="mailto:${esc(email)}" style="color:#141414;text-decoration:underline;">${esc(email)}</a>`);
  const artistLabel = lead.artistName || name;

  const notifyHtml = artist ? shell(`
    <div style="font-size:11px;letter-spacing:0.28em;text-transform:uppercase;color:#9a948a;margin:0 0 8px;">Propuesta de artista</div>
    <h1 style="margin:0 0 30px;font-size:26px;font-weight:800;letter-spacing:-0.5px;color:#141414;">${esc(artistLabel)} quiere tocar con vosotros</h1>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${field("Nombre artístico", esc(lead.artistName || "") || "No indicado")}
      ${field("Contacto", esc(name))}
      ${emailField}
      ${phoneField}
      ${field("Qué son", esc(lead.eventType) || "No indicado")}
      ${field("Qué buscan", esc(lead.goal || "") || "No indicado")}
      ${field("Estilo o repertorio", esc(lead.style || "") || "No indicado")}
      ${field("Desde dónde", esc(lead.location) || "No indicado")}
      ${field("Caché neto", esc(lead.fee || "") || "No indicado")}
      ${field("Desplazamiento", esc(lead.travel || "") || "No indicado")}
      ${field("Sonido propio", esc(lead.sound || "") || "No indicado")}
      ${field("Vídeo en directo", lead.video ? linkify(lead.video) : "No indicado")}
      ${field("Condiciones", lead.terms ? "Aceptadas · mayor de 18" : "No aceptadas")}
      ${field("Enlaces", lead.links ? linkify(lead.links) : "Ninguno")}
      ${field("Mensaje", esc(consulta).replace(/\n/g, "<br>") || "Sin mensaje")}
    </table>
    ${buttons([[notionUrl || "", "Ver en Notion", true], [`mailto:${encodeURIComponent(email)}`, "Responder"]])}`,
    `${lead.fee ? `Caché ${lead.fee} · ` : ""}${lead.style || lead.eventType || ""}`) : shell(`
    <div style="font-size:11px;letter-spacing:0.28em;text-transform:uppercase;color:#9a948a;margin:0 0 8px;">Nuevo contacto · ${esc(ORIGEN[source] || "Web")}</div>
    <h1 style="margin:0 0 10px;font-size:26px;font-weight:800;letter-spacing:-0.5px;color:#141414;">${esc(PRIORIDAD_TXT[prio])}</h1>
    <p style="${P}">${esc(PRIO_ACCION[prio] || "")}</p>
    <div style="font-size:22px;font-weight:800;color:#141414;margin:22px 0 2px;">${esc(name)}</div>
    <div style="font-size:15px;color:#4a4744;margin:0 0 18px;">${esc([tipo, lead.location].filter(Boolean).join(" · ") || "Sin tipo indicado")}</div>
    ${buttons([
      [telLink, "Llamar", true],
      [waReply, "WhatsApp"],
      [mailtoReply, "Email"],
      [notionUrl || "", "Notion"],
    ])}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:22px 0 0;border-top:1px solid rgba(0,0,0,0.08);">
      ${summaryRows([
        ["Evento", lead.eventType],
        ["Fecha", lead.date],
        ["Aforo", lead.capacity],
        ["Presupuesto", lead.budget],
        ["Email", email],
        ["Teléfono", lead.phone],
      ])}
    </table>
    ${consulta ? `<div style="margin:20px 0 0;padding:16px 18px;background:#f4f1ea;font-size:15px;line-height:1.6;color:#141414;">${esc(consulta).replace(/\n/g, "<br>")}</div>` : ""}
    <div style="margin:26px 0 0;padding:16px 18px;border-left:3px solid #141414;font-size:14px;line-height:1.6;color:#4a4744;">
      <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#9a948a;margin:0 0 6px;">Primera respuesta (ya va en los botones)</div>
      ${esc(reply)}
    </div>`, `${PRIO_ACCION[prio] || ""}`);

  const lo = summaryRows(artist ? [
    ["Artista", lead.artistName],
    ["Formato", lead.eventType],
    ["Estilo", lead.style],
    ["Desde", lead.location],
    ["Caché neto", lead.fee],
    ["Desplazamiento", lead.travel],
    ["Sonido propio", lead.sound],
    ["Vídeo", lead.video],
  ] : [
    ["Quién eres", tipo],
    ["Evento", lead.eventType],
    ["Lugar", lead.location],
    ["Fecha", lead.date],
    ["Personas", lead.capacity],
    ["Presupuesto", lead.budget],
  ]);
  const loBox = lo ? `<div style="margin:6px 0 24px;padding:18px 20px;background:#f4f1ea;">
      <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#9a948a;margin:0 0 6px;">Lo que nos has contado</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lo}</table>
    </div>` : "";
  const pasos = artist ? "" : `
    <div style="font-size:10px;letter-spacing:0.18em;text-transform:uppercase;color:#9a948a;margin:0 0 10px;">Qué pasa ahora</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;">
      ${[["1", "Hablamos", `Te ${lead.phone ? "llamamos o escribimos" : "escribimos"} para cerrar fecha, sitio y lo que necesit&aacute;is.`],
         ["2", "Presupuesto en 48 h", "Desglosado, para que sepas qué pagas y qué incluye."],
         ["3", "Reservamos la fecha", "Si te encaja, la bloqueamos para ti."]]
        .map(([n, t, d]) => `<tr><td style="width:34px;padding:0 0 14px;vertical-align:top;"><div style="width:26px;height:26px;line-height:26px;border:1px solid #141414;border-radius:13px;text-align:center;font-size:12px;font-weight:700;color:#141414;">${n}</div></td><td style="padding:2px 0 14px;font-size:15px;line-height:1.5;color:#4a4744;"><strong style="color:#141414;">${t}.</strong> ${d}</td></tr>`).join("")}
    </table>`;

  const autoHtml = shell(`
    <h1 style="margin:0 0 22px;font-size:28px;font-weight:800;letter-spacing:-0.5px;color:#141414;">Gracias, ${esc(firstName(name))}</h1>
    ${artist
      ? `<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:#4a4744;">Hemos recibido la propuesta de <strong style="color:#141414;">${esc(artistLabel)}</strong> y entra en nuestro catálogo de artistas. Cuando un ayuntamiento, una sala o un promotor nos pida un formato como el vuestro, te escribimos con fecha, sitio y condiciones.</p>
    <p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:#4a4744;">Si no tienes noticias nuestras, es que todavía no ha salido esa fecha: no hace falta que nos vuelvas a escribir.</p>
    <p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:#4a4744;">Mientras tanto, puedes ver lo que producimos en <a href="${IG}" style="color:#141414;text-decoration:underline;">Instagram</a>.</p>`
      : `<p style="${P}">Ya tenemos tu solicitud. ${esc(BRAND.ownerName)} la revisa personalmente y te responde en <strong style="color:#141414;">menos de 24 horas</strong>.</p>`}
    ${loBox}
    ${pasos}
    <p style="${P}">${artist ? "Si cambia tu caché, tu formación o tu vídeo, responde a este correo y lo actualizamos." : "¿Falta algo o quieres cambiar un dato? Responde a este correo y lo añadimos."}</p>
    ${!artist && URGENT_TEL ? `<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:#4a4744;">Si te corre prisa, ${URGENT_WA ? `escr&iacute;benos por <a href="${URGENT_WA}" style="color:#141414;text-decoration:underline;">WhatsApp</a> o ll&aacute;manos` : "ll&aacute;manos"} al <a href="tel:${esc(BRAND.phone)}" style="color:#141414;text-decoration:underline;white-space:nowrap;">${esc(URGENT_TEL)}</a>.</p>` : ""}
    ${artist ? "" : buttons([[`${SITE}/proyectos`, "Ver nuestros proyectos", true]])}
    <p style="margin:30px 0 0;font-size:15px;line-height:1.6;color:#4a4744;">Un saludo,<br><strong style="color:#141414;">${BRAND.ownerName}</strong><br><span style="color:#8a857a;">${BRAND.name}</span></p>`,
    artist ? "Tu propuesta entra en nuestro catálogo de artistas." : "Te respondemos en menos de 24 h. Aquí tienes lo que nos has contado.");

  // Versiones en texto plano (alternativa al HTML: mejora entregabilidad y accesibilidad).
  const notifyText = artist ? [
    "PROPUESTA DE ARTISTA",
    "",
    `Nombre artístico: ${lead.artistName || "No indicado"}`,
    `Contacto: ${name}`,
    `Email: ${email}`,
    `Teléfono: ${lead.phone || "No indicado"}`,
    `Qué son: ${lead.eventType || "No indicado"}`,
    `Qué buscan: ${lead.goal || "No indicado"}`,
    `Estilo o repertorio: ${lead.style || "No indicado"}`,
    `Desde dónde: ${lead.location || "No indicado"}`,
    `Caché neto: ${lead.fee || "No indicado"}`,
    `Desplazamiento: ${lead.travel || "No indicado"}`,
    `Sonido propio: ${lead.sound || "No indicado"}`,
    `Vídeo en directo: ${lead.video || "No indicado"}`,
    `Enlaces: ${lead.links || "Ninguno"}`,
    `Mensaje: ${consulta || "Sin mensaje"}`,
    "",
    `Responder: ${email}`,
    "",
    "—",
    `${BRAND.name} · ${BRAND.tagline}`,
    `${BRAND.domainLabel} · ${IG_LABEL}`,
  ].join("\n") : [
    "NUEVO CONTACTO",
    "",
    PRIORIDAD_TXT[prio],
    PRIO_ACCION[prio] || "",
    "",
    `Nombre: ${name}`,
    `Email: ${email}`,
    `Teléfono: ${lead.phone || "No indicado"}`,
    `Quién es: ${tipo || "No indicado"}`,
    `Tipo de evento: ${lead.eventType || "No indicado"}`,
    `Municipio o recinto: ${lead.location || "No indicado"}`,
    `Fecha aproximada: ${lead.date || "No indicada"}`,
    `Aforo estimado: ${lead.capacity || "No indicado"}`,
    `Presupuesto orientativo: ${lead.budget || "No indicado"}`,
    `Mensaje: ${consulta || "Sin mensaje"}`,
    `Origen: ${ORIGEN[source] || "Web"}`,
    ...(notionUrl ? [`Notion: ${notionUrl}`] : []),
    "",
    "Primera respuesta:",
    reply,
    "",
    "—",
    `${BRAND.name} · ${BRAND.tagline}`,
    `${BRAND.domainLabel} · ${IG_LABEL}`,
  ].join("\n");

  const autoText = [
    `Gracias, ${firstName(name)}`,
    "",
    artist
      ? `Hemos recibido la propuesta de ${artistLabel} y entra en nuestro catálogo de artistas. Cuando un ayuntamiento, una sala o un promotor nos pida un formato como el vuestro, te escribimos con fecha, sitio y condiciones. Si no tienes noticias nuestras, es que todavía no ha salido esa fecha: no hace falta que nos vuelvas a escribir.`
      : `Ya tenemos tu solicitud. ${BRAND.ownerName} la revisa personalmente y te responde en menos de 24 horas.\n\nQué pasa ahora:\n1. Hablamos para cerrar fecha, sitio y lo que necesitáis.\n2. Presupuesto desglosado en 48 h.\n3. Si te encaja, reservamos la fecha.`,
    "",
    artist ? "Si cambia tu caché, tu formación o tu vídeo, responde a este correo y lo actualizamos." : "¿Falta algo o quieres cambiar un dato? Responde a este correo.",
    ...(!artist && URGENT_TEL
      ? [
          "",
          URGENT_WA
            ? `Si te corre prisa, escr\u00edbenos por WhatsApp o ll\u00e1manos al ${URGENT_TEL}.`
            : `Si te corre prisa, ll\u00e1manos al ${URGENT_TEL}.`,
        ]
      : []),
    "",
    "Un saludo,",
    BRAND.ownerName,
    "",
    "—",
    `${BRAND.name} · ${BRAND.tagline}`,
    `${BRAND.domainLabel} · ${IG_LABEL}`,
  ].join("\n");

  // 1) Aviso a ti (obligatorio) — responder va directo al cliente
  try {
    await sendEmail({
      from: FROM_NOTIFY,
      to: NOTIFY_TO,
      reply_to: email,
      subject: artist
        ? `Propuesta de artista: ${artistLabel}${lead.eventType ? ` · ${lead.eventType}` : ""}`
        : `${prio === "A" ? "🔥 " : ""}[${prio}] ${name}${tipo ? ` · ${tipo}` : ""}${lead.capacity ? ` · ${lead.capacity} pers.` : ""}${lead.budget ? ` · ${lead.budget}` : ""}`,
      html: notifyHtml,
      text: notifyText,
    });
  } catch (err) {
    console.error("Error enviando aviso:", err);
    return json(502, { error: "No hemos podido enviar el mensaje." });
  }

  // 2) Auto-respuesta al cliente (no bloquea: si falla, el aviso ya salió)
  try {
    await sendEmail({
      from: FROM_REPLY,
      to: [email],
      reply_to: OWNER_EMAIL,
      subject: artist
        ? `Recibida tu propuesta, ${firstName(name)}`
        : `Recibido, ${firstName(name)}: te respondemos en menos de 24 h`,
      html: autoHtml,
      text: autoText,
    });
  } catch (err) {
    console.warn("Auto-respuesta no enviada:", err);
  }

  // 3) Alta en el CRM (Airtable). Se lanza aquí sin await para que viaje en
  //    paralelo al aviso de Telegram; createLead() no lanza nunca, así que la
  //    promesa es segura mientras está en vuelo.
  // 3) Las altas en Airtable y Notion ya se lanzaron arriba (leadRecord / notionRecord).

  // 4) Aviso instantáneo a Telegram (no bloquea: si falla, el email ya salió)
  const tgText = artist ? [
    "🎤 <b>Propuesta de artista</b> · /artistas",
    "",
    `🎶 <b>${esc(artistLabel)}</b>`,
    `👤 ${esc(name)}`,
    `✉️ ${esc(email)}`,
    `📞 ${esc(lead.phone) || "—"}`,
    `🎛 ${esc(lead.eventType) || "—"} · ${esc(lead.style || "") || "—"}`,
    `🎯 ${esc(lead.goal || "") || "—"}`,
    `📍 ${esc(lead.location) || "—"}`,
    `💶 Caché neto: ${esc(lead.fee || "") || "—"} · desplazamiento: ${esc(lead.travel || "") || "—"}`,
    `🔊 Sonido propio: ${esc(lead.sound || "") || "—"}`,
    `🎥 ${esc(lead.video || "") || "sin vídeo"}`,
    "",
    "🔗 <b>Enlaces</b>",
    esc(lead.links || "") || "Ninguno",
    "",
    "📝 <b>Mensaje</b>",
    esc(consulta) || "Sin mensaje",
    ...(notionUrl ? ["", `<a href="${esc(notionUrl)}">Ficha en Notion</a>`] : []),
  ].join("\n") : [
    `📩 <b>Nuevo cliente</b> · ${esc(PRIORIDAD_TXT[prio])}`,
    "",
    `👤 <b>${esc(name)}</b>`,
    `✉️ ${esc(email)}`,
    `📞 ${esc(lead.phone) || "—"}`,
    `🏢 ${esc(tipo) || "—"}`,
    `🎪 ${esc(lead.eventType) || "—"}`,
    `📍 ${esc(lead.location) || "—"}`,
    `📅 ${esc(lead.date) || "—"}`,
    `👥 ${esc(lead.capacity) || "—"}`,
    `💶 ${esc(lead.budget || "") || "presupuesto no indicado"}`,
    "",
    "📝 <b>Consulta</b>",
    esc(consulta) || "Sin mensaje",
    "",
    `👉 ${esc(PRIO_ACCION[prio] || "")}`,
    [waReply && `<a href="${esc(waReply)}">WhatsApp con respuesta escrita</a>`, notionUrl && `<a href="${esc(notionUrl)}">Ficha en Notion</a>`].filter(Boolean).join(" · "),
  ].join("\n");
  // Botones: el dossier (que cuesta API) NO se lanza solo. Tú decides desde Telegram.
  const tgButtons = {
    inline_keyboard: [[
      { text: "🔎 Investigar", callback_data: "dossier" },
      { text: "✖️ Descartar", callback_data: "dismiss" },
    ]],
  };
  try {
    await sendTelegram(tgText, artist ? undefined : tgButtons);
  } catch (err) {
    console.warn("Aviso Telegram no enviado:", err);
  }

  // Recogemos el id del registro de Airtable (null si no se pudo crear). No se
  // expone al cliente: queda disponible en el servidor para usos posteriores.
  const leadId = await leadRecord;
  if (leadId) console.log(`Lead registrado en Airtable: ${leadId}`);
  const notionFinal = notionUrl ?? (await notionRecord);
  if (notionFinal) console.log(`Lead registrado en Notion: ${notionFinal}`);

  return json(200, { ok: true });
};
