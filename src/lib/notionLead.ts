import { clientTypeLabel, prioridad, PRIORIDAD_TXT, type Lead } from "./dossier";

// Alta de cada lead del formulario en Notion → «🤝 Clientes y oportunidades»
// (el centro de mando de Frank). Entra con Fase «Por contactar» y
// «Próximo contacto» = hoy, así aparece en la vista «Toca escribir» y en el
// resumen de los lunes hasta que alguien lo mueva.
//
// Necesita en Vercel:
//   NOTION_TOKEN           secreto de una integración interna de Notion
//                          (con acceso a la página «Black Sun Prods · Centro de mando»)
//   NOTION_CLIENTES_DS     opcional: id del data source; por defecto el de Clientes
//   NOTION_ARTISTAS_DS     opcional: id de «🎤 Artistas y propuestas»; por defecto el de abajo
//
// Las propuestas de artista que buscan FECHAS (o no dicen qué buscan) van a
// «🎤 Artistas y propuestas» con Estado «Nuevo», para tirar de ellas al montar
// carteles. Si el artista quiere que le produzcamos su evento o solo alquilar
// sonido e iluminación, es un cliente y sigue entrando en Clientes.

const env = (k: string): string | undefined =>
  (import.meta.env as any)[k] ?? (globalThis as any).process?.env?.[k];

const DEFAULT_DS = "41d7010e-f02b-81bd-af26-000b0d0e3e7f";
const DEFAULT_ARTISTAS_DS = "4377010e-f02b-8131-ba2a-000b18767f45";

// «¿Quién eres?» del formulario → opción de «Tipo» en Notion.
const TIPO: Record<string, string> = {
  ayuntamiento: "Ayuntamiento",
  sala: "Sala / discoteca",
  promotor: "Promotor",
  marca: "Empresa",
  privado: "Boda / privado",
  artista: "Artista",
};

const ZONAS = ["Los Villares", "Jaén", "Granada", "Córdoba", "Málaga", "Sevilla", "Almería", "Cádiz", "Huelva"];
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Solo pone «Zona» si el municipio escrito nombra una de las opciones; si no,
// el municipio queda igual en el texto de la ficha.
function zona(location: string): string | null {
  const l = fold(location);
  return ZONAS.find((z) => l.includes(fold(z))) ?? null;
}

const text = (s: string) => [{ type: "text", text: { content: s.slice(0, 1900) } }];
const para = (s: string) => ({ object: "block", type: "paragraph", paragraph: { rich_text: text(s) } });

function hoyMadrid(dias = 0): string {
  // AAAA-MM-DD en hora de España (en Vercel el reloj va en UTC).
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date(Date.now() + dias * 86400000));
}


// ---------- 🎤 Artistas y propuestas ----------

// «Qué sois» del formulario /artistas → «Tipo» de la base de artistas.
const TIPO_ARTISTA: Record<string, string> = {
  "Grupo o banda": "Banda",
  Orquesta: "Banda",
  DJ: "DJ",
  "Animación o espectáculo": "Espectáculo",
};

// Palabras del texto libre «Estilo o repertorio» → opciones de «Estilo».
// Solo se usan opciones que ya existen en la base (no se crean nuevas).
const ESTILOS: [RegExp, string][] = [
  [/remember|\b(80|90|2000)s?\b|ochenta|noventa|revival/, "Remember"],
  [/urban|trap|drill|rap|hip ?hop|dancehall/, "Urbano"],
  [/reggaet|regueton|perreo/, "Reggaetón"],
  [/\bpop\b/, "Pop"],
  [/rock|metal|punk/, "Rock"],
  [/indie/, "Indie"],
  [/latin|salsa|bachata|cumbia|merengue/, "Latino"],
  [/flamenc|rumba|copla/, "Flamenco"],
  [/techno|tekno|hardstyle|industrial|trance/, "Techno"],
  [/house|afro/, "House"],
  [/open ?format|comercial|versatil/, "Open format"],
  [/clasic|lirica|opera|camara|jazz/, "Clásica"],
];

