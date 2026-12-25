// Relance automatique des demandes sans acompte.
//
// Principe (sans modifier le schéma Supabase) :
// - Une demande "sans acompte" est enregistrée par le site avec
//   statut = "attente", acompte = "0", source = "site".
// - Un acompte payé crée une réservation statut = "confirme".
// - Ce cron (voir vercel.json) tourne UNE seule fois par jour, à
//   12 h UTC, soit 13 h en hiver et 14 h en été à Paris (limite du
//   plan Vercel Hobby : un passage par jour maximum par cron), jamais
//   la nuit. Il relance UNE seule fois les demandes en attente vieilles
//   d'au moins 3 heures (et de moins de 72 heures, pour ne pas
//   relancer de vieilles demandes), dont l'intervention est encore à
//   venir. En pratique, avec un passage quotidien, la relance part
//   entre 3 et environ 27 heures après la demande ; la borne de 72 h
//   évite qu'une demande soit manquée si un passage quotidien est
//   retardé ou manqué.
// - La relance envoyée est notée dans le champ "note" existant de la
//   réservation ("[Relance acompte envoyée le ...]"), visible dans
//   l'admin, ce qui empêche tout doublon sans nouveau champ en base.
// - Si le client a payé entre-temps (une autre réservation confirmée
//   avec le même e-mail ou téléphone et la même date), aucune relance.
// - Si Michael confirme ou annule la demande dans l'admin (statut
//   changé), aucune relance non plus.
// - Le lien envoyé rouvre directement cette demande, avec le bouton
//   "Payer l'acompte" : le client ne refait pas sa réservation.

import { lienAcompte } from "./_lien-acompte.js";

const DELAI_MIN_HEURES = 3;   // attendre au moins 3 h après la demande
const AGE_MAX_HEURES = 72;    // ne pas relancer une demande de plus de 72 h (passage quotidien)
const MARQUEUR = "[Relance acompte envoyée";
const TELEPHONE = "06 12 92 20 48";

