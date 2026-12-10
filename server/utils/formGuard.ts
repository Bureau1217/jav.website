import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// Protection anti-spam invisible pour les formulaires (pas de captcha) :
//
// 1. Jeton signé : le client le demande à /api/form/token au moment où le
//    visiteur clique sur « faire une demande ». Il contient l'heure d'émission,
//    signée en HMAC — un bot qui poste directement sur l'API sans passer par
//    la page n'en a pas, et ne peut pas en fabriquer un.
// 2. Délai minimum : un humain met plusieurs secondes à remplir le formulaire,
//    un bot quelques millisecondes. Un jeton trop récent (ou trop vieux) est
//    refusé.
// 3. Honeypot : un champ « website » caché aux humains, que les bots
//    remplissent machinalement.
//
// En cas de spam détecté, l'API répond « success » sans envoyer de mail, pour
// ne pas apprendre au bot qu'il a été repéré.

/** Temps minimal entre l'ouverture du formulaire et l'envoi. */
const MIN_FILL_TIME_MS = 3_000
/** Au-delà, le jeton expire (onglet laissé ouvert plus d’une journée). */
const MAX_TOKEN_AGE_MS = 24 * 60 * 60 * 1000

function getSecret(): string {
  const config = useRuntimeConfig()
  // NUXT_FORM_SECRET de préférence ; à défaut on dérive de la clé Resend, qui
  // est déjà un secret serveur, pour ne rien casser si la variable manque.
  const secret = config.formSecret || config.resend?.apiKey
  if (!secret) {
    throw new Error('Secret de formulaire manquant (NUXT_FORM_SECRET)')
  }
  return `form-guard:${secret}`
}

function sign(payload: string): string {
  return createHmac('sha256', getSecret()).update(payload).digest('base64url')
}

export function createFormToken(): string {
  const payload = `${Date.now()}.${randomBytes(8).toString('base64url')}`
  return `${payload}.${sign(payload)}`
}

export type FormGuardResult = { ok: true } | { ok: false, reason: string }

export function checkFormGuard(body: { token?: unknown, website?: unknown }): FormGuardResult {
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    return { ok: false, reason: 'honeypot rempli' }
  }

  if (typeof body.token !== 'string') {
    return { ok: false, reason: 'jeton absent' }
  }

  const parts = body.token.split('.')
  if (parts.length !== 3) {
    return { ok: false, reason: 'jeton malformé' }
  }

  const [issuedAt, nonce, signature] = parts as [string, string, string]
  const expected = Buffer.from(sign(`${issuedAt}.${nonce}`))
  const received = Buffer.from(signature)
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return { ok: false, reason: 'signature invalide' }
  }

  const age = Date.now() - Number(issuedAt)
  if (!Number.isFinite(age) || age < MIN_FILL_TIME_MS) {
    return { ok: false, reason: `envoyé trop vite (${age} ms)` }
  }
  if (age > MAX_TOKEN_AGE_MS) {
    return { ok: false, reason: 'jeton expiré' }
  }

  return { ok: true }
}

/** Les champs de nom ne contiennent jamais de lien chez un vrai visiteur. */
export function containsLink(...values: unknown[]): boolean {
  return values.some(value => typeof value === 'string' && /(https?:\/\/|www\.|<a\s|\[url)/i.test(value))
}
