export default async function handler(req, res) {
  const supabaseUrl = (process.env.SUPABASE_URL || "").replace(/\/rest\/v1\/?$/, "");
  const supabaseKey = process.env.SUPABASE_ANON_KEY;
  const brevoKey = process.env.BREVO_API_KEY;
  const ownerPhone = process.env.OWNER_PHONE || "33612922048";
  const now = new Date();
  const firstDayLastMonth = new Date(now.getFullYear(), now.getMonth()-1, 1);
  const lastDayLastMonth = new Date(now.getFullYear(), now.getMonth(), 0);
  const toStr = (d) => d.toISOString().split("T")[0];
  const monthName = firstDayLastMonth.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  const headers = { "apikey": supabaseKey, "Authorization": `Bearer ${supabaseKey}` };
  try {
    const r1 = await fetch(`${supabaseUrl}/rest/v1/reservations?date=gte.${toStr(firstDayLastMonth)}&date=lte.${toStr(lastDayLastMonth)}&statut=neq.annule&select=*`, { headers });
    const lastMonth = await r1.json();
    const totalCA = lastMonth.reduce((s,r)=>s+(parseFloat(r.total)||0),0);
    const smsText = `CleanNet - Récap ${monthName}\n📋 ${lastMonth.length} intervention(s)\n💶 CA : ${totalCA.toFixed(0)}€`;
    if (brevoKey && ownerPhone) await fetch("https://api.brevo.com/v3/transactionalSMS/sms", { method: "POST", headers: { "Content-Type": "application/json", "api-key": brevoKey }, body: JSON.stringify({ sender: "CleanNet", recipient: `+${ownerPhone.replace(/\D/g,"")}`, content: smsText, type: "transactional" }) });
    return res.status(200).json({ success: true });
  } catch(error) { return res.status(500).json({ error: error.message }); }
}
