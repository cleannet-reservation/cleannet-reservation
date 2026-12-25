import { useEffect, useState } from "react";

// Page ouverte depuis le lien personnalisé de relance :
// /payer-acompte?id=<demande>&token=<jeton>
// Le récapitulatif et le montant viennent du serveur ; cette page
// n'envoie jamais de montant, seulement l'identifiant et le jeton.

const TELEPHONE = "06 12 92 20 48";
const fmt = (n) => `${(Number(n) || 0).toFixed(2).replace(".", ",")} €`;

function formaterDate(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  if (isNaN(d)) return dateStr || "";
  return d.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Ligne({ label, valeur, fort }) {
  if (!valeur) return null;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "8px 0", borderBottom: "1px solid #EEF2F7", fontSize: 14 }}>
      <span style={{ color: "#6B7280" }}>{label}</span>
      <strong style={{ color: "#1A1F36", textAlign: "right", fontWeight: fort ? 800 : 700 }}>{valeur}</strong>
    </div>
  );
}

export default function PayerAcompte() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id") || "";
  const token = params.get("token") || "";
  const [demande, setDemande] = useState(null);
  const [chargement, setChargement] = useState(true);
  const [paiement, setPaiement] = useState(false);
  const [erreur, setErreur] = useState("");

  useEffect(() => {
    let annule = false;
    fetch(`/api/payer-acompte?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`, {
      cache: "no-store",
    })
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (annule) return;
        setDemande(data);
        if (!r.ok && !data.message) {
          setErreur("Nous ne retrouvons pas cette demande.");
        }
      })
      .catch(() => {
        if (!annule) setErreur("Impossible de charger votre demande. Vérifiez votre connexion.");
      })
      .finally(() => {
        if (!annule) setChargement(false);
      });
    return () => { annule = true; };
  }, [id, token]);

  const payer = async () => {
    setPaiement(true);
    setErreur("");
    try {
      const r = await fetch("/api/payer-acompte", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, token }),
      });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      if (data.etat) setDemande(data);
      setErreur(data.message || data.error || "Le paiement n'a pas pu être préparé. Veuillez réessayer.");
    } catch (_) {
      setErreur("Impossible de contacter le serveur de paiement. Vérifiez votre connexion.");
    } finally {
      setPaiement(false);
    }
  };

  const payable = Boolean(demande?.payable);
  const message = demande?.message || erreur;

  return (
    <div style={{ minHeight: "100vh", background: "#F7F8FC", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Inter, system-ui, sans-serif", padding: 24, boxSizing: "border-box" }}>
      <div style={{ background: "#fff", borderRadius: 16, padding: "40px 32px", maxWidth: 520, width: "100%", boxShadow: "0 4px 24px rgba(0,0,0,0.08)", boxSizing: "border-box" }}>
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{ fontSize: 28, fontWeight: 900, color: "#0057FF" }}>✦ CleanNet</div>
          <div style={{ fontSize: 13, color: "#6B7280" }}>Multi-Service 06</div>
        </div>

        {chargement ? (
          <div style={{ textAlign: "center", padding: "24px 0" }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>⏳</div>
            <h1 style={{ fontSize: 21, fontWeight: 800, color: "#1A1F36", margin: "0 0 8px" }}>Chargement de votre demande…</h1>
            <p style={{ color: "#6B7280", fontSize: 15 }}>Un instant, s'il vous plaît.</p>
          </div>
        ) : payable ? (
          <>
            <h1 style={{ fontSize: 23, fontWeight: 800, color: "#1A1F36", margin: "0 0 10px", textAlign: "center" }}>
              Confirmez votre créneau
            </h1>
            <p style={{ color: "#6B7280", fontSize: 15, lineHeight: 1.7, textAlign: "center", margin: "0 0 22px" }}>
              Bonjour <strong>{demande.prenom}</strong>, voici la demande que vous avez déjà faite.
              Vous n'avez rien à refaire : réglez simplement l'acompte pour bloquer votre créneau.
            </p>

            <div style={{ background: "#F7F8FC", borderRadius: 12, padding: "8px 18px", marginBottom: 20 }}>
              <Ligne label="Prestation" valeur={[demande.service, demande.option].filter(Boolean).join(" — ")} />
              <Ligne label="Date" valeur={formaterDate(demande.date)} />
              <Ligne label="Créneau" valeur={demande.creneau} />
              <Ligne label="Adresse" valeur={demande.adresse} />
              <Ligne label="Déplacement" valeur={demande.deplacement?.libelle} />
              <Ligne label="Total estimé" valeur={fmt(demande.total)} />
              <Ligne label={`Acompte (${demande.acomptePercent} %)`} valeur={fmt(demande.acompte)} fort />
              <Ligne label="Solde le jour de l'intervention" valeur={fmt(demande.solde)} />
            </div>

            {erreur && (
              <div style={{ background: "#FEF2F2", border: "1.5px solid #DC2626", color: "#991B1B", borderRadius: 10, padding: "12px 16px", marginBottom: 16, fontSize: 14, lineHeight: 1.6 }}>
                {erreur}
              </div>
            )}

            <button
              onClick={payer}
              disabled={paiement}
              style={{ width: "100%", background: paiement ? "#9CA3AF" : "#0057FF", color: "#fff", border: "none", borderRadius: 10, padding: 16, fontSize: 16, fontWeight: 800, cursor: paiement ? "not-allowed" : "pointer", marginBottom: 14 }}
            >
              {paiement ? "⏳ Redirection vers le paiement sécurisé…" : `Payer l'acompte — ${fmt(demande.acompte)}`}
            </button>
            <p style={{ color: "#6B7280", fontSize: 13, lineHeight: 1.6, textAlign: "center", margin: 0 }}>
              Paiement sécurisé par carte via Stripe.<br />
              Une question ? Appelez-nous au <strong>{TELEPHONE}</strong>.
            </p>
          </>
        ) : (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 48, marginBottom: 14 }}>
              {demande?.etat === "deja_payee" ? "✅" : "ℹ️"}
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "#1A1F36", margin: "0 0 12px" }}>
              {demande?.etat === "deja_payee" ? "Créneau déjà confirmé" : "Demande non payable en ligne"}
            </h1>
            <p style={{ color: "#6B7280", fontSize: 15, lineHeight: 1.7, margin: "0 0 22px" }}>
              {message || `Appelez-nous au ${TELEPHONE}, nous trouverons une solution.`}
            </p>
            {demande?.service && (
              <div style={{ background: "#F7F8FC", borderRadius: 12, padding: "8px 18px", marginBottom: 20, textAlign: "left" }}>
                <Ligne label="Prestation" valeur={[demande.service, demande.option].filter(Boolean).join(" — ")} />
                <Ligne label="Date" valeur={formaterDate(demande.date)} />
                <Ligne label="Créneau" valeur={demande.creneau} />
              </div>
            )}
            <a href="/" style={{ display: "inline-block", background: "#F3F4F6", color: "#374151", textDecoration: "none", borderRadius: 10, padding: "12px 28px", fontWeight: 700, fontSize: 14 }}>
              Retour à l'accueil
            </a>
          </div>
        )}

        <p style={{ fontSize: 12, color: "#9CA3AF", textAlign: "center", margin: "26px 0 0" }}>
          ✦ CleanNet Multi-Service 06 · Antibes et alentours
        </p>
      </div>
    </div>
  );
}