const texte = (v) => (v === undefined || v === null ? "" : String(v).trim());
const echapper = (v) => texte(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const montant = (v) => parseFloat(texte(v).replace(/\s/g, "").replace(",", ".")) || 0;
const normaliserTel = (v) => texte(v).replace(/[\s.()-]/g, "").replace(/^\+33/, "0");
const emailValide = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(texte(v));

function formaterDateFr(dateStr) {
  const d = new Date(`${texte(dateStr)}T12:00:00`);
  if (isNaN(d)) return texte(dateStr);
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

// Sélection pure (testable) : quelles demandes relancer maintenant ?
export function selectionnerRelances(reservations, maintenant = new Date()) {
  const liste = Array.isArray(reservations) ? reservations : [];
  const aujourdhui = maintenant.toISOString().slice(0, 10);

  const dejaPaye = (rv) => liste.some((autre) =>
    autre.id !== rv.id &&
    texte(autre.date) === texte(rv.date) &&
    (texte(autre.statut) === "confirme" || montant(autre.acompte) > 0) &&
    ((emailValide(rv.email) && texte(autre.email).toLowerCase() === texte(rv.email).toLowerCase()) ||
     (normaliserTel(rv.telephone) && normaliserTel(autre.telephone) === normaliserTel(rv.telephone)))
  );

  return liste.filter((rv) => {
    if (texte(rv.statut) !== "attente") return false;          // confirmée, annulée, terminée…
    if (montant(rv.acompte) > 0) return false;                 // acompte déjà payé
    if (rv.source && texte(rv.source) !== "site") return false; // saisie manuelle admin : on ne relance pas
    if (texte(rv.note).includes(MARQUEUR)) return false;       // déjà relancée : pas de doublon
    if (!texte(rv.date) || texte(rv.date) < aujourdhui) return false; // intervention passée
    if (!emailValide(rv.email) && !normaliserTel(rv.telephone)) return false; // aucun moyen de contact
    const creeLe = new Date(rv.created_at || rv.createdAt || "");
    if (isNaN(creeLe)) return false;
    const ageHeures = (maintenant - creeLe) / 3600000;
    if (ageHeures < DELAI_MIN_HEURES || ageHeures > AGE_MAX_HEURES) return false;
    if (dejaPaye(rv)) return false;                            // payé entre-temps
    return true;
  });
}

export function texteRelanceSms(rv, secret) {
  const debutCreneau = texte(rv.creneau).split(" → ")[0] || texte(rv.creneau);
  const lien = lienAcompte(rv.id, secret);
  return `CleanNet\nBonjour ${texte(rv.prenom)},\nVotre demande pour ${texte(rv.service)} le ${formaterDateFr(rv.date)}${debutCreneau ? ` à ${debutCreneau}` : ""} est bien reçue, mais votre créneau n'est pas encore bloqué.\nPour le confirmer, réglez l'acompte de votre demande ici :\n${lien}\nVous n'avez pas à refaire votre demande.\nUne question ? Appelez-nous au ${TELEPHONE}.\nMerci et à très vite !`;
}

export function htmlRelanceEmail(rv, secret) {
  const lien = lienAcompte(rv.id, secret);
  const debutCreneau = texte(rv.creneau).split(" → ")[0] || texte(rv.creneau);
  return `
    <div style="font-family:Inter,system-ui,sans-serif;max-width:600px;margin:0 auto;background:#F7F8FC;padding:24px;">
      <div style="background:#0057FF;color:#fff;padding:20px 24px;border-radius:12px 12px 0 0;">
        <h1 style="margin:0;font-size:20px;">Votre créneau n'est pas encore bloqué</h1>
      </div>
      <div style="background:#fff;padding:24px;border-radius:0 0 12px 12px;">
        <p style="font-size:15px;color:#1A1F36;line-height:1.7;">Bonjour <strong>${echapper(rv.prenom)}</strong>,<br><br>
        Votre demande est bien reçue, mais votre créneau n'est pas encore bloqué tant que l'acompte n'est pas réglé :</p>
        <div style="background:#EEF3FF;border:1.5px solid #0057FF;border-radius:10px;padding:16px 20px;margin:16px 0;">
          <table style="width:100%;border-collapse:collapse;font-size:14px;">
            <tr><td style="padding:6px 0;color:#6B7280;width:120px;">Service</td><td style="font-weight:700;">${echapper(rv.service)}</td></tr>
            <tr><td style="padding:6px 0;color:#6B7280;">Date</td><td style="font-weight:700;">${echapper(formaterDateFr(rv.date))}</td></tr>
            ${debutCreneau ? `<tr><td style="padding:6px 0;color:#6B7280;">Créneau</td><td style="font-weight:700;">${echapper(debutCreneau)}</td></tr>` : ""}
            ${montant(rv.total) > 0 ? `<tr><td style="padding:6px 0;color:#6B7280;">Total estimé</td><td style="font-weight:700;">${echapper(rv.total)} €</td></tr>` : ""}
          </table>
        </div>
        <p style="font-size:15px;color:#1A1F36;line-height:1.7;">Pour confirmer votre rendez-vous, réglez l'acompte de votre demande en quelques clics. Vous n'avez pas à refaire votre demande :</p>
        <p style="text-align:center;margin:20px 0;"><a href="${lien}" style="background:#0057FF;color:#fff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:10px;display:inline-block;">Payer l'acompte et confirmer mon créneau</a></p>
        <p style="font-size:14px;color:#6B7280;line-height:1.7;">Une question, un changement de créneau ? Appelez-nous au <strong>${TELEPHONE}</strong>, nous trouverons une solution ensemble.</p>
        <p style="font-size:12px;color:#9CA3AF;text-align:center;">CleanNet Multi-Service 06 · Antibes et alentours</p>
      </div>
    </div>`;
}

export default async function handler(req, res) {
  const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/rest\/v1\/?$/, "");
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  const brevoKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.SENDER_EMAIL || "cleannet06600@gmail.com";

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: "Supabase not configured" });
  }
  if (!brevoKey) {
    return res.status(500).json({ error: "Brevo not configured" });
  }

  const headers = {
    "Content-Type": "application/json",
    "apikey": supabaseKey,
    "Authorization": `Bearer ${supabaseKey}`,
  };

  try {
    // On lit les réservations récentes (attente + confirmées pour
    // détecter un acompte payé entre-temps sur une autre ligne).
    const depuis = new Date(Date.now() - 4 * 24 * 3600000).toISOString();
    const r = await fetch(
      `${supabaseUrl}/rest/v1/reservations?created_at=gte.${encodeURIComponent(depuis)}&select=*&order=created_at.asc`,
      { headers }
    );
    const reservations = await r.json();
    if (!Array.isArray(reservations)) {
      return res.status(502).json({ error: "Réponse Supabase inattendue" });
    }

    const aRelancer = selectionnerRelances(reservations);
    let smsEnvoyes = 0;
    let emailsEnvoyes = 0;
    const erreurs = [];

    for (const rv of aRelancer) {
      let envoye = false;

      // SMS (même mécanisme Brevo que l'avis après intervention)
      if (normaliserTel(rv.telephone)) {
        let tel = texte(rv.telephone).replace(/[\s.]/g, "");
        if (tel.startsWith("0")) tel = "+33" + tel.slice(1);
        if (!tel.startsWith("+")) tel = "+33" + tel;
        try {
          const s = await fetch("https://api.brevo.com/v3/transactionalSMS/sms", {
            method: "POST",
            headers: { "Content-Type": "application/json", "api-key": brevoKey },
            body: JSON.stringify({ sender: "CleanNet", recipient: tel, content: texteRelanceSms(rv), type: "transactional" }),
          });
          if (s.ok) { smsEnvoyes++; envoye = true; }
          else erreurs.push(`SMS ${rv.id}: ${s.status}`);
        } catch (e) { erreurs.push(`SMS ${rv.id}: ${e.message}`); }
      }

      // E-mail (même mécanisme Brevo que les rappels)
      if (emailValide(rv.email)) {
        try {
          const e = await fetch("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers: { "Content-Type": "application/json", "api-key": brevoKey },
            body: JSON.stringify({
              sender: { name: "CleanNet Multi-Service 06", email: senderEmail },
              to: [{ email: texte(rv.email), name: `${texte(rv.prenom)} ${texte(rv.nom)}`.trim() }],
              subject: "Votre créneau CleanNet n'est pas encore bloqué",
              htmlContent: htmlRelanceEmail(rv),
            }),
          });
          if (e.ok) { emailsEnvoyes++; envoye = true; }
          else erreurs.push(`Email ${rv.id}: ${e.status}`);
        } catch (err) { erreurs.push(`Email ${rv.id}: ${err.message}`); }
      }

      // Marquer la relance dans la note existante, seulement si un
      // envoi a réussi : pas de doublon, et trace visible dans l'admin.
      if (envoye) {
        const maintenantParis = new Date();
        const jour = maintenantParis.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" });
        const heure = maintenantParis.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
        const quand = `${jour} à ${heure}`;
        const note = `${texte(rv.note)}${texte(rv.note) ? " | " : ""}${MARQUEUR} le ${quand}]`;
        const p = await fetch(`${supabaseUrl}/rest/v1/reservations?id=eq.${encodeURIComponent(rv.id)}`, {
          method: "PATCH",
          headers: { ...headers, "Prefer": "return=minimal" },
          body: JSON.stringify({ note }),
        });
        if (!p.ok) erreurs.push(`Note ${rv.id}: ${p.status}`);
      }
    }

    return res.status(200).json({
      success: true,
      demandesSansAcompteRelancees: aRelancer.length,
      smsEnvoyes,
      emailsEnvoyes,
      erreurs,
    });
  } catch (error) {
    console.error("Relance acompte error:", error.message);
    return res.status(500).json({ error: error.message });
  }
}
