import Stripe from "stripe";
export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const { amount, currency, customerEmail, description, metadata } = req.body;
  const origin = req.headers.origin && req.headers.origin.startsWith("https://")
    ? req.headers.origin
    : "https://cleannet-reservation.vercel.app";
  const m = metadata || {};
  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"], mode: "payment", locale: "fr",
      customer_email: customerEmail || undefined,
      line_items: [{
        price_data: {
          currency: currency || "eur",
          unit_amount: amount,
          product_data: { name: description || "Acompte réservation CleanNet" },
        },
        quantity: 1,
      }],
      metadata: m,
      success_url: `${origin}/success?prenom=${encodeURIComponent(m.prenom||"")}&nom=${encodeURIComponent(m.nom||"")}&email=${encodeURIComponent(customerEmail||"")}&telephone=${encodeURIComponent(m.telephone||"")}&adresse=${encodeURIComponent(m.adresse||"")}&service=${encodeURIComponent(m.service||"")}&option=${encodeURIComponent(m.option||"")}&date=${encodeURIComponent(m.date||"")}&creneau=${encodeURIComponent(m.creneau||"")}&total=${encodeURIComponent(m.total_estime||"")}&acompte=${encodeURIComponent(m.acompte||"")}`,
      cancel_url: origin,
    });
    return res.status(200).json({ url: session.url });
  } catch (error) { return res.status(500).json({ error: error.message }); }
}