const JAEN = ["jaen", "los villares", "martos", "linares", "ubeda", "baeza", "andujar", "alcala la real", "torredonjimeno", "mancha real", "bailen", "la carolina", "mengibar", "fuensanta", "torredelcampo", "jodar", "cazorla"];
const ANDALUCIA = ["almeria", "cadiz", "cordoba", "granada", "huelva", "malaga", "sevilla", "andalucia", "marbella", "jerez", "algeciras", "motril", "tarifa", "el cuervo", "lebrija", "almonte"];

function zonaArtista(location: string): string | null {
  const l = fold(location);
  if (!l.trim()) return null;
  if (JAEN.some((z) => l.includes(z))) return "Jaén";
  if (ANDALUCIA.some((z) => l.includes(z))) return "Andalucía";
  return null; // no se adivina «Fuera de Andalucía»: lo pone Frank si hace falta
}

/** ¿La propuesta va a la base de artistas (busca fechas) o es un cliente? */
export const esPropuestaDeFechas = (lead: Lead) =>
  lead.clientType === "artista" && (!lead.goal || /fechas/i.test(lead.goal));

async function postNotion(token: string, body: unknown, que: string): Promise<string | null> {
  try {
    const res = await fetch("https://api.notion.com/v1/pages", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Notion-Version": "2025-09-03",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.warn(`${que} no registrado en Notion — ${res.status}: ${detail}`);
      return null;
    }
    const data: any = await res.json();
    return data?.url ?? data?.id ?? null;
  } catch (err) {
    console.warn(`${que} no registrado en Notion:`, err);
    return null;
  }
}

async function createNotionArtist(lead: Lead, token: string): Promise<string | null> {
  const ds = env("NOTION_ARTISTAS_DS") || DEFAULT_ARTISTAS_DS;
  const estiloTxt = fold(`${lead.style || ""} ${lead.consulta || ""}`);
  const estilos = [...new Set(ESTILOS.filter(([re]) => re.test(estiloTxt)).map(([, n]) => n))];
  let tipo = TIPO_ARTISTA[lead.eventType] ?? null;
  if (/tribut/.test(estiloTxt)) tipo = "Tributo";

  const notas = [
    `Contacto: ${lead.name}`,
    lead.style && `Estilo escrito: ${lead.style}`,
    `Qué buscan: ${lead.goal || "no indicado"}`,
    lead.fee && `Caché neto: ${lead.fee}${lead.travel ? ` · desplazamiento: ${lead.travel}` : ""}`,
    lead.sound && `Sonido propio: ${lead.sound}`,
    lead.video && `Vídeo en directo: ${lead.video}`,
    lead.terms && `Condiciones de contratación aceptadas en la web (mayor de 18)`,
    `Mensaje: ${lead.consulta || "sin mensaje"}`,
  ].filter(Boolean).join("\n");

  const properties: Record<string, unknown> = {
    Artista: { title: text(lead.artistName || lead.name) },
    Estado: { status: { name: "Nuevo" } },
    Email: { email: lead.email },
    Origen: { select: { name: "Formulario web" } },
    Notas: { rich_text: text(notas) },
  };
  if (lead.phone) properties["Teléfono"] = { phone_number: lead.phone };
  if (tipo) properties.Tipo = { select: { name: tipo } };
  if (estilos.length) properties.Estilo = { multi_select: estilos.map((name) => ({ name })) };
  if (lead.location) properties.Procedencia = { rich_text: text(lead.location) };
  const z = zonaArtista(lead.location);
  if (z) properties.Zona = { select: { name: z } };
  if (lead.eventType) properties.Formato = { rich_text: text(lead.eventType) };
  if (lead.links || lead.video) properties.Enlaces = { rich_text: text([lead.video, lead.links].filter(Boolean).join(" · ")) };
  // «Caché €» es numérico: solo se rellena si el artista escribió una cifra clara.
  const cifra = Number(String(lead.fee || "").replace(/[^\d]/g, ""));
  if (cifra > 0 && cifra < 100000) properties["Caché €"] = { number: cifra };
  if (lead.fee) properties["Caché (notas)"] = { rich_text: text(`${lead.fee}${lead.travel ? ` · ${lead.travel}` : ""}`) };

  const children = [
    para(`Entró por el formulario web el ${new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" })}.`),
    ...notas.split("\n").map(para),
    para(`Responder: ${lead.email}${lead.phone ? ` · ${lead.phone}` : ""}`),
  ];

  return postNotion(token, {
    parent: { type: "data_source_id", data_source_id: ds },
    icon: { type: "emoji", emoji: tipo === "DJ" ? "🎧" : "🎤" },
    properties,
    children,
  }, "Artista");
}

