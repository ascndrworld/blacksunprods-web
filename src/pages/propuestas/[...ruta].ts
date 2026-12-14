import type { APIRoute } from "astro";

// Propuestas privadas para clientes. Ni el contenido ni los enlaces están en este repositorio:
// la variable de entorno PROPUESTAS (solo en Vercel) dice qué enlaces existen y de dónde sale
// cada uno, con el formato «enlace=https://origen,otro-enlace=https://otro-origen».
// Cualquier otro enlace da 404. No van al sitemap y piden a los buscadores que no las indexen.
export const prerender = false;

function origenes(): Map<string, string> {
  const crudo = process.env.PROPUESTAS ?? import.meta.env.PROPUESTAS ?? "";
  const mapa = new Map<string, string>();
  for (const par of crudo.split(",")) {
    const [enlace, origen] = par.split("=").map((s: string) => s.trim());
    if (enlace && origen) mapa.set(enlace, origen.replace(/\/$/, ""));
  }
  return mapa;
}

const noEncontrado = () =>
  new Response("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow" } });

export const GET: APIRoute = async ({ params }) => {
  const partes = (params.ruta ?? "").split("/").filter(Boolean);
  const enlace = partes.shift();
  const origen = enlace ? origenes().get(enlace) : undefined;
  if (!origen || partes.some((p) => p === ".." || p.startsWith("."))) return noEncontrado();

  const resto = partes.map(encodeURIComponent).join("/");
  const r = await fetch(`${origen}/${resto}`);
  if (!r.ok) return noEncontrado();

  const tipo = r.headers.get("content-type") ?? "application/octet-stream";
  return new Response(r.body, {
    headers: {
      "Content-Type": tipo,
      "Cache-Control": tipo.startsWith("text/html") ? "private, no-store" : "public, max-age=3600",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
};
