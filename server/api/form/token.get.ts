// Délivre le jeton anti-spam (voir server/utils/formGuard.ts), demandé par le
// client à l'ouverture du formulaire.
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { token: createFormToken() }
})