/** Nunca lanza: si falla, avisa por consola y devuelve null (el email ya salió). */
export async function createNotionLead(lead: Lead): Promise<string | null> {
  const token = env("NOTION_TOKEN");
  const ds = env("NOTION_CLIENTES_DS") || DEFAULT_DS;
  if (!token) {
    console.warn("Notion sin configurar (falta NOTION_TOKEN).");
    return null;
  }
  if (esPropuestaDeFechas(lead)) return createNotionArtist(lead, token);

  const artist = lead.clientType === "artista";
  const nd = "—";
  const resumen = artist
    ? [
        `Propuesta de artista por la web`,
        lead.artistName && `Nombre artístico: ${lead.artistName}`,
        `Qué son: ${lead.eventType || nd}`,
        `Qué buscan: ${lead.goal || nd}`,
        `Estilo: ${lead.style || nd}`,
        `Desde dónde: ${lead.location || nd}`,
        lead.links && `Enlaces: ${lead.links}`,
      ]
    : [
        `Contacto por la web · ${clientTypeLabel(lead.clientType) || "sin tipo"}`,
        `Evento: ${lead.eventType || nd}`,
        `Municipio o recinto: ${lead.location || nd}`,
        `Fecha aproximada: ${lead.date || nd}`,
        `Aforo: ${lead.capacity || nd}`,
        `Presupuesto: ${lead.budget || nd}`,
      ];
  const prio = prioridad(lead);
  if (!artist) resumen.unshift(PRIORIDAD_TXT[prio]);
  const queHablamos = [...resumen.filter(Boolean), "", `Mensaje: ${lead.consulta || "sin mensaje"}`].join("\n");

  const properties: Record<string, unknown> = {
    Nombre: { title: text(artist && lead.artistName ? `${lead.artistName} (${lead.name})` : lead.name) },
    Email: { email: lead.email },
    Contacto: { rich_text: text(lead.name) },
    Fase: { status: { name: "Por contactar" } },
    // Los de poco encaje no ocupan la lista de hoy: vuelven a salir en una semana.
    "Próximo contacto": { date: { start: hoyMadrid(prio === "C" ? 7 : 0) } },
    Origen: { select: { name: "Formulario web" } },
    "Qué hablamos": { rich_text: text(queHablamos) },
  };
  if (lead.phone) properties["Teléfono"] = { phone_number: lead.phone };
  const tipo = TIPO[lead.clientType];
  if (tipo) properties.Tipo = { select: { name: tipo } };
  const z = zona(lead.location);
  if (z) properties.Zona = { select: { name: z } };

  const children = [
    para(`Entró por el formulario web el ${new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" })}.`),
    ...queHablamos.split("\n\n").map(para),
    para(`Responder: ${lead.email}${lead.phone ? ` · ${lead.phone}` : ""}`),
  ];

  return postNotion(token, {
    parent: { type: "data_source_id", data_source_id: ds },
    icon: { type: "emoji", emoji: artist ? "🎤" : "📩" },
    properties,
    children,
  }, "Lead");
}
