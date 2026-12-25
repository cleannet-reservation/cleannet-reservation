// Page et paiement direct de l'acompte d'une demande déjà enregistrée.
//
// Sécurité : le navigateur n'envoie que l'identifiant de la demande et
// son jeton signé. Le total, le pourcentage d'acompte et le montant Stripe
// sont toujours relus et recalculés ici, côté serveur, depuis Supabase.
// Après paiement, la demande existante passe en "confirme" : on ne crée
// pas une deuxième réservation.

import Stripe from "stripe";
import {
  SITE_RESERVATION,
  jetonAcompteValide,
  secretLienAcompte,
} from "./_lien-acompte.js";

const TELEPHONE = "06 12 92 20 48";
const DEPART = { lat: 43.5814, lon: 7.09761 }; // 357 bd Pierre Delmas, Antibes
const COMMUNES_GRATUITES = ["antibes", "juan les pins", "golfe juan", "vallauris", "biot"];
const CODES_POSTAUX_GRATUITS = ["06600", "06160", "06220", "06410"];

const texte = (v) => (v === undefined || v === null ? "" : String(v).trim());
export const montant = (v) =>
  parseFloat(texte(v).replace(/\s/g, "").replace(",", ".")) || 0;
const arrondiCentimes = (euros) => Math.round((Number(euros) || 0) * 100);
const depuisCentimes = (centimes) => Math.round(Number(centimes) || 0) / 100;
export const formaterEuros = (euros) =>
  `${(Number(euros) || 0).toFixed(2).replace(".", ",")} €`;
const emailValide = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texte(v));

export function dateAujourdhuiParis(maintenant = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(maintenant);
}

export function pourcentageAcompte(config) {
  const valeur = Number(config?.company?.acomptePercent);
  return Number.isFinite(valeur) && valeur > 0 && valeur <= 100 ? valeur : 30;
}

export function calculerAcompteCentimes(total, pourcentage) {
  return Math.round(montant(total) * Number(pourcentage || 0));
}

// État public de la demande : décide si le bouton de paiement s'affiche.
export function evaluerDemande(rv, pourcentage, aujourdhui = dateAujourdhuiParis()) {
  const total = montant(rv?.total);
  const acompteCentimes = calculerAcompteCentimes(total, pourcentage);
  const statut = texte(rv?.statut);
  const base = {
    total,
    acompteCentimes,
    acompte: depuisCentimes(acompteCentimes),
    solde: Math.max(0, total - depuisCentimes(acompteCentimes)),
    acomptePercent: pourcentage,
  };

  if (statut === "confirme" || montant(rv?.acompte) > 0) {
    return {
      ...base,
      etat: "deja_payee",
      payable: false,
      acompte: montant(rv?.acompte) || base.acompte,
      message: "Votre acompte a déjà été réglé et votre créneau est confirmé. Vous n'avez rien d'autre à payer pour le moment.",
    };
  }
  if (statut === "annule") {
    return {
      ...base,
      etat: "annulee",
      payable: false,
      message: `Cette demande a été annulée. Pour reprendre rendez-vous, appelez-nous au ${TELEPHONE}.`,
    };
  }
  if (statut === "termine" || statut === "en_cours") {
    return {
      ...base,
      etat: "non_payable",
      payable: false,
      message: `Cette demande n'est plus en attente d'acompte. Pour toute question, appelez-nous au ${TELEPHONE}.`,
    };
  }
  if (!texte(rv?.date) || texte(rv.date) < aujourdhui) {
    return {
      ...base,
      etat: "passee",
      payable: false,
      message: `La date de cette demande est passée. Pour reprendre rendez-vous, appelez-nous au ${TELEPHONE}.`,
    };
  }
  if (statut !== "attente" || total <= 0 || acompteCentimes <= 0) {
    return {
      ...base,
      etat: "non_payable",
      payable: false,
      message: `Cette demande ne peut pas être payée en ligne. Appelez-nous au ${TELEPHONE}, nous trouverons une solution.`,
    };
  }
  return { ...base, etat: "en_attente", payable: true, message: "" };
}

const normaliser = (v) =>
  texte(v)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-']/g, " ")
    .replace(/\s+/g, " ")
    .trim();

