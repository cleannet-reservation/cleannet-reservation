// Lien personnalisé de paiement d'acompte.
//
// Le lien contient l'identifiant de la demande et un jeton signé côté
// serveur. Le jeton évite qu'on puisse deviner l'identifiant d'une autre
// demande pour voir son récapitulatif. Aucune nouvelle variable Vercel :
// on réutilise une clé déjà présente côté serveur, en priorité Stripe.

import crypto from "crypto";

export const SITE_RESERVATION = "https://cleannet-reservation.vercel.app";

const texte = (v) => (v === undefined || v === null ? "" : String(v).trim());

export function secretLienAcompte(env = process.env) {
  return texte(env.STRIPE_SECRET_KEY) || texte(env.SUPABASE_ANON_KEY);
}

export function genererJetonAcompte(id, secret = secretLienAcompte()) {
  if (!texte(id) || !texte(secret)) return "";
  return crypto
    .createHmac("sha256", texte(secret))
    .update(`cleannet-acompte:${texte(id)}`)
    .digest("hex")
    .slice(0, 32);
}

export function jetonAcompteValide(id, jeton, secret = secretLienAcompte()) {
  const attendu = genererJetonAcompte(id, secret);
  const recu = texte(jeton);
  if (!attendu || !recu || attendu.length !== recu.length) return false;
  return crypto.timingSafeEqual(Buffer.from(attendu), Buffer.from(recu));
}

export function lienAcompte(id, secret = secretLienAcompte(), site = SITE_RESERVATION) {
  const jeton = genererJetonAcompte(id, secret);
  return `${site}/payer-acompte?id=${encodeURIComponent(texte(id))}` +
    (jeton ? `&token=${encodeURIComponent(jeton)}` : "");
}
