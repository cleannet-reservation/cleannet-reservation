// ─── FRAIS DE DÉPLACEMENT ────────────────────────────────────────────────────
// Règle décidée par Michael le 25/12/2026 :
// - Déplacement GRATUIT : Antibes, Juan-les-Pins, Golfe-Juan, Vallauris, Biot.
// - Au-delà : 1 € par km, distance à vol d'oiseau depuis
//   357 boulevard Pierre Delmas, 06600 Antibes, arrondie au km supérieur.
// Géocodage : api-adresse.data.gouv.fr (service public français, gratuit,
// sans clé). Si l'adresse n'est pas trouvée, on ne bloque jamais la
// réservation : frais à 0 et mention « frais de déplacement à confirmer ».

export const DEPART = { lat: 43.5814, lon: 7.09761 }; // 357 bd Pierre Delmas, Antibes
export const PRIX_PAR_KM = 1;

const COMMUNES_GRATUITES = ["antibes", "juan les pins", "golfe juan", "vallauris", "biot"];
const CODES_POSTAUX_GRATUITS = ["06600", "06160", "06220", "06410"];

const normaliser = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-']/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function estCommuneGratuite(commune, codePostal) {
  if (CODES_POSTAUX_GRATUITS.includes(String(codePostal || "").trim())) return true;
  return COMMUNES_GRATUITES.includes(normaliser(commune));
}

export function distanceKm(lat, lon) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(lat - DEPART.lat);
  const dLon = rad(lon - DEPART.lon);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(DEPART.lat)) * Math.cos(rad(lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Calcule le déplacement pour une adresse. Ne lève jamais d'erreur :
// en cas d'échec, retourne statut "inconnu", frais 0, réservation non bloquée.
export async function calculerDeplacement(adresse, fetchFn = fetch) {
  const inconnu = {
    statut: "inconnu",
    frais: 0,
    km: null,
    commune: "",
    codePostal: "",
    libelle: "Frais de déplacement à confirmer",
  };
  const q = String(adresse || "").trim();
  if (q.length < 5) return inconnu;
  try {
    // Code postal écrit par le client + proximité d'Antibes : évite les
    // homonymes lointains (ex. Juan-les-Pins confondu avec Cuges-les-Pins).
    const cp = (q.match(/\b\d{5}\b/) || [])[0];
    const url =
      "https://api-adresse.data.gouv.fr/search/?limit=1&autocomplete=0" +
      "&lat=" + DEPART.lat + "&lon=" + DEPART.lon +
      (cp ? "&postcode=" + cp : "") +
      "&q=" + encodeURIComponent(q);
    const res = await fetchFn(url);
    if (!res || !res.ok) return inconnu;
    const data = await res.json();
    const feature = data && Array.isArray(data.features) ? data.features[0] : null;
    if (!feature || !feature.geometry || !Array.isArray(feature.geometry.coordinates)) {
      return inconnu;
    }
    const [lon, lat] = feature.geometry.coordinates;
    const props = feature.properties || {};
    const commune = props.city || "";
    const codePostal = props.postcode || "";
    // Score trop faible = adresse probablement mal reconnue : on ne facture pas au hasard.
    if (typeof props.score === "number" && props.score < 0.4) return inconnu;

    if (estCommuneGratuite(commune, codePostal)) {
      return {
        statut: "gratuit",
        frais: 0,
        km: Math.ceil(distanceKm(lat, lon)),
        commune,
        codePostal,
        libelle: "Déplacement offert",
      };
    }
    const km = Math.max(1, Math.ceil(distanceKm(lat, lon)));
    const frais = km * PRIX_PAR_KM;
    return {
      statut: "payant",
      frais,
      km,
      commune,
      codePostal,
      libelle: `Frais de déplacement : ${frais} € (${km} km depuis Antibes)`,
    };
  } catch (_) {
    return inconnu;
  }
}