function distanceKm(lat, lon) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat - DEPART.lat);
  const dLon = rad(lon - DEPART.lon);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(DEPART.lat)) * Math.cos(rad(lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

// Même règle que src/deplacement.js, uniquement pour afficher le libellé.
// Le total enregistré inclut déjà ces frais : on ne les ajoute jamais ici.
export async function calculerDeplacementServeur(adresse, fetchFn = fetch) {
  const inconnu = {
    statut: "inconnu",
    frais: 0,
    km: null,
    commune: "",
    libelle: "Frais de déplacement à confirmer (inclus dans le total si déjà calculés)",
  };
  const q = texte(adresse);
  if (q.length < 5) return inconnu;
  try {
    const cp = (q.match(/\b\d{5}\b/) || [])[0];
    const url =
      "https://api-adresse.data.gouv.fr/search/?limit=1&autocomplete=0" +
      `&lat=${DEPART.lat}&lon=${DEPART.lon}` +
      (cp ? `&postcode=${cp}` : "") +
      `&q=${encodeURIComponent(q)}`;
    const res = await fetchFn(url);
    if (!res?.ok) return inconnu;
    const data = await res.json();
    const feature = Array.isArray(data?.features) ? data.features[0] : null;
    const coords = feature?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return inconnu;
    const [lon, lat] = coords;
    const props = feature.properties || {};
    if (typeof props.score === "number" && props.score < 0.4) return inconnu;
    const commune = texte(props.city);
    const codePostal = texte(props.postcode);
    const km = Math.max(1, Math.ceil(distanceKm(lat, lon)));
    if (
      CODES_POSTAUX_GRATUITS.includes(codePostal) ||
      COMMUNES_GRATUITES.includes(normaliser(commune))
    ) {
      return { statut: "gratuit", frais: 0, km, commune, libelle: "Déplacement offert" };
    }
    return {
      statut: "payant",
      frais: km,
      km,
      commune,
      libelle: `Frais de déplacement : ${km} € (${km} km depuis Antibes), inclus dans le total`,
    };
  } catch (_) {
    return inconnu;
  }
}

function lireCorps(req) {
  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  return body && typeof body === "object" ? body : {};
}

function parametres(req) {
  if (req.query && typeof req.query === "object") return req.query;
  try {
    return Object.fromEntries(new URL(req.url || "", SITE_RESERVATION).searchParams);
  } catch (_) {
    return {};
  }
}

function origine(req) {
  const valeur = texte(req.headers?.origin);
  return valeur.startsWith("https://") ? valeur : SITE_RESERVATION;
}

export function creerHandlerPayerAcompte(deps = {}) {
  const fetchFn = deps.fetchFn || fetch;
  const stripeFactory =
    deps.stripeFactory || ((cle) => new Stripe(cle));
  const maintenant = deps.maintenant || (() => new Date());

  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store, no-cache");
    const supabaseUrl = texte(process.env.SUPABASE_URL).replace(/\/rest\/v1\/?$/, "");
    const supabaseKey = texte(process.env.SUPABASE_ANON_KEY);
    if (!supabaseUrl || !supabaseKey) {
      return res.status(500).json({ error: "Le service de réservation n'est pas configuré." });
    }
    const headers = {
      "Content-Type": "application/json",
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    };

    const lireDemande = async (id) => {
      const r = await fetchFn(
        `${supabaseUrl}/rest/v1/reservations?id=eq.${encodeURIComponent(id)}&select=*&limit=1`,
        { headers }
      );
      if (!r?.ok) throw new Error("Lecture de la demande impossible");
      const data = await r.json();
      return Array.isArray(data) ? data[0] || null : null;
    };

    const lirePourcentage = async () => {
      try {
        const r = await fetchFn(
          `${supabaseUrl}/rest/v1/config?id=eq.main&select=data&limit=1`,
          { headers }
        );
        if (!r?.ok) return 30;
        const data = await r.json();
        return pourcentageAcompte(Array.isArray(data) ? data[0]?.data : null);
      } catch (_) {
        return 30;
      }
    };

    const preparer = async (id) => {
      const [rv, pourcentage] = await Promise.all([lireDemande(id), lirePourcentage()]);
      if (!rv) return null;
      const evaluation = evaluerDemande(rv, pourcentage, dateAujourdhuiParis(maintenant()));
      const deplacement = await calculerDeplacementServeur(rv.adresse, fetchFn);
      return { rv, pourcentage, evaluation, deplacement };
    };

    const recapitulatif = ({ rv, evaluation, deplacement }) => ({
      id: rv.id,
      prenom: texte(rv.prenom),
      service: texte(rv.service),
      option: texte(rv.option),
      date: texte(rv.date),
      creneau: texte(rv.creneau),
      adresse: texte(rv.adresse),
      total: evaluation.total,
      acompte: evaluation.acompte,
      acomptePercent: evaluation.acomptePercent,
      solde: evaluation.solde,
      deplacement,
      etat: evaluation.etat,
      payable: evaluation.payable,
      message: evaluation.message,
    });

    const introuvable = () =>
      res.status(404).json({
        etat: "introuvable",
        payable: false,
        message: `Nous ne retrouvons pas cette demande. Vérifiez le lien reçu, ou appelez-nous au ${TELEPHONE}.`,
      });

    try {
      if (req.method === "GET") {
        const { id, token } = parametres(req);
        if (!texte(id) || !jetonAcompteValide(id, token, secretLienAcompte())) {
          return introuvable();
        }
        const prepare = await preparer(texte(id));
        if (!prepare) return introuvable();
        return res.status(200).json(recapitulatif(prepare));
      }

      if (req.method !== "POST") {
        return res.status(405).json({ error: "Méthode non autorisée." });
      }

      const body = lireCorps(req);
      const id = texte(body.id || body.reservationId || body.reservation_id);
      const token = texte(body.token);
      const sessionId = texte(body.session_id || body.sessionId);
      if (!id || !jetonAcompteValide(id, token, secretLienAcompte())) {
        return introuvable();
      }

      const prepare = await preparer(id);
      if (!prepare) return introuvable();
      const { rv, evaluation, deplacement } = prepare;
      const stripeKey = texte(process.env.STRIPE_SECRET_KEY);
      if (!stripeKey) {
        return res.status(500).json({ error: "Le paiement en ligne n'est pas configuré." });
      }
      const stripe = stripeFactory(stripeKey);
      const base = origine(req);

      // ── Création de la session Stripe ────────────────────────────────
      if (!sessionId) {
        if (!evaluation.payable) {
          return res.status(409).json(recapitulatif(prepare));
        }
        const debutCreneau = texte(rv.creneau).split(" → ")[0] || texte(rv.creneau);
        const session = await stripe.checkout.sessions.create({
          payment_method_types: ["card"],
          mode: "payment",
          locale: "fr",
          customer_email: emailValide(rv.email) ? texte(rv.email) : undefined,
          line_items: [{
            price_data: {
              currency: "eur",
              unit_amount: evaluation.acompteCentimes,
              product_data: {
                name: `Acompte ${evaluation.acomptePercent}% — ${texte(rv.service)} — ${texte(rv.date)} ${debutCreneau}`.trim(),
              },
            },
            quantity: 1,
          }],
          metadata: {
            reservation_id: String(rv.id),
            source: "relance_acompte",
            prenom: texte(rv.prenom),
            nom: texte(rv.nom),
            telephone: texte(rv.telephone),
            adresse: texte(rv.adresse),
            service: texte(rv.service),
            option: texte(rv.option),
            date: texte(rv.date),
            creneau: texte(rv.creneau),
            total_estime: evaluation.total.toFixed(2),
            acompte: evaluation.acompte.toFixed(2),
            frais_deplacement: String(deplacement.frais || 0),
            distance_km: deplacement.km ? String(deplacement.km) : "",
            commune: deplacement.commune || "",
          },
          success_url:
            `${base}/success?reservation_id=${encodeURIComponent(id)}` +
            `&token=${encodeURIComponent(token)}&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url:
            `${base}/payer-acompte?id=${encodeURIComponent(id)}` +
            `&token=${encodeURIComponent(token)}`,
        });
        return res.status(200).json({ url: session.url, ...recapitulatif(prepare) });
      }

      // ── Retour de Stripe : vérification puis confirmation ───────────
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const paye =
        session?.payment_status === "paid" &&
        texte(session?.metadata?.reservation_id) === id &&
        Number(session?.amount_total) === evaluation.acompteCentimes &&
        texte(session?.currency).toLowerCase() === "eur";
      if (!paye) {
        return res.status(409).json({
          etat: "paiement_non_confirme",
          payable: evaluation.payable,
          message: `Nous n'avons pas pu confirmer ce paiement. Si le montant a été débité, appelez-nous au ${TELEPHONE}.`,
        });
      }

      const marqueurPaiement = `[Acompte relance payé — session ${sessionId}]`;
      const marqueurConfirmation = `[Confirmation acompte relance envoyée — session ${sessionId}]`;
      let note = texte(rv.note);
      const statut = texte(rv.statut);

      if (statut === "annule" || statut === "termine") {
        return res.status(409).json({
          etat: "a_verifier",
          payable: false,
          message: `Votre paiement est reçu, mais cette demande demande une vérification. Appelez-nous au ${TELEPHONE}.`,
        });
      }

      const dejaConfirmee = statut === "confirme" || montant(rv.acompte) > 0;
      if (dejaConfirmee && !note.includes(marqueurPaiement)) {
        // Payée par le parcours normal : sa confirmation est déjà partie.
        return res.status(200).json({
          success: true,
          dejaConfirme: true,
          confirmationEnvoyee: true,
          booking: {
            prenom: texte(rv.prenom),
            acompte: formaterEuros(montant(rv.acompte) || evaluation.acompte),
            deplacement: deplacement.libelle,
          },
        });
      }

      if (!dejaConfirmee) {
        note = `${note}${note ? " | " : ""}${marqueurPaiement}`;
        const p = await fetchFn(
          `${supabaseUrl}/rest/v1/reservations?id=eq.${encodeURIComponent(id)}`,
          {
            method: "PATCH",
            headers: { ...headers, Prefer: "return=representation" },
            body: JSON.stringify({
              statut: "confirme",
              acompte: evaluation.acompte.toFixed(2),
              note,
            }),
          }
        );
        if (!p?.ok) throw new Error("Confirmation de la demande impossible");
      }

      let confirmationEnvoyee = note.includes(marqueurConfirmation);
      if (!confirmationEnvoyee) {
        try {
          const c = await fetchFn(`${base}/api/send-confirmation`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prenom: texte(rv.prenom),
              nom: texte(rv.nom),
              email: texte(rv.email),
              telephone: texte(rv.telephone),
              adresse: texte(rv.adresse),
              service: texte(rv.service),
              option: texte(rv.option),
              date: texte(rv.date),
              creneau: texte(rv.creneau),
              total: formaterEuros(evaluation.total),
              acompte: formaterEuros(evaluation.acompte),
              deplacement: deplacement.libelle,
            }),
          });
          confirmationEnvoyee = Boolean(c?.ok);
        } catch (_) {
          confirmationEnvoyee = false;
        }
        if (confirmationEnvoyee) {
          const noteConfirmee = `${note} | ${marqueurConfirmation}`;
          await fetchFn(
            `${supabaseUrl}/rest/v1/reservations?id=eq.${encodeURIComponent(id)}`,
            {
              method: "PATCH",
              headers: { ...headers, Prefer: "return=minimal" },
              body: JSON.stringify({ note: noteConfirmee }),
            }
          ).catch(() => {});
        }
      }

      return res.status(200).json({
        success: true,
        dejaConfirme: dejaConfirmee,
        confirmationEnvoyee,
        booking: {
          prenom: texte(rv.prenom),
          nom: texte(rv.nom),
          email: texte(rv.email),
          telephone: texte(rv.telephone),
          adresse: texte(rv.adresse),
          service: texte(rv.service),
          option: texte(rv.option),
          date: texte(rv.date),
          creneau: texte(rv.creneau),
          total: formaterEuros(evaluation.total),
          acompte: formaterEuros(evaluation.acompte),
          deplacement: deplacement.libelle,
        },
      });
    } catch (error) {
      console.error("Payer acompte error:", error.message);
      return res.status(500).json({
        error: `Le paiement n'a pas pu être préparé. Réessayez, ou appelez-nous au ${TELEPHONE}.`,
      });
    }
  };
}

export default creerHandlerPayerAcompte();
