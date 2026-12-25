export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  // Le corps peut arriver en texte ou avec les infos rangées dans
  // "booking" / "data" selon l'écran qui appelle : on remet tout à plat.
  let body = req.body || {};
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  const source = body.booking || body.data || body;
  const texte = (v) => (v === undefined || v === null ? "" : String(v).trim());

  const prenom = texte(source.prenom);
  const nom = texte(source.nom);
  const email = texte(source.email);
  const telephone = texte(source.telephone);
  const adresse = texte(source.adresse);
  const service = texte(source.service);
  const option = texte(source.option);
  const date = texte(source.date);
  const creneau = texte(source.creneau);
  const total = texte(source.total);
  const acompte = texte(source.acompte);
  const deplacement = texte(source.deplacement);
  const smsOnly = Boolean(source.smsOnly || body.smsOnly);

  // Appel vide ou incomplet : on n'envoie rien plutôt qu'un e-mail
  // rempli de "undefined" (arrivé le 23/12/2026 à 22 h 06).
  if (!prenom && !nom && !telephone && !email && !service) {
    return res.status(400).json({ error: "Demande vide : aucune information client reçue." });
  }

  const SENDER_EMAIL = process.env.SENDER_EMAIL || "cleannet06600@gmail.com";
  const SENDER_NAME = "CleanNet Multi-Service 06";
  const OWNER_EMAIL = process.env.OWNER_EMAIL || SENDER_EMAIL;
  const avecAcompte = acompte && acompte !== "0" && acompte !== "0,00 €";
  const nomComplet = `${prenom} ${nom}`.trim() || "Client";
  const emailValide = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const echapper = (v) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const sendEmail = async (to, toName, subject, html) => {
    if (!process.env.BREVO_API_KEY) return;
    const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": process.env.BREVO_API_KEY },
      body: JSON.stringify({ sender: { name: SENDER_NAME, email: SENDER_EMAIL }, to: [{ email: to, name: toName }], subject, htmlContent: html }),
    });
    if (!resp.ok) console.error("Brevo email error:", resp.status, await resp.text().catch(() => ""));
  };

  const ownerHtml = `<div style="font-family:Inter,sans-serif;padding:20px;"><h2>${avecAcompte ? "🔔 Nouvelle réservation" : "📋 Nouvelle demande"}</h2><p><strong>${echapper(nomComplet)}</strong><br>📞 ${echapper(telephone)}<br>📧 ${echapper(email)}<br>📍 ${echapper(adresse)}</p><p>🧹 ${echapper(service)}${option ? " — " + echapper(option) : ""}<br>📅 ${echapper(date)} · ${echapper(creneau)}<br>🚗 ${echapper(deplacement || "Déplacement non précisé")}<br>💶 Total : ${echapper(total)}</p></div>`;
  const clientHtml = `<div style="font-family:Inter,sans-serif;padding:20px;"><h2>${avecAcompte ? "✅ Réservation confirmée !" : "📬 Demande bien reçue !"}</h2><p>Bonjour <strong>${echapper(prenom || nomComplet)}</strong>,</p><p>🧹 ${echapper(service)}${option ? " — " + echapper(option) : ""}<br>📅 ${echapper(date)} · ${echapper(creneau)}<br>📍 ${echapper(adresse)}${deplacement ? "<br>🚗 " + echapper(deplacement) : ""}<br>💶 Total : ${echapper(total)}</p><p>CleanNet Multi-Service 06</p></div>`;

  try {
    if (!smsOnly) {
      await sendEmail(OWNER_EMAIL, SENDER_NAME, `${avecAcompte ? "🔔" : "📋"} ${avecAcompte ? "Nouvelle réservation" : "Nouvelle demande"} — ${nomComplet}${date ? " — " + date : ""}`, ownerHtml);
      if (emailValide) {
        await sendEmail(email, nomComplet, `${avecAcompte ? "✅ Réservation confirmée" : "📬 Demande reçue"} — CleanNet${date ? " — " + date : ""}`, clientHtml);
      }
    }
    if (telephone) {
      let tel = telephone.replace(/\s/g, "").replace(/\./g, "");
      if (tel.startsWith("0")) tel = "+33" + tel.slice(1);
      if (!tel.startsWith("+")) tel = "+33" + tel;
      const debutCreneau = creneau.split(" → ")[0] || creneau;
      const smsText = avecAcompte
        ? `✅ CleanNet06\nRésa confirmée !\n🧹 ${service}\n📅 ${date} à ${debutCreneau}\n📍 ${adresse}\nMerci !`
        : `📬 CleanNet06\nDemande reçue !\n🧹 ${service}\n📅 ${date} à ${debutCreneau}\nConfirmation sous 24h.`;
      try {
        const smsRes = await fetch("https://api.brevo.com/v3/transactionalSMS/sms", {
          method: "POST",
          headers: { "Content-Type": "application/json", "api-key": process.env.BREVO_API_KEY },
          body: JSON.stringify({ sender: "CleanNet", recipient: tel, content: smsText, type: "transactional" }),
        });
        console.log("SMS result:", JSON.stringify(await smsRes.json().catch(() => ({}))));
      } catch (e) { console.error("SMS error:", e.message); }
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
}
